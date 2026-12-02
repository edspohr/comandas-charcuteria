import { useState } from 'react';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { useSupplies } from '@/data/purchases';
import { useProducts } from '@/data/products';
import { saveProcess, type ProcessDef, type ProcessInput } from '@/data/processes';

// Catálogo de procesos de transformación: qué insumos lleva una tanda, qué
// productos salen y qué rendimiento se espera. Las elaboraciones eligen un
// proceso de aquí y los resultados se comparan contra lo esperado.
type Row = { supplyId: string; qty: string };
type Out = { productId: string; formatId: string };
type Form = { name: string; refLabel: string; note: string; yieldPct: string; active: boolean; inputs: Row[]; outputs: Out[] };
const empty = (): Form => ({ name: '', refLabel: '', note: '', yieldPct: '', active: true, inputs: [{ supplyId: '', qty: '' }], outputs: [] });
const toForm = (p: ProcessDef): Form => ({
  name: p.name, refLabel: p.refLabel, note: p.note, yieldPct: p.expectedYieldPct == null ? '' : String(p.expectedYieldPct), active: p.active,
  inputs: p.inputs.map(i => ({ supplyId: i.supplyId, qty: String(i.qty) })), outputs: p.outputs.map(o => ({ productId: o.productId, formatId: o.formatId ?? '' })),
});

export default function Procesos({ processes, canManage, uid }: { processes: { items: ProcessDef[]; loading: boolean; error: string | null }; canManage: boolean; uid: string }) {
  const supplies = useSupplies(); const { products } = useProducts();
  const [editing, setEditing] = useState<{ id?: string; form: Form } | null>(null);
  const [error, setError] = useState<string | null>(null); const [flash, setFlash] = useState(''); const [busy, setBusy] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const units = new Map(supplies.items.map(s => [s.id, s.unit] as const));
  const supplyName = (id: string) => supplies.items.find(s => s.id === id)?.name ?? 'Insumo eliminado';
  const productName = (o: { productId: string; formatId?: string }) => {
    const p = products.find(p => p.id === o.productId);
    const f = o.formatId ? p?.formats.find(f => f.formatId === o.formatId)?.label : '';
    return `${p?.name ?? 'Producto no vigente'}${f ? ` · ${f}` : ''}`;
  };
  const set = (fn: (f: Form) => Form) => setEditing(e => e && { ...e, form: fn(e.form) });

  async function save() {
    if (!editing) return;
    const f = editing.form;
    const input: ProcessInput = {
      name: f.name, refLabel: f.refLabel, note: f.note, active: f.active,
      expectedYieldPct: f.yieldPct.trim() === '' ? null : Number(f.yieldPct.replace(',', '.')),
      inputs: f.inputs.filter(r => r.supplyId).map(r => ({ supplyId: r.supplyId, qty: Number(r.qty.replace(',', '.')) })),
      outputs: f.outputs.filter(o => o.productId).map(o => (o.formatId ? { productId: o.productId, formatId: o.formatId } : { productId: o.productId })),
    };
    setBusy(true); setError(null); setFlash('');
    try {
      const saved = await saveProcess(input, units, uid, processes.items, editing.id);
      setEditing(null); setFlash(`Proceso «${saved.name}» guardado.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const shown = processes.items.filter(p => showInactive || p.active);
  return <section className="space-y-4">
    <p className="text-sm text-charcoal-500">Cada proceso define una tanda de referencia: los insumos que lleva, los productos que se obtienen y el rendimiento esperado. Al iniciar una elaboración se elige el proceso y la receta se escala según las tandas.</p>
    {(error || processes.error || supplies.error) && <ErrorBanner message={error || processes.error || supplies.error || ''} />}
    {flash && <p role="status" className="card p-3 bg-emerald-50 text-sm">{flash}</p>}
    {canManage && !editing && <Button variant="secondary" onClick={() => { setFlash(''); setEditing({ form: empty() }); }}>Nuevo proceso</Button>}

    {editing && <fieldset disabled={busy} className="card p-4 space-y-3">
      <h2 className="font-semibold">{editing.id ? 'Editar proceso' : 'Nuevo proceso'}</h2>
      <label className="block text-sm">Nombre<input className="field mt-1" maxLength={80} placeholder="Ej.: Jamón cocido" value={editing.form.name} onChange={e => set(f => ({ ...f, name: e.target.value }))} /></label>
      <label className="block text-sm">Una tanda es…<input className="field mt-1" maxLength={120} placeholder="Ej.: 50 kg de pierna deshuesada" value={editing.form.refLabel} onChange={e => set(f => ({ ...f, refLabel: e.target.value }))} /></label>

      <div className="space-y-2">
        <p className="text-sm font-medium">Insumos por tanda</p>
        {supplies.loading ? <p className="text-sm">Cargando insumos…</p> : !supplies.items.length ? <p className="text-sm">Registre primero los insumos en Compras.</p> :
          editing.form.inputs.map((r, i) => <div key={i} className="grid grid-cols-[1fr_7rem_auto] gap-2 items-end">
            <label className="text-sm">Insumo<select aria-label={`Insumo ${i + 1}`} className="field" value={r.supplyId} onChange={e => set(f => ({ ...f, inputs: f.inputs.map((x, j) => j === i ? { ...x, supplyId: e.target.value } : x) }))}>
              <option value="">Seleccione</option>
              {supplies.items.map(s => <option key={s.id} value={s.id} disabled={s.id !== r.supplyId && editing.form.inputs.some(x => x.supplyId === s.id)}>{s.name}</option>)}
            </select></label>
            <label className="text-sm">{r.supplyId ? units.get(r.supplyId) : 'Cantidad'}<input aria-label={`Cantidad ${i + 1}`} className="field" inputMode="decimal" value={r.qty} onChange={e => set(f => ({ ...f, inputs: f.inputs.map((x, j) => j === i ? { ...x, qty: e.target.value } : x) }))} /></label>
            <button type="button" className="text-sm underline pb-2" onClick={() => set(f => ({ ...f, inputs: f.inputs.filter((_, j) => j !== i) }))}>Quitar</button>
          </div>)}
        <button type="button" className="text-sm underline" onClick={() => set(f => ({ ...f, inputs: [...f.inputs, { supplyId: '', qty: '' }] }))}>Agregar insumo</button>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Productos que se obtienen <span className="font-normal text-charcoal-500">(se proponen al terminar la elaboración)</span></p>
        {editing.form.outputs.map((o, i) => {
          const p = products.find(p => p.id === o.productId);
          return <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
            <label className="text-sm">Producto<select aria-label={`Producto ${i + 1}`} className="field" value={o.productId} onChange={e => set(f => ({ ...f, outputs: f.outputs.map((x, j) => j === i ? { productId: e.target.value, formatId: '' } : x) }))}>
              <option value="">Seleccione</option>
              {products.filter(p => p.active && !p.discontinued).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label className="text-sm">Formato<select aria-label={`Formato ${i + 1}`} className="field" value={o.formatId} onChange={e => set(f => ({ ...f, outputs: f.outputs.map((x, j) => j === i ? { ...x, formatId: e.target.value } : x) }))}>
              <option value="">Cualquiera</option>
              {p?.formats.map(fm => <option key={fm.formatId} value={fm.formatId}>{fm.label}</option>)}
            </select></label>
            <button type="button" className="text-sm underline pb-2" onClick={() => set(f => ({ ...f, outputs: f.outputs.filter((_, j) => j !== i) }))}>Quitar</button>
          </div>;
        })}
        <button type="button" className="text-sm underline" onClick={() => set(f => ({ ...f, outputs: [...f.outputs, { productId: '', formatId: '' }] }))}>Agregar producto</button>
      </div>

      <label className="block text-sm">Rendimiento esperado (%) <span className="text-charcoal-500">· kg obtenidos ÷ kg de insumos; opcional</span><input className="field mt-1 max-w-[8rem]" inputMode="decimal" placeholder="Ej.: 82" value={editing.form.yieldPct} onChange={e => set(f => ({ ...f, yieldPct: e.target.value }))} /></label>
      <label className="block text-sm">Nota (opcional)<input className="field mt-1" maxLength={500} value={editing.form.note} onChange={e => set(f => ({ ...f, note: e.target.value }))} /></label>
      {editing.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.form.active} onChange={e => set(f => ({ ...f, active: e.target.checked }))} /> Activo (los inactivos no se ofrecen al iniciar una elaboración)</label>}
      <div className="flex gap-2"><Button disabled={busy || !editing.form.name.trim() || !editing.form.inputs.some(r => r.supplyId)} onClick={() => void save()}>Guardar proceso</Button><Button variant="secondary" disabled={busy} onClick={() => { setEditing(null); setError(null); }}>Cancelar</Button></div>
    </fieldset>}

    {processes.loading && <p>Cargando procesos…</p>}
    {!processes.loading && !processes.items.length && <p className="text-sm text-charcoal-500">Todavía no hay procesos. {canManage ? 'Cree el primero con «Nuevo proceso».' : 'Producción o administración deben crearlos.'}</p>}
    {processes.items.some(p => !p.active) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Mostrar procesos desactivados</label>}
    {shown.map(p => <article key={p.id} className={'card p-4 space-y-1 ' + (p.active ? '' : 'opacity-60')}>
      <div className="flex justify-between gap-2"><h3 className="font-semibold">{p.name}</h3><span className="text-xs">{p.active ? (p.expectedYieldPct != null ? `Esperado ${p.expectedYieldPct} %` : 'Sin rendimiento esperado') : 'Desactivado'}</span></div>
      {p.refLabel && <p className="text-xs text-charcoal-500">Tanda: {p.refLabel}</p>}
      <p className="text-sm">Insumos: {p.inputs.map(i => `${supplyName(i.supplyId)} ${i.qty.toLocaleString('es-CL')} ${units.get(i.supplyId) ?? ''}`).join(' · ')}</p>
      {p.outputs.length > 0 && <p className="text-sm">Obtiene: {p.outputs.map(productName).join(' · ')}</p>}
      {p.note && <p className="text-xs text-charcoal-500">{p.note}</p>}
      {canManage && !editing && <button className="text-sm underline" onClick={() => { setFlash(''); setEditing({ id: p.id, form: toForm(p) }); }}>Editar</button>}
    </article>)}
  </section>;
}
