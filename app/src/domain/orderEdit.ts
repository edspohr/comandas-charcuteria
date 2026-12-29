import { stockDocId, type OrderChangeItem, type OrderLine, type OrderStatus } from './types';
import { lineKey } from './samples';
import { addReserved, heldStock, releaseReservedQty, stockPerUnit, unitsIn } from './pieceStock';
import { formatWindow, parseWindow, type DeliveryWindow } from './delivery';
import { formatDateShort } from '../lib/format';
import type { Order } from './types';

// Edición de líneas de un pedido (ADR-0018). Lógica pura: recibe las líneas
// actuales, las nuevas cantidades y lo disponible por documento de stock, y
// devuelve las líneas resultantes, cuánto reservar o liberar por stock y la
// lista de cambios. data/orders.ts editOrderLines la aplica en una transacción.

export const EDITABLE_STATUSES: OrderStatus[] = ['recibido', 'confirmado', 'confirmado_parcial', 'en_armado', 'armado'];
export const isEditable = (s: OrderStatus) => EDITABLE_STATUSES.includes(s);

export interface EditLine {
  productId: string; productName: string; formatId: string; formatLabel: string; unit: OrderLine['unit'];
  qty: number; notes?: string; sample?: boolean; sampleGrams?: number; trozoGrams?: number;
  // Línea nueva: subtotal y precio desde el catálogo (lo calcula quien llama).
  subtotalCLP?: number; unitPriceSnapshotCLP?: number;
}

export interface EditPlan {
  lines: OrderLine[];
  // Cambio neto de `reserved` por documento de stock (+ reservar, − liberar).
  reserveDelta: Map<string, number>;
  // Para la bitácora de stock: por línea, cuánto se reservó (+) o liberó (−).
  movements: Array<{ productId: string; formatId: string; qty: number }>;
  items: OrderChangeItem[];
  anyPending: boolean;
}

// Fecha y horario de entrega que se pueden cambiar junto con las líneas (22-12).
export interface EditDelivery { requestedDate: string; window: DeliveryWindow }

// Cambios que no son cantidades, en palabras para el aviso de armado.
export function editDetails(order: Pick<Order, 'lines' | 'requestedDate' | 'deliveryWindow' | 'receivingHours'>, next: Array<Pick<EditLine, 'productId' | 'formatId' | 'sample' | 'trozoGrams' | 'productName' | 'qty' | 'notes'>>, delivery?: EditDelivery): string[] {
  const out: string[] = [];
  if (delivery && delivery.requestedDate !== order.requestedDate) out.push(`Entrega: ${formatDateShort(order.requestedDate)} → ${formatDateShort(delivery.requestedDate)}`);
  if (delivery) {
    const before = formatWindow(order.deliveryWindow) || formatWindow(parseWindow(order.receivingHours)) || order.receivingHours || '';
    const after = formatWindow(delivery.window);
    if (after && after !== before) out.push(`Horario: ${after}`);
  }
  const old = new Map(order.lines.map((l) => [lineKey(l), l]));
  for (const n of next) {
    const o = old.get(lineKey(n));
    if (!o || n.qty <= 0 || (n.notes?.trim() || '') === (o.notes?.trim() || '')) continue;
    out.push(`${n.productName}: ${n.notes?.trim() ? `«${n.notes.trim()}»` : 'sin nota'}`);
  }
  return out;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const stockId = (l: Pick<OrderLine, 'productId' | 'formatId'>) => stockDocId(l.productId, l.formatId);

// `available`: onHand − reserved por documento de stock, antes del cambio.
// `kgPerUnit`: peso de la pieza donde ese stock va en kilos (pieceStock.ts).
// reserveDelta y movements van en la unidad del stock.
export function planLineEdit(current: OrderLine[], next: EditLine[], available: Map<string, number>, kgPerUnit: Map<string, number> = new Map()): EditPlan {
  const left = new Map(available);
  const reserveDelta = new Map<string, number>();
  const movements: EditPlan['movements'] = [];
  const items: OrderChangeItem[] = [];
  const bump = (l: Pick<OrderLine, 'productId' | 'formatId'>, q: number) => {
    if (!q) return;
    const id = stockId(l);
    reserveDelta.set(id, r3((reserveDelta.get(id) ?? 0) + q));
    left.set(id, r3((left.get(id) ?? 0) - q));
    movements.push({ productId: l.productId, formatId: l.formatId, qty: r3(q) });
  };

  const byKey = new Map(current.map((l) => [lineKey(l), l]));
  const nextKeys = new Set(next.filter((n) => n.qty > 0).map((n) => lineKey(n)));

  // Releases first, so stock freed by a removed or lowered line can serve
  // a line that grows in the same edit.
  for (const old of current) {
    if (!nextKeys.has(lineKey(old)) && old.reservedQty > 0) bump(old, -heldStock(old));
  }
  const lowered = new Map<string, OrderLine>();
  for (const n of next) {
    const old = byKey.get(lineKey(n));
    if (!old || n.qty <= 0 || n.qty >= old.qty) continue;
    let reduce = r3(old.qty - n.qty);
    const fromPending = Math.min(old.pendingProductionQty, reduce);
    reduce = r3(reduce - fromPending);
    const release = Math.min(old.reservedQty, reduce);
    const freed = releaseReservedQty(old, release);
    bump(old, -freed.stock);
    lowered.set(lineKey(n), { ...freed.line, pendingProductionQty: r3(old.pendingProductionQty - fromPending) });
  }

  const lines: OrderLine[] = [];
  // Regular lines claim stock before samples (same rule as createOrder).
  const ordered = next.map((n, i) => ({ n, i })).filter(({ n }) => n.qty > 0).sort((a, b) => Number(!!a.n.sample) - Number(!!b.n.sample) || a.i - b.i);
  const out = new Map<number, OrderLine>();
  for (const { n, i } of ordered) {
    const key = lineKey(n);
    const old = byKey.get(key);
    const notes = n.notes?.trim() || undefined;
    if (old && n.qty === old.qty) {
      out.set(i, notes === old.notes || (!notes && !old.notes) ? old : withNotes(old, notes));
      continue;
    }
    if (old && n.qty < old.qty) {
      const l = lowered.get(key)!;
      out.set(i, repriced(l, old, n.qty, notes));
      items.push(item(old, n.qty));
      continue;
    }
    // Grows or is new: reserve what's available, the rest waits for production.
    const base = old ?? null;
    const delta = r3(n.qty - (base?.qty ?? 0));
    const avail = Math.max(0, left.get(stockId(n)) ?? 0);
    const per = stockPerUnit(n.unit, kgPerUnit.get(stockId(n)));
    const reserve = Math.min(unitsIn(avail, per), delta);
    bump(n, r3(reserve * per));
    const pending = n.sample ? 0 : r3(delta - reserve);
    if (base) {
      out.set(i, repriced({ ...addReserved(base, reserve, per), pendingProductionQty: r3(base.pendingProductionQty + pending) }, base, n.qty, notes));
      items.push(item(base, n.qty));
    } else {
      const line: OrderLine = addReserved<OrderLine>({
        productId: n.productId, productName: n.productName, formatId: n.formatId, formatLabel: n.formatLabel, unit: n.unit,
        qty: n.qty, reservedQty: 0, pendingProductionQty: pending,
        ...(notes ? { notes } : {}),
        ...(n.sample ? { sample: true, subtotalCLP: 0, ...(n.sampleGrams ? { sampleGrams: n.sampleGrams } : {}) } : {}),
        ...(n.trozoGrams ? { trozoGrams: n.trozoGrams } : {}),
        ...(!n.sample && n.subtotalCLP != null ? { subtotalCLP: n.subtotalCLP } : {}),
        ...(!n.sample && n.unitPriceSnapshotCLP != null ? { unitPriceSnapshotCLP: n.unitPriceSnapshotCLP } : {}),
      }, reserve, per);
      out.set(i, line);
      items.push({ productName: n.productName, formatLabel: n.formatLabel, unit: n.unit, ...(n.sample ? { sample: true } : {}), ...(n.trozoGrams ? { trozoGrams: n.trozoGrams } : {}), before: 0, after: n.qty });
    }
  }
  for (let i = 0; i < next.length; i++) { const l = out.get(i); if (l) lines.push(l); }
  for (const old of current) if (!nextKeys.has(lineKey(old))) items.push(item(old, 0));
  return { lines, reserveDelta, movements, items, anyPending: lines.some((l) => l.pendingProductionQty > 0) };
}

function item(old: OrderLine, after: number): OrderChangeItem {
  return { productName: old.productName, formatLabel: old.formatLabel, unit: old.unit, ...(old.sample ? { sample: true } : {}), ...(old.trozoGrams ? { trozoGrams: old.trozoGrams } : {}), before: old.qty, after };
}

function withNotes(l: OrderLine, notes: string | undefined): OrderLine {
  const { notes: _n, ...rest } = l;
  return notes ? { ...rest, notes } : rest;
}

// A changed line must be packed again: drop what was packed for it and scale
// the subtotal with the stored price (kg) or proportionally (units).
function repriced(l: OrderLine, old: OrderLine, qty: number, notes: string | undefined): OrderLine {
  const { packedQty: _p, packedWeightKg: _w, shortReason: _s, notes: _n, ...rest } = l;
  let subtotalCLP = old.subtotalCLP;
  if (old.sample) subtotalCLP = 0;
  else if (old.unit === 'kg' && old.unitPriceSnapshotCLP != null) subtotalCLP = Math.round(qty * old.unitPriceSnapshotCLP);
  else if (old.subtotalCLP != null && old.qty > 0) subtotalCLP = Math.round((old.subtotalCLP * qty) / old.qty);
  const out: OrderLine = { ...rest, qty, ...(notes ? { notes } : {}) };
  if (subtotalCLP != null) out.subtotalCLP = subtotalCLP; else delete out.subtotalCLP;
  return out;
}

// Rebajas al armar que el vendedor tiene que saber (ADR-0018): línea marcada
// «Faltó», o unidades empacadas por debajo de lo pedido. En granel (kg) la
// diferencia de peso es normal y no avisa; en trozos avisa si falta al menos
// medio trozo (faltó uno, no es variación del corte).
export function packingReductions(before: OrderLine[], after: OrderLine[]): OrderChangeItem[] {
  const prev = new Map(before.map((l) => [lineKey(l), l]));
  const out: OrderChangeItem[] = [];
  for (const l of after) {
    const b = prev.get(lineKey(l));
    if (!b) continue;
    const packed = l.packedQty ?? l.qty;
    if (l.shortReason || (l.unit !== 'kg' && packed < b.qty) || (!!l.trozoGrams && b.qty - packed >= l.trozoGrams / 2000)) {
      out.push({ productName: l.productName, formatLabel: l.formatLabel, unit: l.unit, ...(l.sample ? { sample: true } : {}), ...(l.trozoGrams ? { trozoGrams: l.trozoGrams } : {}), before: b.qty, after: l.shortReason ? 0 : packed });
    }
  }
  return out;
}
