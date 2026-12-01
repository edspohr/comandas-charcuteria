import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { useClients } from '@/data/clients';
import { dismissCandidate, loadCandidates, useCandidates } from '@/data/opportunities';
import { type OpportunityCandidate } from '@/domain/opportunities';
import type { AppUser } from '@/domain/types';
import { describeFirestoreError } from '@/lib/errors';
import { addDaysIso, todayInSantiago } from '@/lib/format';
import { formatCLP } from '@/lib/pricing';
import Chip from '@/components/ui/Chip';

// Pestaña «Informe»: candidatos del informe de venta cruzada para asignar.

// ---------- Informe de oportunidades ----------

export function CandidatesView({ uid, executives }: { uid: string; executives: AppUser[] }) {
  const { candidates, loading } = useCandidates(true);
  const { clients } = useClients();
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const byRut = useMemo(() => new Map(clients.filter((c) => c.rut).map((c) => [normRut(c.rut!), c])), [clients]);
  const [show, setShow] = useState<'pendiente' | 'todas'>('pendiente');
  const [picked, setPicked] = useState<Record<string, string>>({}); // candidateId → ownerUid
  const [visitBy, setVisitBy] = useState(addDaysIso(todayInSantiago(), 7));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clientFor = (c: OpportunityCandidate) => (c.clientId ? byId.get(c.clientId) : undefined) ?? byRut.get(normRut(c.rut));
  const defaultOwner = (c: OpportunityCandidate) => {
    const first = (c.vendedorActual ?? '').split(' ')[0]?.toLowerCase();
    return (first && executives.find((u) => u.displayName.toLowerCase().startsWith(first))?.uid) || '';
  };
  const list = candidates.filter((c) => show === 'todas' || c.status === 'pendiente');
  const n = Object.keys(picked).length;

  async function load() {
    setBusy(true); setError(null); setMsg(null);
    try {
      const picks = Object.entries(picked).map(([id, owner]) => {
        const candidate = candidates.find((c) => c.id === id)!;
        return { candidate, client: clientFor(candidate)!, ownerUid: owner || null };
      });
      await loadCandidates(picks, visitBy, uid);
      setPicked({}); setMsg(`${picks.length} oportunidad${picks.length === 1 ? '' : 'es'} cargada${picks.length === 1 ? '' : 's'}.`);
    } catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }

  if (loading) return <p className="text-sm text-charcoal-300">Cargando…</p>;
  if (candidates.length === 0) return <p className="text-sm text-charcoal-300">El informe todavía no está cargado. Edmundo lo sube con <code>scripts/import-oportunidades.ts</code>.</p>;

  return (
    <div className="space-y-3">
      <p className="text-xs text-charcoal-500">Elija qué clientes del informe pasan a ser oportunidades y a qué ejecutivo. Se crean con una visita como primera acción.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Chip active={show === 'pendiente'} onClick={() => setShow('pendiente')}>Por revisar</Chip>
        <Chip active={show === 'todas'} onClick={() => setShow('todas')}>Todas</Chip>
        <label className="ml-auto text-xs text-charcoal-500">Visitar antes del <input type="date" value={visitBy} min={todayInSantiago()} onChange={(e) => setVisitBy(e.target.value)} className="field h-9 text-sm ml-1" /></label>
        <Button size="sm" disabled={busy || n === 0 || !visitBy} onClick={load}>{busy ? 'Cargando…' : `Cargar ${n} seleccionada${n === 1 ? '' : 's'}`}</Button>
      </div>
      {msg && <p className="text-sm text-emerald-800">{msg}</p>}
      {error && <ErrorBanner message={error} />}
      <ul className="card divide-y divide-charcoal-100">
        {list.map((c) => {
          const client = clientFor(c);
          const isPicked = c.id in picked;
          const pending = c.status === 'pendiente';
          return (
            <li key={c.id} className="p-3 flex items-start gap-3">
              <input type="checkbox" className="mt-1" disabled={!pending || !client} checked={isPicked}
                onChange={(e) => setPicked((p) => { const n = { ...p }; if (e.target.checked) n[c.id] = defaultOwner(c); else delete n[c.id]; return n; })} />
              <div className="min-w-0 flex-1">
                <p className="text-sm"><span className="text-charcoal-300">#{c.rank}</span> <span className="font-semibold text-charcoal-900">{c.fantasyName || c.razonSocial}</span> <span className="text-[11px] text-charcoal-300">{c.comuna ?? ''}{c.ventas12mCLP ? ` · ${formatCLP(c.ventas12mCLP)} en 12 meses` : ''}</span></p>
                <p className="text-xs text-charcoal-500">{c.productosSugeridos.slice(0, 5).join(' · ')}</p>
                {c.propuesta && <details className="text-xs text-charcoal-700 mt-1"><summary className="cursor-pointer text-charcoal-500">Propuesta</summary><p className="mt-1 whitespace-pre-line">{c.propuesta}</p></details>}
                {!client && <p className="text-[11px] text-red-700 mt-1">No está en Clientes (RUT {c.rut}).</p>}
                {c.status !== 'pendiente' && <p className="text-[11px] text-charcoal-300 mt-1">{c.status === 'cargada' ? 'Cargada' : 'Descartada'}</p>}
              </div>
              <div className="shrink-0 flex flex-col items-end gap-1">
                {isPicked && (
                  <select value={picked[c.id]} onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.value }))} className="field h-8 text-xs">
                    <option value="">Sin asignar</option>
                    {executives.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                  </select>
                )}
                {pending && !isPicked && <button className="text-[11px] underline text-charcoal-300" onClick={() => void dismissCandidate(c.id, uid)}>Descartar</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const normRut = (r: string) => r.replace(/[^0-9kK]/g, '').toUpperCase();
