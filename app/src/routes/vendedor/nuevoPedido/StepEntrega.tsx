import { useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import { minRequestedDate } from '@/domain/cutoff';
import { formatDateLong } from '@/lib/format';
import { parseWindow, windowFilled } from '@/domain/delivery';
import { SHIPPING_CARRIER_TEXT, type Client } from '@/domain/types';
import { Draft } from './draft';

// Paso 3 del pedido nuevo: fecha, horario y modo de entrega.

// ---------- Step 3: Entrega ----------

export const QUICK_WINDOWS: Array<[string, string, string]> = [['09:00', '13:00', 'Mañana 9–13'], ['10:00', '12:00', '10–12'], ['14:00', '18:00', 'Tarde 14–18'], ['09:00', '18:00', 'Todo el día']];

export function StepEntrega({
  client, draft, onUpdate, onNext, onBack,
}: {
  client: Client;
  draft: Draft;
  onUpdate: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const [touched, setTouched] = useState(false);
  const windowOk = windowFilled({ from: draft.deliveryFrom, to: draft.deliveryTo, note: draft.deliveryNote });
  const shippingOk = draft.deliveryMode !== 'despacho' || (!!draft.shippingCarrier && draft.shippingAmount != null);
  const valid = windowOk && shippingOk;
  // Prefill: the client's usual window (or what the message/ficha says) and
  // its fantasy name. Only once, when the draft has nothing yet.
  useEffect(() => {
    if (!draft.deliveryFrom && !draft.deliveryTo) {
      const w = client.deliveryWindow ?? parseWindow(draft.receivingHours) ?? parseWindow(client.receivingHours);
      if (w) { onUpdate('deliveryFrom', w.from); onUpdate('deliveryTo', w.to); }
    }
    if (draft.fantasyName === undefined) onUpdate('fantasyName', client.fantasyName ?? '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id]);
  return (
    <section className="space-y-5">
      <div>
        <label className="eyebrow block mb-1.5">Fecha solicitada</label>
        <input
          type="date"
          value={draft.requestedDate}
          min={minRequestedDate()}
          onChange={(e) => onUpdate('requestedDate', e.target.value)}
          className="field"
        />
        <p className="text-xs text-charcoal-300 mt-1.5 first-letter:uppercase">{formatDateLong(draft.requestedDate)}</p>
      </div>

      <div>
        <label className="eyebrow block mb-1.5">Modalidad</label>
        <div className="grid grid-cols-2 gap-2">
          {(['retiro', 'despacho'] as const).map((m) => (
            <button
              key={m}
              onClick={() => onUpdate('deliveryMode', m)}
              className={
                'h-12 rounded-md border text-sm font-medium uppercase tracking-display transition ' +
                (draft.deliveryMode === m
                  ? 'bg-charcoal-900 text-cream-50 border-charcoal-900'
                  : 'bg-white border-charcoal-200 text-charcoal-500 hover:border-charcoal-300')
              }
            >
              {m === 'retiro' ? 'Retiro en tienda' : 'Despacho'}
            </button>
          ))}
        </div>
      </div>

      {draft.deliveryMode === 'despacho' && (
        <div>
          <label className="eyebrow block mb-1.5">Dirección de despacho</label>
          <input
            value={draft.deliveryAddress || client.address || ''}
            onChange={(e) => onUpdate('deliveryAddress', e.target.value)}
            placeholder="Dirección (prefijada del cliente)"
            className="field"
          />
          <label className="eyebrow block mt-4 mb-1.5">Despacha *</label>
          <div className="grid grid-cols-2 gap-2">
            {(['interno', 'logiflex'] as const).map((c) => (
              <button key={c} type="button" onClick={() => onUpdate('shippingCarrier', c)}
                className={'h-10 rounded-md border text-sm font-medium transition ' +
                  (draft.shippingCarrier === c ? 'bg-charcoal-900 text-cream-50 border-charcoal-900' : 'bg-white border-charcoal-200 text-charcoal-600 hover:border-charcoal-300') +
                  (touched && !draft.shippingCarrier ? ' border-red-400' : '')}>
                {SHIPPING_CARRIER_TEXT[c]}
              </button>
            ))}
          </div>
          <label className="eyebrow block mt-3 mb-1.5">Valor del despacho *</label>
          <div className="flex items-center gap-2">
            <span className="text-sm text-charcoal-500">$</span>
            <input
              inputMode="numeric"
              aria-label="Valor del despacho"
              value={draft.shippingAmount != null ? draft.shippingAmount.toLocaleString('es-CL') : ''}
              onChange={(e) => { const digits = e.target.value.replace(/\D/g, ''); onUpdate('shippingAmount', digits ? Number(digits) : undefined); }}
              placeholder="Ej. 5.000 (0 si no se cobra)"
              className={'field ' + (touched && draft.shippingAmount == null ? 'border-red-400' : '')}
            />
          </div>
          {touched && !shippingOk && <p className="text-xs text-red-700 mt-1">Elija quién despacha y escriba el valor (0 si no se cobra).</p>}
          <p className="text-[11px] text-charcoal-300 mt-1">Se suma al total del pedido. Con IVA.</p>
        </div>
      )}

      <div>
        <label className="eyebrow block mb-1.5">Horario de entrega *</label>
        <div className="flex items-center gap-2">
          <input type="time" aria-label="Desde" value={draft.deliveryFrom ?? ''} onChange={(e) => onUpdate('deliveryFrom', e.target.value)} className={'field ' + (touched && !windowOk ? 'border-red-400' : '')} />
          <span className="text-sm text-charcoal-500">a</span>
          <input type="time" aria-label="Hasta" value={draft.deliveryTo ?? ''} onChange={(e) => onUpdate('deliveryTo', e.target.value)} className={'field ' + (touched && !windowOk ? 'border-red-400' : '')} />
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {QUICK_WINDOWS.map(([f, t, label]) => (
            <button key={label} type="button" onClick={() => { onUpdate('deliveryFrom', f); onUpdate('deliveryTo', t); }}
              className={'rounded-md border px-2.5 py-1 text-xs ' + (draft.deliveryFrom === f && draft.deliveryTo === t ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-600')}>{label}</button>
          ))}
        </div>
        <input value={draft.deliveryNote ?? ''} onChange={(e) => onUpdate('deliveryNote', e.target.value)} placeholder="O escríbalo: en la mañana, no antes de las 10, tocar timbre…" className="field mt-2 h-10 text-sm" />
        {touched && !windowOk && <p className="text-xs text-red-700 mt-1">Registre algo del horario: una hora, un rango o una nota.</p>}
        <p className="text-[11px] text-charcoal-300 mt-1">Basta con una hora, un rango o una nota. Un rango completo queda como habitual en la ficha del cliente.</p>
      </div>

      <div>
        <label className="eyebrow block mb-1.5">Nombre de fantasía <span className="normal-case tracking-normal text-charcoal-300">(opcional)</span></label>
        <input value={draft.fantasyName ?? ''} onChange={(e) => onUpdate('fantasyName', e.target.value)} placeholder={`Cómo lo conoce despacho — ${client.name}`} className="field" />
      </div>

      <div className="flex gap-2 pt-2">
        <Button variant="secondary" onClick={onBack} className="flex-1">Volver</Button>
        <Button onClick={() => { setTouched(true); if (valid) onNext(); }} className="flex-1">Siguiente</Button>
      </div>
    </section>
  );
}
