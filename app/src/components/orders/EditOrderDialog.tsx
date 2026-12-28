import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import SampleTag from '@/components/orders/SampleTag';
import { ModalShell } from '@/components/ui/Sheet';
import { confirmPin, PinCancelled } from '@/data/pin';
import { deleteOrder, editOrderLines } from '@/data/orders';
import { useProducts } from '@/data/products';
import { editDetails, type EditDelivery, type EditLine } from '@/domain/orderEdit';
import { parseWindow } from '@/domain/delivery';
import { kgLabel, lineQty, MAX_TROZO_GRAMS, parseGrams, trozoCount, trozoFormat, trozoKg, trozoSource } from '@/domain/trozos';
import { lineKey, sampleLabel } from '@/domain/samples';
import { isSellable, type Order, type Product, type ProductFormat } from '@/domain/types';
import { describeFirestoreError } from '@/lib/errors';
import { formatDateLong, todayInSantiago } from '@/lib/format';
import { computeLineSubtotal, formatCLP, priceProducts } from '@/lib/pricing';
import { fold } from '@/lib/text';

// Modificar un pedido antes de facturar (ADR-0018): cambiar cantidades,
// quitar o agregar productos y, desde el 22-12, la fecha, el horario y las
// notas. Las reservas se reajustan solas y armado ve el
// pedido en naranja con el cambio.

const norm = fold;
const CUT = '__trozo';

export function EditOrderDialog({ order, uid, onClose }: { order: Order; uid: string; onClose: () => void }) {
  const { products: catalogProducts } = useProducts();
  // Productos nuevos se valorizan con la lista del pedido (mayorista o detalle).
  const products = useMemo(() => priceProducts(catalogProducts, order.priceList), [catalogProducts, order.priceList]);
  const [lines, setLines] = useState<EditLine[]>(() => order.lines.map((l) => ({
    productId: l.productId, productName: l.productName, formatId: l.formatId, formatLabel: l.formatLabel, unit: l.unit,
    qty: l.qty, notes: l.notes, sample: l.sample, sampleGrams: l.sampleGrams, trozoGrams: l.trozoGrams,
  })));
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Product | null>(null);
  const [fmt, setFmt] = useState<ProductFormat | null>(null);
  const [addQty, setAddQty] = useState('');
  const [cutting, setCutting] = useState(false); // agregando un trozo de peso exacto
  const [grams, setGrams] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(order.requestedDate);
  const [window_, setWindow] = useState(() => order.deliveryWindow ?? parseWindow(order.receivingHours) ?? (order.receivingHours ? { note: order.receivingHours } : {}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const samplesOnly = !!order.samplesHolderUid;

  const results = useMemo(() => {
    const n = norm(q.trim());
    if (!n) return [];
    return products.filter((p) => isSellable(p) && (norm(p.name).includes(n) || (p.aliases ?? []).some((a) => norm(a).includes(n)))).slice(0, 8);
  }, [products, q]);

  const before = new Map(order.lines.map((l) => [lineKey(l), l.qty]));
  const changed = lines.some((l) => before.get(lineKey(l)) !== l.qty) || order.lines.length !== lines.filter((l) => l.qty > 0).length;
  // Solo se manda la entrega si la persona la cambió.
  const [deliveryTouched, setDeliveryTouched] = useState(false);
  const delivery: EditDelivery | undefined = deliveryTouched ? { requestedDate: date || order.requestedDate, window: window_ } : undefined;
  const details = editDetails(order, lines, delivery);
  const dateBad = date !== order.requestedDate && date < todayInSantiago();
  const patchWindow = (p: Partial<typeof window_>) => { setDeliveryTouched(true); setWindow((w) => ({ ...w, ...p })); };
  const setLineNote = (i: number, notes: string) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, notes } : l)));

  function setQty(i: number, v: number) { setLines((ls) => ls.map((l, k) => (k === i ? { ...l, qty: Math.max(0, v) } : l))); }

  function closeAdd() { setPicked(null); setFmt(null); setCutting(false); setGrams(''); setQ(''); setAddQty(''); setError(null); }

  function addTrozo(p: Product) {
    const g = parseGrams(grams);
    if (g == null) { setError(`Escriba el peso del trozo en gramos, sin decimales, hasta ${MAX_TROZO_GRAMS.toLocaleString('es-CL')} (ej.: 231).`); return; }
    const count = addQty.trim() ? Number(addQty) : 1;
    if (!Number.isInteger(count) || count <= 0) { setError('Indique cuántos trozos, en unidades enteras.'); return; }
    const f = trozoFormat(p, g);
    if (!f) { setError('Este producto no se puede pedir en trozos.'); return; }
    const qty = trozoKg(g, count);
    const key = lineKey({ productId: p.id, formatId: f.formatId, trozoGrams: g });
    setLines((ls) => {
      const i = ls.findIndex((l) => lineKey(l) === key);
      if (i >= 0) return ls.map((l, k) => (k === i ? { ...l, qty: Math.round((l.qty + qty) * 1000) / 1000 } : l));
      return [...ls, { productId: p.id, productName: p.name, formatId: f.formatId, formatLabel: f.label, unit: 'kg', qty, trozoGrams: g, subtotalCLP: computeLineSubtotal(f, qty), unitPriceSnapshotCLP: f.pricePerKgCLP }];
    });
    closeAdd();
  }

  function addLine() {
    if (!picked) return;
    if (cutting) { addTrozo(picked); return; }
    if (!fmt) return;
    const qty = Number(addQty.replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) { setError('Indique una cantidad mayor que cero.'); return; }
    const key = lineKey({ productId: picked.id, formatId: fmt.formatId });
    const subtotalCLP = computeLineSubtotal(fmt, qty);
    setLines((ls) => {
      const i = ls.findIndex((l) => lineKey(l) === key);
      if (i >= 0) return ls.map((l, k) => (k === i ? { ...l, qty: Math.round((l.qty + qty) * 1000) / 1000 } : l));
      return [...ls, { productId: picked.id, productName: picked.name, formatId: fmt.formatId, formatLabel: fmt.label, unit: fmt.unit, qty, subtotalCLP, unitPriceSnapshotCLP: fmt.priceCLP ?? fmt.pricePerKgCLP }];
    });
    closeAdd();
  }

  async function save() {
    setBusy(true); setError(null);
    try {
      await confirmPin('modificar_pedido', `Modificar ${order.id}`, order.id);
      await editOrderLines(order.id, lines, uid, note, delivery);
      onClose();
    } catch (e) { if (!(e instanceof PinCancelled)) setError(e instanceof Error && !('code' in e) ? e.message : describeFirestoreError(e)); setBusy(false); }
  }

  return (
    <ModalShell title="Modificar pedido" eyebrow={order.id} onClose={onClose} wide>
      <div className="space-y-4">
        {order.status === 'armado' && <p className="text-xs rounded-md bg-orange-50 border border-orange-200 text-orange-900 p-2">El pedido ya está armado: al modificarlo vuelve a «En armado» para empacar el cambio.</p>}
        <ul className="card divide-y divide-charcoal-100">
          {lines.map((l, i) => (
            <li key={lineKey(l)} className={'p-3 ' + (l.qty === 0 ? 'opacity-50' : '')}>
              <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className={'text-sm text-charcoal-900 ' + (l.qty === 0 ? 'line-through' : '')}>{l.sample && <SampleTag />}{l.productName}</p>
                <p className="text-[11px] text-charcoal-400">{l.formatLabel}{before.has(lineKey(l)) && before.get(lineKey(l)) !== l.qty ? ` · antes ${l.sample ? sampleLabel({ qty: before.get(lineKey(l))!, unit: l.unit }) : lineQty(l, before.get(lineKey(l))!)}` : ''}{!before.has(lineKey(l)) ? ' · nuevo' : ''}</p>
              </div>
              {l.sample ? (
                <span className="text-sm text-charcoal-700">{l.qty > 0 ? sampleLabel(l) : '—'}</span>
              ) : l.trozoGrams ? (
                <input type="number" inputMode="numeric" min={0} step={1} value={trozoCount(l, l.qty) ?? Math.round((l.qty * 1000) / l.trozoGrams)}
                  onChange={(e) => setQty(i, trozoKg(l.trozoGrams!, Math.round(Number(e.target.value))))} aria-label={`Trozos de ${l.productName} de ${l.trozoGrams} g`} title={kgLabel(l.qty)} className="field h-9 w-24 text-sm text-right" />
              ) : (
                <input type="number" inputMode="decimal" min={0} step={l.unit === 'kg' ? 0.1 : 1} value={l.qty}
                  onChange={(e) => setQty(i, Number(e.target.value))} aria-label={`Cantidad de ${l.productName}`} className="field h-9 w-24 text-sm text-right" />
              )}
              <span className="text-[11px] text-charcoal-400 w-6">{l.sample ? '' : l.unit === 'unidad' || l.trozoGrams ? 'u' : l.unit}</span>
              {l.qty > 0
                ? <button type="button" onClick={() => setQty(i, 0)} className="text-xs underline text-red-700">Quitar</button>
                : <button type="button" onClick={() => setQty(i, before.get(lineKey(l)) ?? 1)} className="text-xs underline text-charcoal-500">Volver</button>}
              </div>
              {l.qty > 0 && <input value={l.notes ?? ''} onChange={(e) => setLineNote(i, e.target.value)} placeholder="Nota para armado (corte, envase, trozos…)" aria-label={`Nota de ${l.productName}`} className="field h-9 text-xs mt-2" />}
            </li>
          ))}
        </ul>

        {!samplesOnly && (
          <div className="card p-3 space-y-2">
            <p className="eyebrow">Agregar producto</p>
            {!picked ? (
              <>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto" className="field h-10 text-sm" />
                {results.length > 0 && (
                  <ul className="divide-y divide-charcoal-100 border border-charcoal-100 rounded-md">
                    {results.map((p) => <li key={p.id}><button type="button" onClick={() => { setPicked(p); setFmt(p.formats[0] ?? null); }} className="w-full text-left px-3 py-2 text-sm hover:bg-cream-100">{p.name}</button></li>)}
                  </ul>
                )}
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-charcoal-900">{picked.name}</span>
                <select value={cutting ? CUT : fmt?.formatId ?? ''} onChange={(e) => { setCutting(e.target.value === CUT); setFmt(picked.formats.find((f) => f.formatId === e.target.value) ?? null); setAddQty(''); setError(null); }} aria-label="Formato" className="field h-9 text-sm">
                  {picked.formats.map((f) => <option key={f.formatId} value={f.formatId}>{f.label}</option>)}
                  {trozoSource(picked) && <option value={CUT}>Trozo (peso exacto)</option>}
                </select>
                {cutting && <input inputMode="numeric" value={grams} onChange={(e) => setGrams(e.target.value)} placeholder="gramos" aria-label="Peso del trozo en gramos" className="field h-9 w-24 text-sm" />}
                <input type="number" inputMode="decimal" min={0} step={fmt?.unit === 'kg' ? 0.1 : 1} value={addQty} onChange={(e) => setAddQty(e.target.value)} placeholder={cutting ? '1 trozo' : fmt?.unit === 'kg' ? 'kg' : 'unidades'} aria-label="Cantidad" className="field h-9 w-24 text-sm" />
                <Button size="sm" onClick={addLine}>Agregar</Button>
                <button type="button" onClick={closeAdd} className="text-xs underline text-charcoal-500">Cancelar</button>
              </div>
            )}
            <p className="text-[11px] text-charcoal-400">Para agregar una muestra, use «+ Muestra» en un pedido nuevo.</p>
          </div>
        )}

        <div className="card p-3 space-y-2">
          <p className="eyebrow">Entrega</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input type="date" aria-label="Fecha de entrega" value={date} min={todayInSantiago()} onChange={(e) => { setDeliveryTouched(true); setDate(e.target.value); }} className={'field h-10 text-sm col-span-2 ' + (dateBad || !date ? 'border-red-400' : '')} />
            <input type="time" aria-label="Desde" value={window_.from ?? ''} onChange={(e) => patchWindow({ from: e.target.value })} className="field h-10 text-sm" />
            <input type="time" aria-label="Hasta" value={window_.to ?? ''} onChange={(e) => patchWindow({ to: e.target.value })} className="field h-10 text-sm" />
          </div>
          <input value={window_.note ?? ''} onChange={(e) => patchWindow({ note: e.target.value })} aria-label="Nota de entrega" placeholder="Nota de entrega: «en la mañana», tocar timbre…" className="field h-10 text-sm" />
          {dateBad ? <p className="text-xs text-red-700">La fecha ya pasó.</p> : date && <p className="text-xs text-charcoal-400 first-letter:uppercase">{formatDateLong(date)}</p>}
        </div>

        <div>
          <label className="eyebrow block mb-1.5">Comentario para armado (opcional)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: el cliente pidió 2 más de coppa. Sale impreso en la comanda" className="field h-10 text-sm" />
        </div>
        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
        <p className="text-xs text-charcoal-300">Las reservas de stock se reajustan solas. Armado ve el pedido destacado con el cambio.</p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button onClick={save} disabled={busy || dateBad || !date || (!changed && !details.length && !note.trim()) || !lines.some((l) => l.qty > 0)} className="flex-1">{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
        </div>
      </div>
    </ModalShell>
  );
}

export function DeleteOrderDialog({ order, uid, onClose, onDone }: { order: Order; uid: string; onClose: () => void; onDone?: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (reason.trim().length < 3) { setError('Indique un motivo (mínimo 3 caracteres)'); return; }
    setBusy(true); setError(null);
    try { await confirmPin('eliminar_pedido', `Eliminar ${order.id}`, order.id); await deleteOrder(order.id, uid, reason); onClose(); onDone?.(); }
    catch (e) { if (!(e instanceof PinCancelled)) setError(describeFirestoreError(e)); setBusy(false); }
  }
  return (
    <ModalShell title="Eliminar pedido" eyebrow={order.id} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-charcoal-700">El pedido desaparece de la app (tablero, informes y Panel) y libera su stock. Queda guardado como historia{order.totalCLP ? ` · ${formatCLP(order.totalCLP)}` : ''}.</p>
        <div>
          <label className="eyebrow block mb-1.5">Motivo</label>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej: pedido duplicado, prueba, el cliente lo canceló…" rows={3} className="field h-auto py-2 text-sm resize-none" />
        </div>
        {error && <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2 text-sm">{error}</div>}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button variant="danger" onClick={submit} disabled={busy} className="flex-1">{busy ? '…' : 'Eliminar'}</Button>
        </div>
      </div>
    </ModalShell>
  );
}
