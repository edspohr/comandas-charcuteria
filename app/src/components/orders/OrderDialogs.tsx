import { DeliveryBlock } from './BoardViews';
import { ORDER_STATUS_LABEL } from '@/domain/types';
import { ModalShell } from '@/components/ui/Sheet';
import { useEffect, useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import { approveOrder, rejectOrder, anularOrder, consumeSamplesAfterInvoice, despacharOrder, entregarOrder, registrarSalidaMuestras, registrarTraslado, vincularDocumento } from '@/data/orders';
import { lineQty } from '@/domain/trozos';
import { lineKey, sampleLabel } from '@/domain/samples';
import { confirmPin } from '@/data/pin';
import { useBsaleDocuments } from '@/data/bsale';
import { DOC_REF_SCORE, documentsSince, rankDocuments, suggestDocuments, suggestionHint, type DocSuggestion } from '@/domain/linking';
import { formatDateShort } from '@/lib/format';
import { emitDocumentForOrder } from '@/integrations/bsale/mockAdmin';
import { syncStockFromBsale } from '@/data/stock';
import { settle } from '@/lib/settle';
import { bsale, isRealBsale } from '@/integrations/bsale/client';
import { emitInvoice, previewInvoice, type InvoicePreview } from '@/data/bsaleOps';
import { callableMessage } from '@/data/userAdmin';
import { useBsaleSettings } from '@/data/bsaleAdmin';
import { describeFirestoreError } from '@/lib/errors';
import { formatCLP, orderGrandTotal } from '@/lib/pricing';
import type { Order } from '@/domain/types';
import type { BsaleDocument } from '@/integrations/bsale/BsaleClient';

// Shared action dialogs for the kanban and the detail screens. Each one owns
// its own busy/error state and calls the data layer directly.

// lockBackdrop: un toque fuera del panel no lo cierra (grabando, leyendo).
const COURIERS = ['Retiro cliente', 'Repartidor propio', 'Courier Chilexpress', 'Courier Starken'];

export function DispatchDialog({ order, uid, onClose, defer = false }: { order: Order; uid: string; onClose: () => void; defer?: boolean }) {
  const [deliveredBy, setDeliveredBy] = useState<string>(order.deliveryMode === 'retiro' ? 'Retiro cliente' : 'Repartidor propio');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setBusy(true); setError(null);
    try {
      if (defer) await confirmPin('despachar_sin_factura', `Despachar ${order.id} sin factura`, order.id);
      await despacharOrder(order.id, uid, deliveredBy, note || undefined, { deferInvoice: defer });
      onClose();
    }
    catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title={defer ? 'Despachar sin factura' : 'Despachar pedido'} eyebrow={order.id} onClose={onClose}>
      <div className="space-y-4">
        {defer && <p className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 px-3 py-2 text-xs">Sale sin documento. Al entregarlo aparece «Facturar» en Cerrados; hasta entonces el stock sigue reservado.</p>}
        {order.lines.some((l) => l.sample && !l.shortReason) && (
          <p className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 px-3 py-2 text-xs">Lleva {order.lines.filter((l) => l.sample && !l.shortReason).length} muestra(s) sin cargo: {order.lines.filter((l) => l.sample && !l.shortReason).map((l) => `${l.productName} ${sampleLabel(l)}`).join(', ')}.</p>
        )}
        <div>
          <label className="eyebrow block mb-1.5">Entregado por</label>
          <select value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} className="field">
            {COURIERS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="eyebrow block mb-1.5">Nota (opcional)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Guía, patente, referencia interna…" className="field h-10 text-sm" />
        </div>
        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button onClick={submit} disabled={busy} className="flex-1">{busy ? '…' : 'Despachar'}</Button>
        </div>
      </div>
    </ModalShell>
  );
}

export function DeliverDialog({ order, uid, onClose }: { order: Order; uid: string; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setBusy(true); setError(null);
    try { await entregarOrder(order.id, uid, note || undefined); onClose(); }
    catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title={order.kind === 'reposicion' ? 'Recibir en tienda' : 'Marcar entregado'} eyebrow={order.id} onClose={onClose}>
      <div className="space-y-4">
        {order.lines.some((l) => l.sample && !l.shortReason) && (
          <p className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 px-3 py-2 text-xs">Lleva {order.lines.filter((l) => l.sample && !l.shortReason).length} muestra(s) sin cargo: {order.lines.filter((l) => l.sample && !l.shortReason).map((l) => `${l.productName} ${sampleLabel(l)}`).join(', ')}.</p>
        )}
        <div>
          <label className="eyebrow block mb-1.5">Confirmación de entrega</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: recibido por chef Andrés" className="field h-10 text-sm" />
        </div>
        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button onClick={submit} disabled={busy} className="flex-1">{busy ? '…' : 'Confirmar entrega'}</Button>
        </div>
      </div>
    </ModalShell>
  );
}

// Reposición de tienda armada → traslado en Bsale (consumo + recepción o
// guía, según Bsale → Configuración). Muestra lo que se va a mover.
export function TrasladoDialog({ order, uid, onClose }: { order: Order; uid: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const lines = order.lines.filter((l) => (l.packedQty ?? l.reservedQty) > 0);
  async function submit() {
    setBusy(true); setError(null);
    try {
      await confirmPin('traslado', `Registrar traslado de ${order.id}`, order.id);
      const r = await registrarTraslado(order, uid);
      setDone(r.skipped ? 'Traslado registrado en la app (Bsale simulado).' : r.dryRun ? 'Traslado registrado. Bsale está en simulacro: quedó en la bitácora sin enviarse.' : 'Traslado registrado en Bsale.');
    } catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title="Registrar traslado a tienda" eyebrow={order.id} onClose={onClose}>
      <div className="space-y-4">
        {done ? (
          <>
            <div className="rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 text-sm">{done}</div>
            <Button onClick={onClose} className="w-full">Listo</Button>
          </>
        ) : (
          <>
            <p className="text-sm text-charcoal-700">Sale de la fábrica y entra a la tienda con lo empacado. No se factura.</p>
            <ul className="card divide-y divide-charcoal-100 text-sm">
              {lines.map((l) => (
                <li key={lineKey(l)} className="px-3 py-2 flex justify-between gap-3">
                  <span className="text-charcoal-700">{l.productName} · {l.formatLabel}</span>
                  <span className="font-semibold text-charcoal-900 tabular-nums">{l.trozoGrams ? lineQty(l, l.packedQty ?? l.reservedQty) : <>{l.packedQty ?? l.reservedQty}{l.unit === 'kg' ? ' kg' : ''}</>}</span>
                </li>
              ))}
            </ul>
            {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
              <Button onClick={submit} disabled={busy || lines.length === 0} className="flex-1">{busy ? 'Registrando…' : 'Registrar traslado'}</Button>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
}

// Pedido solo de muestras armado → salida (consumo interno en Bsale).
export function SalidaMuestrasDialog({ order, uid, onClose }: { order: Order; uid: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const lines = order.lines.filter((l) => !l.shortReason && (l.packedQty ?? l.reservedQty) > 0);
  async function submit() {
    setBusy(true); setError(null);
    try {
      await confirmPin('salida_muestras', `Registrar salida de muestras de ${order.id}`, order.id);
      const r = await registrarSalidaMuestras(order, uid);
      setDone(r.skipped ? `Salida registrada en la app (${r.reason ?? 'Bsale apagado'}).` : r.dryRun ? 'Salida registrada. Bsale está en simulacro: el consumo quedó en la bitácora sin enviarse.' : 'Salida registrada y descontada en Bsale como consumo interno.');
    } catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title="Registrar salida de muestras" eyebrow={order.id} onClose={onClose}>
      <div className="space-y-4">
        {done ? (
          <>
            <div className="rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 text-sm">{done}</div>
            <Button onClick={onClose} className="w-full">Listo</Button>
          </>
        ) : (
          <>
            <p className="text-sm text-charcoal-700">Muestras sin cargo para <strong>{order.clientSnapshot.fantasyName ?? order.clientSnapshot.name}</strong>. No se factura: se descuentan de Bsale como consumo interno con la nota «Muestra · cliente · {order.id}».</p>
            <ul className="card divide-y divide-charcoal-100 text-sm">
              {lines.map((l) => (
                <li key={lineKey(l)} className="px-3 py-2 flex justify-between gap-3">
                  <span className="text-charcoal-700">{l.productName}</span>
                  <span className="font-semibold text-charcoal-900 tabular-nums">{l.unit === 'kg' ? `${Math.round((l.packedQty ?? l.reservedQty) * 1000)} g` : `${l.packedQty ?? l.reservedQty} u`}</span>
                </li>
              ))}
            </ul>
            {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
              <Button onClick={submit} disabled={busy || lines.length === 0} className="flex-1">{busy ? 'Registrando…' : 'Registrar salida'}</Button>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
}

// Pedido con excepción → super administración aprueba o rechaza (con PIN).
export function ApprovalDialog({ order, uid, onClose }: { order: Order; uid: string; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = order.approval;
  async function decide(ok: boolean) {
    if (!ok && note.trim().length < 3) { setError('Para rechazar indique el motivo: el vendedor lo verá.'); return; }
    setBusy(true); setError(null);
    try {
      await confirmPin(ok ? 'aprobar_excepcion' : 'rechazar_excepcion', `${ok ? 'Aprobar' : 'Rechazar'} ${order.id}`, order.id);
      if (ok) await approveOrder(order.id, uid, note || undefined); else await rejectOrder(order.id, uid, note);
      onClose();
    } catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title="Pedido por aprobar" eyebrow={order.id} onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <p className="font-semibold text-charcoal-900">{order.clientSnapshot.fantasyName ?? order.clientSnapshot.name}</p>
          <p className="text-xs text-charcoal-500">{order.requestedDate}{order.receivingHours ? ` · ${order.receivingHours}` : ''}{orderGrandTotal(order) ? ` · ${formatCLP(orderGrandTotal(order))}` : ''}</p>
        </div>
        <div className="rounded-md bg-brass-50 border border-brass-300 text-brass-800 px-3 py-2 text-sm space-y-0.5">
          {(a?.reasons ?? []).map((r) => <p key={r}>· {r}</p>)}
        </div>
        <ul className="card divide-y divide-charcoal-100 text-sm">
          {order.lines.map((l) => (
            <li key={lineKey(l)} className="px-3 py-2 flex justify-between gap-3">
              <span className="text-charcoal-700">{l.productName} · {l.formatLabel}{l.notes ? <em className="text-charcoal-400"> · {l.notes}</em> : null}</span>
              <span className="font-semibold tabular-nums">{l.sample ? sampleLabel(l) : l.trozoGrams ? lineQty(l, l.qty) : `${l.qty}${l.unit === 'kg' ? ' kg' : ''}`}</span>
            </li>
          ))}
        </ul>
        <div>
          <label className="eyebrow block mb-1.5">Nota (obligatoria para rechazar)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: ok el descuento solo en este pedido / no hay corte de 1 mm esta semana" className="field h-10 text-sm" />
        </div>
        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
        <div className="flex gap-2">
          <Button variant="danger" onClick={() => decide(false)} disabled={busy} className="flex-1">Rechazar</Button>
          <Button onClick={() => decide(true)} disabled={busy} className="flex-1">{busy ? '…' : 'Aprobar'}</Button>
        </div>
        <p className="text-[11px] text-charcoal-300">Rechazar anula el pedido y libera el stock. Aprobar lo deja listo para armar.</p>
      </div>
    </ModalShell>
  );
}

export function AnularDialog({ order, uid, onClose, onDone }: { order: Order; uid: string; onClose: () => void; onDone?: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (reason.trim().length < 3) { setError('Indique un motivo (mínimo 3 caracteres)'); return; }
    setBusy(true); setError(null);
    try { await confirmPin('anular', `Anular ${order.id}`, order.id); await anularOrder(order.id, uid, reason.trim()); onClose(); onDone?.(); }
    catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title="Anular pedido" eyebrow={order.id} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="eyebrow block mb-1.5">Motivo</label>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej: cliente reprogramó, error de captura…" rows={3} className="field h-auto py-2 text-sm resize-none" />
        </div>
        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
        <p className="text-xs text-charcoal-300">Las reservas de stock se liberan automáticamente.</p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button variant="danger" onClick={submit} disabled={busy} className="flex-1">{busy ? '…' : 'Anular'}</Button>
        </div>
      </div>
    </ModalShell>
  );
}

// Vincular ya deja al día el stock del pedido (functions/src/bsale/link.ts).
// La sincronización completa espera a que termine la tanda: el 28-12, vincular
// 107 pedidos seguidos lanzó una por factura, encimadas, mientras ventas
// enviaba pedidos. Si se cierra la app antes, la cubre el cron.
const syncAfterLinking = settle((uid: string) => {
  syncStockFromBsale(uid).catch((e) => console.warn('[vincular] sync', e));
}, 45_000);
async function afterDocumentLinked(order: Order, uid: string) {
  await consumeSamplesAfterInvoice(order);
  syncAfterLinking(uid);
}

// PIN → vincular → muestras + sincronización. También lo usa Pendiente en Bsale.
export async function linkDocumentWithPin(order: Order, d: Pick<BsaleDocument, 'id' | 'number'>, uid: string) {
  await confirmPin('vincular', `Vincular ${d.number} a ${order.id}`, order.id);
  await vincularDocumento(order.id, { id: d.id, number: d.number }, uid);
  void afterDocumentLinked(order, uid);
}

// Link the document the cashier emitted in Bsale. Lists unlinked documents
// (best matches first, see domain/linking.ts; the suggestion is marked) and offers
// the demo shortcut "Simular emisión en POS" that creates the document in
// the mock Bsale as if the cashier had just done it.
export function VincularDocumentoDialog({ order, uid, suggestion, onClose, onLinked, onDeferDispatch }: { order: Order; uid: string; suggestion?: DocSuggestion; onClose: () => void; onLinked?: (doc: BsaleDocument) => void; onDeferDispatch?: () => void }) {
  const { documents, loading } = useBsaleDocuments({ since: useMemo(() => documentsSince([order]), [order.createdAt]) });
  const { settings: bsaleSettings } = useBsaleSettings();
  const canEmit = isRealBsale && !!bsaleSettings.invoicesEnabled;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [showPayload, setShowPayload] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const candidates = useMemo(() => rankDocuments(order, documents, bsaleSettings).slice(0, 8), [documents, order, bsaleSettings]);
  // La que ya se propuso en la lista (reparte facturas entre pedidos); si se
  // abre solo, la que mejor calza con este pedido.
  const best = useMemo(() => suggestion ?? suggestDocuments([order], documents, bsaleSettings).get(order.id), [suggestion, documents, order, bsaleSettings]);
  const suggested = best?.d ?? null;

  const afterLink = () => afterDocumentLinked(order, uid);

  async function link(d: BsaleDocument) {
    setBusy(d.id); setError(null);
    try { await linkDocumentWithPin(order, d, uid); onLinked?.(d); onClose(); }
    catch (e) { setError(describeFirestoreError(e)); setBusy(null); }
  }

  async function simulate() {
    setBusy('simulate'); setError(null);
    try {
      const d = await emitDocumentForOrder(order, order.invoicingComplete ? 'factura' : 'boleta');
      await vincularDocumento(order.id, { id: d.id, number: d.number }, uid);
      onLinked?.(d); onClose(); void afterLink();
    } catch (e) { setError(describeFirestoreError(e)); setBusy(null); }
  }

  const manualNumber = manual.trim().toUpperCase();
  const manualValid = /^(FA|BO|GD)-\d{6}$/.test(manualNumber);
  const manualLinkedElsewhere = documents.find((d) => d.number === manualNumber && d.linkedOrderId && d.linkedOrderId !== order.id);

  async function linkManual() {
    if (!manualValid) { setError('Formato esperado: FA-000824, BO-004102 o GD-000310.'); return; }
    if (manualLinkedElsewhere) { setError(`${manualNumber} ya está vinculado al pedido ${manualLinkedElsewhere.linkedOrderId}.`); return; }
    const found = documents.find((d) => d.number === manualNumber);
    if (found) return link(found);
    setBusy('manual'); setError(null);
    try { await confirmPin('vincular', `Vincular ${manualNumber} a ${order.id}`, order.id); await vincularDocumento(order.id, { id: `manual-${manualNumber}`, number: manualNumber }, uid); onClose(); void afterLink(); }
    catch (e) { setError(describeFirestoreError(e)); setBusy(null); }
  }

  return (
    <ModalShell title={canEmit ? 'Facturar en Bsale' : 'Vincular documento Bsale'} eyebrow={order.id} onClose={onClose} wide>
      <div className="space-y-4">
        <DeliveryBlock order={order} />
        {canEmit && <EmitirEnBsale order={order} onDone={(d) => { onLinked?.(d as BsaleDocument); }} onClose={onClose} />}
        {canEmit && <p className="eyebrow pt-2 border-t border-charcoal-100">¿Ya se emitió en el POS? Vincúlelo</p>}
        {onDeferDispatch && order.status === 'armado' && (
          <div className="rounded-md border border-charcoal-100 bg-cream-100/60 p-3 flex items-center justify-between gap-3">
            <p className="text-xs text-charcoal-600">¿Se factura después de entregar? Despáchelo sin documento.</p>
            <Button size="sm" variant="secondary" onClick={onDeferDispatch}>Despachar sin factura</Button>
          </div>
        )}
        {isRealBsale && !canEmit && <p className="text-sm text-charcoal-700">Emita la factura o boleta en el POS de Bsale (con los pesos del armado) y vincúlela aquí. Los documentos aparecen solos en unos minutos; también puede escribir el número.</p>}
        {isRealBsale && !canEmit && (
          <div className="rounded-md border border-charcoal-100 p-3">
            <button onClick={() => setShowPreview((v) => !v)} className="text-sm underline text-charcoal-700">{showPreview ? 'Ocultar' : 'Ver'} cómo lo facturaría Comandas</button>
            {showPreview && <div className="mt-3"><EmitirEnBsale order={order} previewOnly compareTo={suggested} onDone={() => {}} onClose={onClose} /></div>}
          </div>
        )}
        <p className="text-sm text-charcoal-700">
          La venta se emite en el POS de Bsale. Elija el documento que corresponde a{' '}
          <span className="font-semibold">{order.clientSnapshot.fantasyName ?? order.clientSnapshot.name}</span>
          {orderGrandTotal(order) ? <> · total esperado <span className="font-semibold">{formatCLP(orderGrandTotal(order))}</span>{order.shipping ? ` (incluye despacho ${formatCLP(order.shipping.amountCLP)})` : ''}</> : null}.{' '}
          {order.status === 'armado' ? <>Al vincularlo se libera la reserva y el pedido pasa a <em>facturado</em>.</> : <>Al vincularlo se libera la reserva; el pedido sigue <em>{ORDER_STATUS_LABEL[order.status].toLowerCase()}</em>, ahora con su documento.</>}
        </p>
        {!order.invoicingComplete && (
          <div className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 p-2.5 text-xs">
            Cliente con datos de facturación incompletos — probablemente se emitió boleta.
          </div>
        )}

        {best && (
          <div className={'rounded-md border p-3 flex items-center justify-between gap-3 flex-wrap ' + (best.level === 'segura' ? 'border-emerald-300 bg-emerald-50' : 'border-brass-300 bg-brass-50')}>
            <div className="min-w-0">
              <p className="text-sm text-charcoal-900">{best.level === 'segura' ? 'Calza con esta factura' : 'Probablemente es esta factura'}: <strong className="font-mono">{best.d.number}</strong></p>
              <p className="text-xs text-charcoal-600">{best.d.clientName} · {suggestionHint(best)}</p>
            </div>
            <Button size="sm" onClick={() => link(best.d)} disabled={busy != null}>{busy === best.d.id ? '…' : 'Confirmar'}</Button>
          </div>
        )}

        <div>
          <p className="eyebrow mb-1.5">{best ? 'Si no es esa, elija otra' : 'Documentos sin vincular en Bsale'}</p>
          {loading && <p className="text-xs text-charcoal-300">Consultando Bsale…</p>}
          {!loading && candidates.length === 0 && (
            <p className="text-xs text-charcoal-300">Todavía no hay documentos nuevos en Bsale. Emítalo en el POS: aparecerá aquí en unos minutos. También puede escribir el número abajo.</p>
          )}
          <ul className="divide-y divide-charcoal-100 card">
            {candidates.filter(({ d }) => d.id !== suggested?.id).map(({ d, s }) => (
              <li key={d.id} className="p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm text-charcoal-900">{d.number}</span>
                    <span className="text-[10px] uppercase tracking-display text-charcoal-300">{d.type}</span>
                    {s >= DOC_REF_SCORE && <span className="text-[10px] uppercase tracking-display bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 rounded">Ref. {order.id}</span>}
                  </div>
                  <p className="text-xs text-charcoal-500 truncate">{d.clientName}{d.clientRut ? ` · ${d.clientRut}` : ''} · {formatDateShort(d.emissionDate)}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-charcoal-900">{formatCLP(d.totalCLP)}</p>
                  <Button size="sm" onClick={() => link(d)} disabled={busy != null}>{busy === d.id ? '…' : 'Vincular'}</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex gap-2 items-end">
          <div className="flex-1">
            <label className="eyebrow block mb-1.5">O ingrese el número a mano</label>
            <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="FA-000824" className={'field h-10 text-sm font-mono ' + (manual.trim() && !manualValid ? 'border-red-400' : '')} />
            {manual.trim() && !manualValid && <p className="text-[11px] text-red-700 mt-1">Formato FA-000000 / BO-000000 / GD-000000</p>}
            {manualLinkedElsewhere && <p className="text-[11px] text-red-700 mt-1">Ya vinculado a {manualLinkedElsewhere.linkedOrderId}</p>}
          </div>
          <Button variant="secondary" onClick={linkManual} disabled={busy != null || !manualValid || !!manualLinkedElsewhere}>Vincular</Button>
        </div>

        {!isRealBsale && <div className="rounded-md border border-dashed border-charcoal-200 p-3">
          <p className="eyebrow mb-1">Demo · Bsale simulado</p>
          <p className="text-xs text-charcoal-500 mb-2">Emite el documento en el POS simulado con las cantidades empacadas y lo vincula en un paso.</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={simulate} disabled={busy != null}>{busy === 'simulate' ? 'Emitiendo…' : 'Simular emisión en POS'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setShowPayload((v) => !v)}>{showPayload ? 'Ocultar payload' : 'Ver payload API'}</Button>
          </div>
          {showPayload && (
            <pre className="mt-2 rounded-md bg-charcoal-900 text-cream-100 text-[11px] leading-relaxed p-3 overflow-auto max-h-56">
{JSON.stringify(bsale.buildPayload(order), null, 2)}
            </pre>
          )}
        </div>}

        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
      </div>
    </ModalShell>
  );
}

// Emit the invoice/boleta in Bsale from the packed order (real weights, Bsale
// prices) and link it in the same step: no retyping at the POS. Preview first;
// with Bsale in dry-run the payload goes to the write log only.
// previewOnly: la facturación desde Comandas está apagada; muestra el
// documento que se emitiría, sin botón, para compararlo con el del POS.
function EmitirEnBsale({ order, onDone, onClose, previewOnly, compareTo }: { order: Order; onDone: (d: unknown) => void; onClose: () => void; previewOnly?: boolean; compareTo?: BsaleDocument | null }) {
  const [kind, setKind] = useState<'factura' | 'boleta' | undefined>(undefined);
  const [state, setState] = useState<{ preview: InvoicePreview; writesEnabled: boolean; dryRun: boolean } | null>(null);
  const [busy, setBusy] = useState<'preview' | 'emit' | null>('preview');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setBusy('preview'); setError(null);
    previewInvoice(order.id, kind).then((r) => { if (alive) { setState(r); setBusy(null); } }).catch((e) => { if (alive) { setError(callableMessage(e)); setBusy(null); } });
    return () => { alive = false; };
  }, [order.id, kind]);

  async function emit() {
    setBusy('emit'); setError(null);
    try {
      const r = await emitInvoice(order.id, state?.preview.kind === 'factura' || state?.preview.kind === 'boleta' ? state.preview.kind : undefined);
      if (r.dryRun) setDone('Simulacro: el documento quedó en la bitácora de Bsale sin emitirse. El pedido no cambió.');
      else { setDone(`Emitido ${r.number}. El pedido pasó a "Por despachar".`); onDone(r); }
    } catch (e) { setError(callableMessage(e)); }
    setBusy(null);
  }

  const p = state?.preview;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-charcoal-700">{previewOnly ? 'Vista previa, no emite nada: lo empacado con los precios de la lista de Bsale.' : 'Se emite con lo empacado: kilos reales y precios de la lista de Bsale.'}</p>
        <div className="flex gap-1">
          {(['factura', 'boleta'] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={'rounded-md px-2.5 py-1 text-[11px] uppercase tracking-display border ' + ((p?.kind ?? kind) === k ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-500')}>{k}</button>
          ))}
        </div>
      </div>
      {busy === 'preview' && <p className="text-xs text-charcoal-300">Preparando el documento…</p>}
      {p && (
        <>
          <div className="text-xs text-charcoal-500 flex flex-wrap gap-x-4">
            <span><strong className="text-charcoal-900">{p.documentTypeName ?? p.kind}</strong></span>
            <span>{p.client.name}{p.client.rut ? ` · ${p.client.rut}` : ''}{p.client.bsaleClientId ? '' : ' · (nuevo en Bsale)'}</span>
            {p.seller && <span>Vendedor: {p.seller.name}</span>}
          </div>
          <div className="card divide-y divide-charcoal-100 text-sm">
            {p.lines.map((l, i) => (
              <div key={i} className="px-3 py-2 flex justify-between gap-3">
                <span className="min-w-0"><span className="text-charcoal-900">{l.productName}</span> <span className="text-charcoal-300 text-xs">{l.variantLabel}</span></span>
                <span className="shrink-0 tabular-nums text-charcoal-700">{l.quantity} {l.unitLabel} × {formatCLP(Math.round(l.netUnitValue * 1.19))} = <strong>{formatCLP(l.totalCLP)}</strong>{l.priceSource === 'pedido' && <span className="text-brass-700"> *</span>}</span>
              </div>
            ))}
            <div className="px-3 py-2 flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{formatCLP(p.totalCLP)}{p.orderTotalCLP ? <span className="text-xs font-normal text-charcoal-300"> · pedido {formatCLP(p.orderTotalCLP)}</span> : null}</span></div>
          </div>
          {compareTo && <p className={'text-xs ' + (Math.abs(compareTo.totalCLP - p.totalCLP) <= 10 ? 'text-emerald-800' : 'text-brass-700')}>{Math.abs(compareTo.totalCLP - p.totalCLP) <= 10 ? `Calza con ${compareTo.number} (${formatCLP(compareTo.totalCLP)}).` : `${compareTo.number} del POS: ${formatCLP(compareTo.totalCLP)} · diferencia ${formatCLP(compareTo.totalCLP - p.totalCLP)}. Revise precios y pesos línea a línea.`}</p>}
          {p.warnings.map((w) => <p key={w} className="text-xs text-brass-700">⚠︎ {w}</p>)}
          {p.blocking.map((w) => <p key={w} className="text-xs text-red-700">✕ {w}</p>)}
          {previewOnly ? null : done
            ? <div className="rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 p-2.5 text-sm flex justify-between gap-2"><span>{done}</span><button className="underline text-xs" onClick={onClose}>Cerrar</button></div>
            : <Button className="w-full" onClick={emit} disabled={busy != null || p.blocking.length > 0 || !state?.writesEnabled}>
                {busy === 'emit' ? 'Emitiendo…' : !state?.writesEnabled ? 'Escrituras hacia Bsale apagadas' : state.dryRun ? `Probar en simulacro (${p.kind})` : `Emitir ${p.kind} en Bsale`}
              </Button>}
        </>
      )}
      {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
    </section>
  );
}
