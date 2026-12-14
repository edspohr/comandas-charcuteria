import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { useCurrentUser } from '@/data/auth';
import { saveShippingRates, useShippingRates } from '@/data/shippingRates';
import { allComunas, assignRate, groupsByValue } from '@/domain/comunas';
import { SHIPPING_CARRIER_TEXT, type ShippingCarrier } from '@/domain/types';
import { formatCLP } from '@/lib/pricing';
import { fold } from '@/lib/text';
import { describeFirestoreError } from '@/lib/errors';

// Valores de despacho por comuna (14-12). Administración los mantiene; el
// pedido los sugiere al elegir quién despacha y el vendedor puede cambiarlos.
// Para asignar el mismo valor a muchas comunas: marcarlas (o tocar un grupo)
// y escribir el valor una vez.

export default function Comunas() {
  const { current } = useCurrentUser();
  const uid = current!.appUser.uid;
  const { rates, loading } = useShippingRates();
  const [carrier, setCarrier] = useState<ShippingCarrier>('interno');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [amount, setAmount] = useState('');
  const [newComuna, setNewComuna] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const comunas = useMemo(() => allComunas(rates), [rates]);
  const shown = comunas.filter((c) => !q.trim() || fold(c).includes(fold(q.trim())));
  const groups = useMemo(() => groupsByValue(rates, carrier, comunas), [rates, carrier, comunas]);
  const withValue = comunas.filter((c) => rates?.rates[c]?.[carrier] != null).length;

  const toggle = (c: string) => setSelected((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const selectMany = (list: string[]) => setSelected((s) => { const all = list.every((c) => s.has(c)); const n = new Set(s); list.forEach((c) => (all ? n.delete(c) : n.add(c))); return n; });

  async function apply(value: number | null) {
    if (!selected.size) return;
    setBusy(true); setError(null); setSaved(null);
    try {
      await saveShippingRates(assignRate(rates, carrier, [...selected], value), rates?.extra ?? [], uid);
      setSaved(`${value == null ? 'Valor quitado' : `${formatCLP(value)} asignado`} · ${selected.size} comuna${selected.size === 1 ? '' : 's'} · ${SHIPPING_CARRIER_TEXT[carrier]}`);
      setSelected(new Set()); setAmount('');
    } catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }

  async function addComuna() {
    const name = newComuna.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || comunas.some((c) => fold(c) === fold(name))) { setNewComuna(''); return; }
    setBusy(true); setError(null);
    try { await saveShippingRates(rates?.rates ?? {}, [...(rates?.extra ?? []), name], uid); setNewComuna(''); }
    catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }

  const value = amount.replace(/\D/g, '');
  const opt = (on: boolean) => 'flex-1 h-10 rounded-md border text-sm font-medium ' + (on ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-600');

  return (
    <div className="max-w-3xl pb-28">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-charcoal-900 tracking-display uppercase">Despacho por comuna</h1>
        <p className="text-sm text-charcoal-500 mt-1">El valor que se sugiere en el pedido según la comuna de la dirección. Quien toma el pedido puede cambiarlo.</p>
      </header>
      {error && <ErrorBanner message={error} />}
      <div className="flex gap-2 mb-3">
        {(['interno', 'logiflex'] as const).map((c) => <button key={c} className={opt(carrier === c)} onClick={() => { setCarrier(c); setSelected(new Set()); }}>{SHIPPING_CARRIER_TEXT[c]}</button>)}
      </div>
      <p className="text-xs text-charcoal-500 mb-2">{loading ? 'Cargando…' : `${withValue} de ${comunas.length} comunas con valor para ${SHIPPING_CARRIER_TEXT[carrier]}.`} Toque un grupo para marcar todas sus comunas.</p>
      <div className="flex flex-wrap gap-1.5 mb-4">
        {groups.map((g) => (
          <button key={String(g.value)} onClick={() => selectMany(g.comunas)} className={'rounded-md border px-2.5 py-1.5 text-xs text-left ' + (g.value == null ? 'border-dashed border-charcoal-300 bg-white text-charcoal-500' : 'border-brass-300 bg-brass-50 text-brass-800')}>
            <span className="font-semibold">{g.value == null ? 'Sin valor' : formatCLP(g.value)}</span> · {g.comunas.length} comuna{g.comunas.length === 1 ? '' : 's'}
          </button>
        ))}
      </div>
      <div className="flex gap-2 mb-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar comuna" className="field h-10 text-sm flex-1" />
        <Button variant="secondary" size="sm" onClick={() => selectMany(shown)}>{shown.length && shown.every((c) => selected.has(c)) ? 'Desmarcar' : 'Marcar'} visibles</Button>
      </div>
      <ul className="card divide-y divide-charcoal-100">
        {shown.map((c) => {
          const v = rates?.rates[c]?.[carrier];
          const other = rates?.rates[c]?.[carrier === 'interno' ? 'logiflex' : 'interno'];
          return (
            <li key={c}>
              <label className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-cream-100/50">
                <input type="checkbox" className="w-5 h-5" checked={selected.has(c)} onChange={() => toggle(c)} />
                <span className="flex-1 text-sm text-charcoal-900">{c}</span>
                {other != null && <span className="text-[11px] text-charcoal-300">{carrier === 'interno' ? 'LOGIFLEX' : 'Interno'} {formatCLP(other)}</span>}
                <span className={'text-sm tabular-nums w-24 text-right ' + (v == null ? 'text-charcoal-300' : 'font-semibold text-charcoal-900')}>{v == null ? '—' : formatCLP(v)}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex gap-2">
        <input value={newComuna} onChange={(e) => setNewComuna(e.target.value)} placeholder="Agregar otra comuna (fuera de la RM)" className="field h-10 text-sm flex-1" />
        <Button variant="secondary" size="sm" onClick={addComuna} disabled={busy || newComuna.trim().length < 3}>Agregar</Button>
      </div>

      {(selected.size > 0 || saved) && (
        <div className="fixed left-0 right-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0 lg:left-64 z-20 border-t border-charcoal-200 bg-cream-50 px-4 py-3 shadow-lift">
          {selected.size > 0 ? (
            <div className="max-w-3xl flex flex-wrap items-center gap-2">
              <span className="text-sm text-charcoal-700">{selected.size} marcada{selected.size === 1 ? '' : 's'} · {SHIPPING_CARRIER_TEXT[carrier]}</span>
              <span className="text-sm text-charcoal-500 ml-auto">$</span>
              <input inputMode="numeric" aria-label="Valor para las comunas marcadas" value={value ? Number(value).toLocaleString('es-CL') : ''} onChange={(e) => setAmount(e.target.value)} placeholder="Valor con IVA" className="field h-10 w-32 text-sm" />
              <Button size="sm" onClick={() => apply(Number(value))} disabled={busy || !value}>Asignar</Button>
              <Button size="sm" variant="secondary" onClick={() => apply(null)} disabled={busy}>Quitar valor</Button>
              <button className="text-xs underline text-charcoal-500" onClick={() => setSelected(new Set())}>Cancelar</button>
            </div>
          ) : <p className="max-w-3xl text-sm text-emerald-800">{saved}</p>}
        </div>
      )}
    </div>
  );
}
