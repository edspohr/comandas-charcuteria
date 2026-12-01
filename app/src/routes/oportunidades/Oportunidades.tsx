import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { Icon } from '@/components/ui/Icon';
import VoiceOpportunity from '@/components/opportunities/VoiceOpportunity';
import { useProducts } from '@/data/products';
import type { DictatedOpportunity } from '@/domain/parse/opportunity';
import { useCurrentUser } from '@/data/auth';
import { useUsers } from '@/data/users';
import { useOpportunities } from '@/data/opportunities';
import { agendaFor, dueDate, isOpen } from '@/domain/opportunities';
import { can } from '@/domain/permissions';
import { todayInSantiago } from '@/lib/format';
import Chip from '@/components/ui/Chip';
import { CandidatesView } from './parts/CandidatesView';
import { NewOpportunityDialog } from './parts/NewOpportunityDialog';
import { OppList } from './parts/OppList';
import { OpportunityDetail } from './parts/OpportunityDetail';
import { TeamView } from './parts/TeamView';

// Oportunidades comerciales. El ejecutivo ve su agenda (lo que toca hoy o
// está vencido) y gestiona las suyas; super administración ve todas, asigna,
// reasigna, revisa al equipo y carga el informe de oportunidades.

type Tab = 'agenda' | 'abiertas' | 'cerradas' | 'equipo' | 'sinAsignar' | 'informe';


export default function Oportunidades() {
  const { current } = useCurrentUser();
  const uid = current!.appUser.uid;
  const role = current!.appUser.role;
  const manageAll = can(role, 'opportunity.manageAll');
  const viewAll = can(role, 'opportunity.viewAll');
  const canCreate = can(role, 'opportunity.manageOwn');
  const { opportunities, loading, error } = useOpportunities(viewAll ? { all: true } : { ownerUid: uid });
  const { users, nameOf, sellers } = useUsers();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? (viewAll && !canCreate ? 'equipo' : 'agenda');
  const setTab = (t: Tab) => setParams((p) => { p.set('tab', t); return p; }, { replace: true });
  const [owner, setOwner] = useState<string>(manageAll ? 'todos' : uid);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [dictated, setDictated] = useState<DictatedOpportunity | null>(null);
  const { products: catalog } = useProducts();
  const today = todayInSantiago();

  const executives = useMemo(() => sellers.filter((u) => !u.placeholder).concat(users.filter((u) => u.role === 'superAdmin' && u.active !== false && !u.placeholder)), [sellers, users]);
  const mine = useMemo(() => (owner === 'todos' ? opportunities : opportunities.filter((o) => (o.ownerUid ?? '') === owner)), [opportunities, owner]);
  const agenda = useMemo(() => agendaFor(mine, today), [mine, today]);
  const open = useMemo(() => mine.filter((o) => isOpen(o) && o.ownerUid).sort((a, b) => (dueDate(a) ?? '9').localeCompare(dueDate(b) ?? '9')), [mine]);
  const closed = useMemo(() => mine.filter((o) => !isOpen(o)), [mine]);
  const unassigned = useMemo(() => opportunities.filter((o) => isOpen(o) && !o.ownerUid), [opportunities]);
  const selected = opportunities.find((o) => o.id === openId) ?? null;

  const tabs: Array<[Tab, string, number?]> = [
    ['agenda', 'Agenda', agenda.length],
    ['abiertas', 'Abiertas', open.length],
    ['cerradas', 'Cerradas'],
    ...(viewAll ? [['equipo', 'Equipo'] as [Tab, string]] : []),
    ...(manageAll ? [['sinAsignar', 'Sin asignar', unassigned.length] as [Tab, string, number], ['informe', 'Del informe'] as [Tab, string]] : []),
  ];

  return (
    <div>
      {/* Título y botones: en pantallas angostas los botones bajan a su propia
          fila en vez de apretar (y tapar) el título. */}
      <header className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h1 className="text-xl sm:text-2xl font-semibold text-charcoal-900 tracking-display uppercase">Oportunidades</h1>
          <p className="text-xs text-charcoal-300 mt-1">{viewAll ? 'Todo el equipo' : 'Sus oportunidades'} · {opportunities.filter(isOpen).length} abiertas</p>
        </div>
        {canCreate && (
          <div className="flex gap-2 shrink-0">
            <Button size="sm" variant="secondary" onClick={() => setDictating(true)} title="Grabar o escribir la oportunidad y ordenarla con IA" aria-label="Dictar oportunidad">🎤 Dictar</Button>
            <Button size="sm" onClick={() => { setDictated(null); setCreating(true); }}><Icon name="plus" size={14} /> Oportunidad</Button>
          </div>
        )}
      </header>

      <div className="mb-3 space-y-2">
        <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          {tabs.map(([t, label, n]) => (
            <Chip key={t} active={tab === t} onClick={() => setTab(t)}>{label}{n ? <span className="ml-1 rounded-full bg-brass-100 text-brass-700 px-1.5">{n}</span> : null}</Chip>
          ))}
        </div>
        {viewAll && (tab === 'agenda' || tab === 'abiertas' || tab === 'cerradas') && (
          <select value={owner} onChange={(e) => setOwner(e.target.value)} className="field h-9 text-sm sm:max-w-xs">
            <option value="todos">Todos los ejecutivos</option>
            {executives.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
          </select>
        )}
      </div>

      {loading && <p className="text-sm text-charcoal-300">Cargando…</p>}
      {error && <ErrorBanner message={error} />}

      {!loading && tab === 'agenda' && <OppList items={agenda} today={today} nameOf={nameOf} showOwner={viewAll} onOpen={setOpenId} empty="Nada pendiente para hoy. Las oportunidades aparecen aquí el día de su próxima acción o cuando vuelven de una postergación." />}
      {!loading && tab === 'abiertas' && <OppList items={open} today={today} nameOf={nameOf} showOwner={viewAll} onOpen={setOpenId} empty="Sin oportunidades abiertas." />}
      {!loading && tab === 'cerradas' && <OppList items={closed} today={today} nameOf={nameOf} showOwner={viewAll} onOpen={setOpenId} empty="Todavía no hay oportunidades ganadas ni perdidas." />}
      {!loading && tab === 'sinAsignar' && <OppList items={unassigned} today={today} nameOf={nameOf} showOwner onOpen={setOpenId} empty="Todas las oportunidades tienen ejecutivo." />}
      {!loading && tab === 'equipo' && <TeamView opportunities={opportunities} today={today} nameOf={nameOf} onPick={(u) => { setOwner(u || 'todos'); setTab('abiertas'); }} />}
      {tab === 'informe' && manageAll && <CandidatesView uid={uid} executives={executives} />}

      {selected && <OpportunityDetail o={selected} uid={uid} canManage={manageAll || (canCreate && selected.ownerUid === uid)} manageAll={manageAll} executives={executives} nameOf={nameOf} onClose={() => setOpenId(null)} />}
      {dictating && (
        <VoiceOpportunity
          executives={(manageAll ? executives : executives.filter((u) => u.uid === uid)).map((u) => u.displayName)}
          products={catalog.filter((p) => p.active && !p.discontinued).map((p) => p.name)}
          onClose={() => setDictating(false)}
          onRead={(d) => { setDictating(false); setDictated(d); setCreating(true); }}
        />
      )}
      {creating && <NewOpportunityDialog uid={uid} manageAll={manageAll} executives={executives} dictated={dictated} onClose={() => { setCreating(false); setDictated(null); }} onCreated={(id) => { setCreating(false); setDictated(null); setOpenId(id); }} />}
    </div>
  );
}
