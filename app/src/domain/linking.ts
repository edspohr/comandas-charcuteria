import type { Order } from './types';
import type { BsaleDocument } from '@/integrations/bsale/BsaleClient';
import { formatCLP } from '../lib/pricing';
import { formatDateShort } from '../lib/format';

// Sugerencia de documento para vincular. La oficina emite en el POS de Bsale
// y Comandas propone la factura que calza con cada pedido; la oficina solo
// confirma con su PIN (nunca se vincula solo).
//
// Candidatos (22-12): factura o boleta vigente, sin vincular, emitida desde el
// día en que se creó el pedido, del mismo RUT o con el número del pedido en la
// referencia. El total se compara con y sin despacho, y con holgura, porque
// los granel y las piezas se facturan con el peso real:
//   segura   → referencia exacta, o total a ±5 % sin otra factura ni otro
//              pedido que calce igual de bien.
//   probable → la que mejor calza; hay que mirar el monto antes de confirmar.
// Cada factura se propone para un solo pedido.

export const DOC_REF_SCORE = 100;
const TIGHT = 0.05;
const LOOSE = 0.35;

export interface DocSuggestion {
  d: BsaleDocument;
  level: 'segura' | 'probable';
  // Factura menos total esperado del pedido (null: pedido sin valorizar).
  diffCLP: number | null;
  // Otras facturas sin vincular del mismo cliente que también podrían ser.
  others: number;
}

export interface LinkOffices { factoryOfficeId?: number; storeOfficeId?: number }

const normRut = (r: string) => r.replace(/[^0-9kK]/g, '').toUpperCase();
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' });
// Bsale entrega solo la fecha (medianoche UTC): se compara por día.
const orderDay = (o: Pick<Order, 'createdAt'>) => DAY.format(new Date(o.createdAt));
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400_000;

const hasRef = (o: Order, d: BsaleDocument) => !!d.reference && d.reference.toUpperCase().split(/[\s,;]+/).includes(o.id.toUpperCase());
const sameRut = (o: Order, d: BsaleDocument) => !!d.clientRut && !!o.clientSnapshot.rut && normRut(d.clientRut) === normRut(o.clientSnapshot.rut);

// Diferencia con el total del pedido, con o sin despacho (la más chica).
function amountGap(o: Order, d: BsaleDocument): { diff: number; ratio: number } | null {
  const base = o.totalCLP ?? 0;
  if (base <= 0) return null;
  const totals = o.shipping?.amountCLP ? [base, base + o.shipping.amountCLP] : [base];
  return totals.map((t) => ({ diff: Math.round(d.totalCLP - t), ratio: Math.abs(d.totalCLP - t) / t })).sort((a, b) => a.ratio - b.ratio)[0];
}

// Líneas sin precio: el total del pedido queda corto y la factura será mayor.
const hasUnpriced = (o: Order) => o.lines.some((l) => !l.sample && !l.shortReason && !l.subtotalCLP);

// Lo que la función del servidor aceptaría vincular a este pedido.
export function canLinkDocument(o: Order, d: BsaleDocument, offices: LinkOffices = {}): boolean {
  if (d.linkedOrderId || (d.type !== 'factura' && d.type !== 'boleta') || (d.state ?? 0) !== 0) return false;
  if (d.clientRut && o.clientSnapshot.rut && !sameRut(o, d)) return false;
  // Pedidos de fábrica: factura de fábrica o de tienda. Pedidos de tienda: solo tienda.
  if (o.stockSource === 'tienda' && offices.storeOfficeId && d.officeId !== offices.storeOfficeId) return false;
  return d.emissionDate >= orderDay(o);
}

export function documentScore(order: Order, d: BsaleDocument): number {
  let s = 0;
  if (hasRef(order, d)) s += DOC_REF_SCORE;
  if (sameRut(order, d)) s += 20;
  const gap = amountGap(order, d);
  if (gap) s += gap.ratio <= TIGHT ? 10 : gap.ratio <= LOOSE ? 5 : 0;
  return s;
}

// Lista del diálogo: primero lo que mejor calza, después lo más reciente.
export function rankDocuments(order: Order, documents: BsaleDocument[], offices?: LinkOffices): Array<{ d: BsaleDocument; s: number }> {
  return documents
    .filter((d) => canLinkDocument(order, d, offices))
    .map((d) => ({ d, s: documentScore(order, d), r: amountGap(order, d)?.ratio ?? 9 }))
    .sort((a, b) => b.s - a.s || (a.s >= 20 ? a.r - b.r : 0) || b.d.emittedAt - a.d.emittedAt)
    .map(({ d, s }) => ({ d, s }));
}

export function suggestDocuments(orders: Order[], documents: BsaleDocument[], offices?: LinkOffices): Map<string, DocSuggestion> {
  const byRut = new Map<string, BsaleDocument[]>();
  const withRef: BsaleDocument[] = [];
  for (const d of documents) {
    if (d.linkedOrderId) continue;
    if (d.clientRut) { const k = normRut(d.clientRut); byRut.set(k, [...(byRut.get(k) ?? []), d]); }
    if (d.reference) withRef.push(d);
  }
  interface Pair { o: Order; d: BsaleDocument; ref: boolean; ratio: number; diff: number | null; days: number }
  const pairs: Pair[] = [];
  const perOrder = new Map<string, number>();
  for (const o of orders) {
    const rut = o.clientSnapshot.rut ? normRut(o.clientSnapshot.rut) : '';
    const pool = new Set([...(rut ? byRut.get(rut) ?? [] : []), ...withRef.filter((d) => hasRef(o, d))]);
    for (const d of pool) {
      if (!canLinkDocument(o, d, offices)) continue;
      const gap = amountGap(o, d);
      const ref = hasRef(o, d);
      const partial = hasUnpriced(o) && (!gap || gap.diff > 0);
      if (!ref && !partial && (!gap || gap.ratio > LOOSE)) continue;
      pairs.push({ o, d, ref, ratio: gap?.ratio ?? 1, diff: gap?.diff ?? null, days: Math.abs(dayNumber(d.emissionDate) - dayNumber(o.requestedDate)) });
      perOrder.set(o.id, (perOrder.get(o.id) ?? 0) + 1);
    }
  }
  const tight = (p: Pair) => p.ref || p.ratio <= TIGHT;
  pairs.sort((a, b) => Number(b.ref) - Number(a.ref) || Number(tight(b)) - Number(tight(a))
    || (tight(a) && tight(b) ? a.days - b.days : 0) || a.ratio - b.ratio || a.days - b.days || a.o.createdAt - b.o.createdAt || a.d.number.localeCompare(b.d.number));
  const out = new Map<string, DocSuggestion>();
  const used = new Set<string>();
  for (const p of pairs) {
    if (out.has(p.o.id) || used.has(p.d.id)) continue;
    used.add(p.d.id);
    const rival = pairs.some((q) => q !== p && tight(q) && (q.o.id === p.o.id) !== (q.d.id === p.d.id));
    out.set(p.o.id, {
      d: p.d, diffCLP: p.diff, others: (perOrder.get(p.o.id) ?? 1) - 1,
      level: p.ref || (p.ratio <= TIGHT && !rival) ? 'segura' : 'probable',
    });
  }
  return out;
}

// "$191.999 · 22 dic · $29.999 más que el pedido · otras 2 de este cliente"
export function suggestionHint(s: DocSuggestion): string {
  const diff = s.diffCLP == null ? 'el pedido no tiene total' : Math.abs(s.diffCLP) < 100 ? 'calza con el total' : `${formatCLP(Math.abs(s.diffCLP))} ${s.diffCLP > 0 ? 'más' : 'menos'} que el pedido`;
  return [formatCLP(s.d.totalCLP), formatDateShort(s.d.emissionDate), diff, s.others ? `${s.others === 1 ? 'hay otra' : `hay otras ${s.others}`} de este cliente` : ''].filter(Boolean).join(' · ');
}

// Desde cuándo pedir documentos: el pedido más antiguo que espera factura.
// Al día (UTC) para no reabrir la consulta con cada cambio.
export function documentsSince(orders: Order[]): number | undefined {
  const first = orders.reduce((m, o) => Math.min(m, o.createdAt), Infinity);
  return Number.isFinite(first) ? Date.parse(`${DAY.format(new Date(first))}T00:00:00Z`) : undefined;
}

// Pedido de venta que todavía espera su documento: armado, o despachado /
// entregado sin factura. Reposiciones y pedidos solo de muestras no se facturan.
export function awaitsDocument(o: Order): boolean {
  if (o.invoiceRef || o.archived || o.historical) return false;
  if (o.kind === 'reposicion' || o.kind === 'muestras') return false;
  return o.status === 'armado' || o.status === 'despachado' || o.status === 'entregado';
}
