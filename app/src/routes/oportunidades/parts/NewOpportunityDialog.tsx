import { SHEET_ACTIONS } from '@/components/ui/Sheet';
import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { ModalShell } from '@/components/ui/Sheet';
import NuevoClienteDialog from '@/components/clients/NuevoClienteDialog';
import { matchClients, matchExecutive } from '@/domain/oppMatch';
import { clientAltName } from '@/domain/parse/client';
import type { DictatedOpportunity } from '@/domain/parse/opportunity';
import { searchClients, useClients } from '@/data/clients';
import { createOpportunity } from '@/data/opportunities';
import { type NextActionType } from '@/domain/opportunities';
import type { AppUser, Client } from '@/domain/types';
import { describeFirestoreError } from '@/lib/errors';
import { addDaysIso, todayInSantiago } from '@/lib/format';
import { NextFields } from './forms';

// Nueva oportunidad, escrita o desde el dictado (confirmación con cliente y productos).

// ---------- Nueva oportunidad ----------

export function NewOpportunityDialog({ uid, manageAll, executives, dictated, onClose, onCreated }: { uid: string; manageAll: boolean; executives: AppUser[]; dictated?: DictatedOpportunity | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { clients } = useClients();
  // Dictado (Fase 5): todo viene prellenado y se confirma aquí.
  const dictOwner = dictated && manageAll ? matchExecutive(dictated.ownerName, executives) : null;
  const [q, setQ] = useState(dictated?.clientName ?? '');
  const [client, setClient] = useState<Client | null>(null);
  const [newClient, setNewClient] = useState(false);
  const [title, setTitle] = useState(dictated?.title ?? '');
  const [products, setProducts] = useState(dictated?.products.join(', ') ?? '');
  const [notes, setNotes] = useState(dictated?.notes ?? '');
  const [owner, setOwner] = useState<string>(manageAll ? dictOwner ?? '' : uid);
  const [nextType, setNextType] = useState<NextActionType>(dictated?.actionType ?? 'visita');
  const [nextDate, setNextDate] = useState(dictated?.date && dictated.date >= todayInSantiago() ? dictated.date : addDaysIso(todayInSantiago(), 2));
  const dictClients = useMemo(() => (dictated ? matchClients(dictated.clientName, dictated.clientRut, clients.filter((c) => !c.isInternalShop)) : []), [dictated, clients]);
  // Un solo candidato del dictado: queda elegido (se puede «Cambiar»).
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || client || dictClients.length !== 1) return;
    autoPicked.current = true;
    setClient(dictClients[0]);
  }, [dictClients, client]);
  const review = dictated ? [
    !client && 'cliente',
    manageAll && !owner && (dictated.ownerName ? `ejecutivo («${dictated.ownerName}» no calza)` : 'ejecutivo'),
    !dictated.date && 'fecha',
  ].filter(Boolean) as string[] : [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const results = useMemo(() => (q.trim() ? searchClients(clients.filter((c) => !c.isInternalShop), q).slice(0, 8) : []), [clients, q]);

  async function save() {
    if (!client) return;
    setBusy(true); setError(null);
    try {
      const id = await createOpportunity({
        client, title: title.trim() || 'Visita comercial',
        ownerUid: owner || null,
        origin: owner === uid ? 'propia' : 'asignada',
        productsOfInterest: products.split(/[,\n]/).map((p) => p.trim()).filter(Boolean),
        notes, nextAction: { type: nextType, date: nextDate },
      }, uid);
      onCreated(id);
    } catch (e) { setError(describeFirestoreError(e)); setBusy(false); }
  }

  return (
    <ModalShell title={dictated ? 'Confirmar oportunidad dictada' : 'Nueva oportunidad'} eyebrow="Oportunidades" onClose={onClose}>
      <div className="space-y-3">
        {dictated && (
          <div className="card p-3 bg-cream-100/60">
            <p className="eyebrow mb-1">Lo que se dictó</p>
            <p className="text-xs text-charcoal-700 italic max-h-24 overflow-y-auto overscroll-contain">«{dictated.transcript}»</p>
            {review.length > 0 && <p className="text-xs text-brass-700 mt-1.5">Revise: {review.join(', ')}.</p>}
          </div>
        )}
        {!client && dictClients.length > 0 && (
          <div>
            <p className="eyebrow mb-1">¿Es alguno de estos clientes?</p>
            <ul className="card divide-y divide-charcoal-100">
              {dictClients.map((c) => <li key={c.id}><button className="w-full text-left p-2.5 text-sm hover:bg-cream-100/60" onClick={() => setClient(c)}>{c.fantasyName ?? c.name}{clientAltName(c) ? <span className="text-[11px] text-charcoal-500"> · {clientAltName(c)}</span> : null} <span className="text-[11px] text-charcoal-300">{c.rut ?? ''}</span></button></li>)}
            </ul>
          </div>
        )}
        {client ? (
          <div className="card p-3 flex items-center justify-between gap-2">
            <div className="min-w-0"><p className="text-sm font-semibold truncate">{client.fantasyName ?? client.name}</p><p className="text-[11px] text-charcoal-300">{client.rut ?? 'Sin RUT'}</p></div>
            <button className="text-xs underline" onClick={() => setClient(null)}>Cambiar</button>
          </div>
        ) : (
          <div>
            <label className="eyebrow block mb-1">Cliente</label>
            {/* Sin autoFocus tras un dictado: en el teléfono el teclado tapaba lo dictado. */}
            <input autoFocus={!dictated && !window.matchMedia?.('(pointer: coarse)').matches} type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, razón social o RUT" className="field h-10 text-sm w-full" />
            {results.length > 0 && !(dictClients.length > 0 && q === (dictated?.clientName ?? '')) && (
              <ul className="card divide-y divide-charcoal-100 mt-1">
                {results.map((c) => <li key={c.id}><button className="w-full text-left p-2.5 text-sm hover:bg-cream-100/60" onClick={() => setClient(c)}>{c.fantasyName ?? c.name}{clientAltName(c) ? <span className="text-[11px] text-charcoal-500"> · {clientAltName(c)}</span> : null} <span className="text-[11px] text-charcoal-300">{c.rut ?? ''}</span></button></li>)}
              </ul>
            )}
            <button className="text-xs underline mt-1.5" onClick={() => setNewClient(true)}>+ Cliente nuevo (prospecto)</button>
          </div>
        )}
        <div>
          <label className="eyebrow block mb-1">Qué se busca</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Ofrecer prosciutto y guanciale para la carta" className="field h-10 text-sm w-full" />
        </div>
        <div>
          <label className="eyebrow block mb-1">Productos de interés</label>
          <input value={products} onChange={(e) => setProducts(e.target.value)} placeholder="Separados por coma" className="field h-10 text-sm w-full" />
        </div>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (opcional)" className="field text-sm w-full min-h-16 py-2" />
        {manageAll && (
          <div>
            <label className="eyebrow block mb-1">Ejecutivo</label>
            <select value={owner} onChange={(e) => setOwner(e.target.value)} className="field h-10 text-sm w-full">
              <option value="">Sin asignar (bandeja)</option>
              {executives.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}{u.uid === uid ? ' (yo)' : ''}</option>)}
            </select>
          </div>
        )}
        <NextFields type={nextType} date={nextDate} onType={setNextType} onDate={setNextDate} label="Fecha y primera acción *" />
        {error && <ErrorBanner message={error} />}
        <div className={SHEET_ACTIONS}>
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button className="flex-[2]" disabled={busy || !client || !nextDate} onClick={save}>{busy ? 'Guardando…' : !client ? 'Elija el cliente' : 'Crear oportunidad'}</Button>
        </div>
      </div>
      {newClient && <NuevoClienteDialog uid={uid} initial={{ fantasyName: q }} onClose={() => setNewClient(false)} onCreated={(c) => { setClient(c); setNewClient(false); }} />}
    </ModalShell>
  );
}
