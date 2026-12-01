import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { Pill } from '@/components/ui/DataTable';
import { ModalShell } from '@/components/ui/Sheet';
import { logActivity, markLost, postpone, reassign, reopen, setNextAction } from '@/data/opportunities';
import { ACTIVITY_LABEL, LOST_REASON_LABEL, NEXT_ACTION_LABEL, ORIGIN_LABEL, STATUS_LABEL, isOpen, isOverdue, type Opportunity } from '@/domain/opportunities';
import type { AppUser } from '@/domain/types';
import { describeFirestoreError } from '@/lib/errors';
import { formatDateShort, todayInSantiago } from '@/lib/format';
import { ActivityForm, LostForm, NextActionForm, PostponeForm } from './forms';
import { STATUS_TONE } from './statusTone';

// ---------- Ficha ----------

export function OpportunityDetail({ o, uid, canManage, manageAll, executives, nameOf, onClose }: {
  o: Opportunity; uid: string; canManage: boolean; manageAll: boolean; executives: AppUser[]; nameOf: (u?: string) => string; onClose: () => void;
}) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<null | 'actividad' | 'proxima' | 'postergar' | 'perder' | 'reabrir'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayInSantiago();
  const open = isOpen(o);
  const canOrder = canManage && open && !!o.ownerUid && (o.ownerUid === uid || manageAll);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(); setMode(null); } catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }

  return (
    <ModalShell title={o.clientSnapshot.fantasyName ?? o.clientSnapshot.name} eyebrow={`Oportunidad · ${ORIGIN_LABEL[o.origin]}`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Pill>
          <span className="text-xs text-charcoal-500">{o.ownerUid ? nameOf(o.ownerUid) : 'Sin asignar'}</span>
          <Link to={`/clientes/${o.clientId}`} className="text-xs underline text-charcoal-500">Ficha del cliente</Link>
        </div>
        <div>
          <p className="font-semibold text-charcoal-900">{o.title}</p>
          {o.productsOfInterest.length > 0 && <p className="text-xs text-charcoal-500 mt-1">Productos: {o.productsOfInterest.join(' · ')}</p>}
          {o.notes && <p className="text-sm text-charcoal-700 mt-2 whitespace-pre-line">{o.notes}</p>}
        </div>

        {open && (
          <div className="rounded-md border border-charcoal-100 p-3 text-sm">
            {o.status === 'postergada'
              ? <p>Postergada: retomar el <strong>{o.postponedUntil ? formatDateShort(o.postponedUntil) : '—'}</strong></p>
              : o.nextAction
                ? <p className={isOverdue(o, today) ? 'text-red-700' : ''}>Próxima acción: <strong>{NEXT_ACTION_LABEL[o.nextAction.type]}</strong> el {formatDateShort(o.nextAction.date)}{o.nextAction.note ? ` · ${o.nextAction.note}` : ''}</p>
                : <p className="text-charcoal-500">Sin próxima acción.</p>}
          </div>
        )}
        {o.status === 'perdida' && <p className="text-sm text-red-700">Perdida: {o.lostReason ? LOST_REASON_LABEL[o.lostReason] : ''}{o.lostNote ? ` · ${o.lostNote}` : ''}</p>}

        {canManage && mode === null && (
          <div className="flex flex-wrap gap-2">
            {open && <Button size="sm" onClick={() => setMode('actividad')}>Registrar visita o llamada</Button>}
            {canOrder && <Button size="sm" variant="secondary" onClick={() => navigate(`/vendedor/nuevo?oportunidad=${o.id}`)}>Muestras o pedido</Button>}
            {open && <Button size="sm" variant="secondary" onClick={() => setMode('proxima')}>Próxima acción</Button>}
            {open && <Button size="sm" variant="ghost" onClick={() => setMode('postergar')}>Postergar</Button>}
            {open && <Button size="sm" variant="ghost" onClick={() => setMode('perder')}>Perdida</Button>}
            {!open && o.status !== 'ganada' && <Button size="sm" variant="secondary" onClick={() => setMode('reabrir')}>Reabrir</Button>}
          </div>
        )}
        {!canManage && open && <p className="text-xs text-charcoal-300">Solo lectura.</p>}

        {mode === 'actividad' && <ActivityForm busy={busy} onCancel={() => setMode(null)} onSave={(type, note, next) => run(() => logActivity(o, uid, type, note, next))} />}
        {mode === 'proxima' && <NextActionForm busy={busy} initial={o.nextAction} onCancel={() => setMode(null)} onSave={(n) => run(() => setNextAction(o, uid, n))} />}
        {mode === 'reabrir' && <NextActionForm busy={busy} title="Reabrir con una próxima acción" onCancel={() => setMode(null)} onSave={(n) => run(() => reopen(o, uid, n))} />}
        {mode === 'postergar' && <PostponeForm busy={busy} onCancel={() => setMode(null)} onSave={(until, note) => run(() => postpone(o, uid, until, note))} />}
        {mode === 'perder' && <LostForm busy={busy} onCancel={() => setMode(null)} onSave={(r, note) => run(() => markLost(o, uid, r, note))} />}
        {error && <ErrorBanner message={error} />}

        {manageAll && open && (
          <label className="block">
            <span className="eyebrow block mb-1">Ejecutivo</span>
            <select value={o.ownerUid ?? ''} disabled={busy} onChange={(e) => { const u = executives.find((x) => x.uid === e.target.value); if (u) void run(() => reassign(o, uid, u.uid, u.displayName)); }} className="field h-9 text-sm w-full sm:max-w-xs">
              {!o.ownerUid && <option value="">Sin asignar</option>}
              {executives.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
            </select>
          </label>
        )}

        {o.orderIds.length > 0 && (
          <div>
            <p className="eyebrow mb-1">Pedidos</p>
            <div className="flex flex-wrap gap-2">{o.orderIds.map((id) => <Link key={id} to={`/vendedor/mis/${id}`} className="font-mono text-xs underline">{id}{o.wonOrderId === id ? ' · ganó' : ''}</Link>)}</div>
          </div>
        )}

        <div>
          <p className="eyebrow mb-1">Historial</p>
          <ul className="space-y-1.5">
            {[...o.activity].sort((a, b) => b.at - a.at).map((a, i) => (
              <li key={i} className="text-xs text-charcoal-700">
                <span className="text-charcoal-300">{new Date(a.at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}</span>{' '}
                <span className="font-semibold">{ACTIVITY_LABEL[a.type]}</span>{a.by !== 'sistema' ? ` · ${nameOf(a.by)}` : ''}{a.orderId ? ` · ${a.orderId}` : ''}{a.note ? ` · ${a.note}` : ''}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </ModalShell>
  );
}
