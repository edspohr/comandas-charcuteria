import { Icon } from '@/components/ui/Icon';
import { useMemo } from 'react';
import Button from '@/components/ui/Button';
import SampleTag from '@/components/orders/SampleTag';
import { availableFor } from '@/data/stock';
import { stockPerUnit, unitsIn } from '@/domain/pieceStock';
import { formatDateLong } from '@/lib/format';
import { computeLineSubtotal, formatCLP } from '@/lib/pricing';
import { formatWindow, windowFilled } from '@/domain/delivery';
import { autoReasons, EXCEPTION_KINDS } from '@/domain/exceptions';
import { lineQty } from '@/domain/trozos';
import { lineKey, sampleLabel } from '@/domain/samples';
import { PRICE_LIST_TEXT, SHIPPING_CARRIER_TEXT, type Client, type StockDoc } from '@/domain/types';
import { Draft } from './draft';

// Paso 4 del pedido nuevo: resumen, condición especial y envío.

// ---------- Step 4: Confirmar ----------

export function StepConfirmar({
  client, draft, openOpps, stock, submitting, error, onUpdate, onBack, onSubmit,
}: {
  client: Client;
  draft: Draft;
  openOpps: Array<{ id: string; title: string }>;
  stock: Map<string, StockDoc>;
  submitting: boolean;
  error: string | null;
  onUpdate: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const preview = useMemo(() => {
    // Varias líneas pueden salir del mismo saldo (trozos de distinto peso, o
    // una muestra): cada una ve lo que dejó la anterior; las muestras al final.
    const used = new Map<string, number>();
    const take = (l: Draft['lines'][number]) => {
      const k = `${l.productId}__${l.formatId}`;
      const per = stockPerUnit(l.unit, stock.get(k)?.kgPerUnit);
      const av = unitsIn(Math.max(0, Math.round((availableFor(stock, l.productId, l.formatId) - (used.get(k) ?? 0)) * 1000) / 1000), per);
      used.set(k, (used.get(k) ?? 0) + Math.min(av, l.qty) * per);
      return av;
    };
    const left = new Map([...draft.lines].sort((a, b) => Number(!!a.sample) - Number(!!b.sample)).map((l) => [l, take(l)]));
    return draft.lines.map((l) => {
    const av = left.get(l)!;
    const subtotalCLP = l.sample ? undefined : l.format ? computeLineSubtotal(l.format, l.qty) : undefined;
    // Samples never go to production: without stock despacho decides.
    return { line: l, available: av, reserved: Math.min(av, l.qty), pending: l.sample ? 0 : Math.max(0, Math.round((l.qty - av) * 1000) / 1000), subtotalCLP };
    });
  }, [draft.lines, stock]);

  const anyPending = preview.some((p) => p.pending > 0);
  const autoExceptions = useMemo(() => autoReasons(draft.lines), [draft.lines]);
  const totalCLP = preview.reduce((s, p) => s + (p.subtotalCLP ?? 0), 0);
  const shippingCLP = draft.deliveryMode === 'despacho' ? draft.shippingAmount ?? 0 : 0;

  return (
    <section className="space-y-4">
      <div className="card p-4 space-y-2">
        <div>
          <p className="eyebrow">Cliente</p>
          <p className="text-xs text-charcoal-500">Origen del stock: {draft.stockSource === 'tienda' ? 'Tienda' : 'Fábrica'}</p>
          <p className="font-semibold text-charcoal-900 mt-1">{draft.fantasyName?.trim() || client.fantasyName || client.name}</p>
          {(draft.fantasyName?.trim() || client.fantasyName) && client.name !== (draft.fantasyName?.trim() || client.fantasyName) && (
            <p className="text-xs text-charcoal-300 mt-0.5">Razón social: {client.name}</p>
          )}
          <p className="text-xs text-charcoal-300 mt-0.5">{client.rut ?? 'Sin RUT'}</p>
        </div>

        <div className="border-t border-charcoal-100 pt-2">
          <p className="eyebrow">Entrega</p>
          <p className="text-sm text-charcoal-700 mt-1 first-letter:uppercase">
            {formatDateLong(draft.requestedDate)}
          </p>
          <p className="text-xs text-charcoal-500 mt-0.5">
            {draft.deliveryMode === 'retiro'
              ? 'Retiro en tienda'
              : `Despacho · ${draft.deliveryAddress || client.address || 'sin dirección'}`}
          </p>
          {draft.deliveryMode === 'despacho' && draft.shippingCarrier && (
            <p className="text-xs text-charcoal-700 mt-0.5">Despacha {SHIPPING_CARRIER_TEXT[draft.shippingCarrier]} · {formatCLP(shippingCLP)}</p>
          )}
          {windowFilled({ from: draft.deliveryFrom, to: draft.deliveryTo, note: draft.deliveryNote }) ? (
            <p className="text-xs text-charcoal-700 mt-0.5 font-medium">
              Horario · {formatWindow({ from: draft.deliveryFrom, to: draft.deliveryTo, note: draft.deliveryNote })}
            </p>
          ) : (
            <p className="text-xs text-red-700 mt-0.5">Falta el horario de entrega (paso Entrega).</p>
          )}
        </div>

        {openOpps.length > 0 && (
          <div className="border-t border-charcoal-100 pt-2">
            <label className="eyebrow block">Oportunidad</label>
            <select value={draft.opportunityId ?? ''} onChange={(e) => onUpdate('opportunityId', e.target.value || undefined)} className="field h-9 text-sm w-full mt-1">
              <option value="">No es de una oportunidad</option>
              {openOpps.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          </div>
        )}

        {!client.invoicingComplete && (
          <p className="text-xs text-brass-700 bg-brass-50 border border-brass-300 rounded px-2 py-1.5">
            Datos de facturación incompletos — se creará y quedará marcado.
          </p>
        )}
      </div>

      <div className="card p-4">
        <p className="eyebrow mb-2">Líneas ({preview.length}) · precio {PRICE_LIST_TEXT[draft.priceList ?? 'mayorista'].toLowerCase()}</p>
        <ul className="divide-y divide-charcoal-100">
          {preview.map((p) => (
            <li key={lineKey(p.line)} className="py-2.5 first:pt-0 last:pb-0 text-sm">
              <div className="flex justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-charcoal-700 truncate font-medium">{p.line.sample && <SampleTag />}{p.line.productName}</div>
                  <div className="text-xs text-charcoal-300 truncate">
                    {p.line.formatLabel}{p.line.notes ? ` · ${p.line.notes}` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold text-charcoal-700">{p.line.sample ? sampleLabel(p.line) : lineQty(p.line, p.line.qty)}</div>
                  {p.line.sample && <div className="text-[11px] text-charcoal-500">sin cargo{p.available < p.line.qty ? ' · sin stock en granel' : ''}</div>}
                  {p.subtotalCLP != null && (
                    <div className="text-[11px] text-charcoal-500">{formatCLP(p.subtotalCLP)}</div>
                  )}
                </div>
              </div>
              {p.pending > 0 && (
                <p className="text-[11px] uppercase tracking-display text-brass-700 mt-1">
                  {lineQty(p.line, p.reserved)} reservado · {lineQty(p.line, p.pending)} a producción
                </p>
              )}
            </li>
          ))}
        </ul>
        {shippingCLP > 0 && (
          <div className="mt-3 pt-3 border-t border-charcoal-100 flex items-center justify-between text-sm text-charcoal-700">
            <span>Despacho {draft.shippingCarrier ? SHIPPING_CARRIER_TEXT[draft.shippingCarrier] : ''}</span>
            <span>{formatCLP(shippingCLP)}</span>
          </div>
        )}
        {totalCLP + shippingCLP > 0 && (
          <div className="mt-3 pt-3 border-t border-charcoal-100 flex items-center justify-between">
            <span className="eyebrow">Total estimado</span>
            <span className="text-lg font-semibold text-charcoal-900 tracking-display">{formatCLP(totalCLP + shippingCLP)}</span>
          </div>
        )}
      </div>

      {anyPending && (
        <div className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 p-3 text-sm">
          Alguna línea no tiene stock suficiente. Se enviará lo disponible y el resto queda a producción.
        </div>
      )}

      <div className="card p-4 space-y-3">
        <label className="flex items-start gap-2 text-sm text-charcoal-800">
          <input type="checkbox" className="mt-1 w-4 h-4" checked={!!draft.exceptionOn} onChange={(e) => onUpdate('exceptionOn', e.target.checked)} />
          <span><strong>Condición especial</strong> — precio, formato o corte, pago o entrega fuera de lo habitual. Ciro la aprueba antes de confirmarle al cliente.</span>
        </label>
        {draft.exceptionOn && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {EXCEPTION_KINDS.map(([id, label]) => {
                const on = draft.exceptionKinds?.includes(id) ?? false;
                return <button key={id} type="button" onClick={() => onUpdate('exceptionKinds', on ? (draft.exceptionKinds ?? []).filter((k) => k !== id) : [...(draft.exceptionKinds ?? []), id])}
                  className={'rounded-md border px-2.5 py-1 text-xs ' + (on ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-600')}>{label}</button>;
              })}
            </div>
            <textarea value={draft.exceptionNote ?? ''} onChange={(e) => onUpdate('exceptionNote', e.target.value)} rows={2} placeholder="Qué se le ofreció al cliente: ej. 10% de descuento por volumen, laminado de 1 mm, pago a 30 días…" className="field h-auto py-2 text-sm resize-none" />
          </>
        )}
        {(autoExceptions.length > 0 || (draft.exceptionOn && draft.exceptionNote?.trim())) && (
          <div className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 px-3 py-2 text-xs">
            <p className="font-semibold">Este pedido queda por aprobar: no se confirma al cliente ni se arma hasta que Ciro lo apruebe.</p>
            {autoExceptions.map((r) => <p key={r}>· {r}</p>)}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-3 text-sm">{error}</div>
      )}

      <div className="flex gap-2 pt-2">
        <Button variant="secondary" onClick={onBack} disabled={submitting} className="flex-1">Volver</Button>
        <Button onClick={onSubmit} disabled={submitting} className="flex-1">
          {!submitting && <Icon name="lock" size={16} />}{submitting ? 'Enviando…' : autoExceptions.length || (draft.exceptionOn && draft.exceptionNote?.trim()) ? 'Enviar a aprobación' : 'Enviar pedido'}
        </Button>
      </div>
    </section>
  );
}
