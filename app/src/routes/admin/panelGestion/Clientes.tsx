import { useMemo, useState } from 'react';
import { formatCLP } from '@/lib/pricing';
import { concentration, delta, CLIENT_STATUS_LABEL, type ClientStatus } from '@/domain/bsaleAnalytics';
import { Metric, Table } from '@/components/panel/PanelUI';
import { Ctx, Seg, dShort, deltaTxt, money, num, pct } from './shared';

// ---------- Clientes ----------

export function Clientes(c: Ctx) {
  const [status, setStatus] = useState<ClientStatus | 'todos'>('todos');
  const [q, setQ] = useState('');
  const conc = useMemo(() => concentration(c.clients), [c.clients]);
  const count = (s: ClientStatus) => c.clients.filter((r) => r.status === s).length;
  const lost = useMemo(() => c.clients.filter((r) => r.net <= 0 && r.cmpNet > 0), [c.clients]);
  const shown = c.clients.filter((r) => (status === 'todos' || r.status === status) && (!q || `${r.name} ${r.rut}`.toLowerCase().includes(q.toLowerCase())));
  const store = c.cur.docs.filter((d) => d.clientId === '0').reduce((s, d) => s + d.net, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
        <Metric label="Compraron" value={num(conc.buyers)} delta={delta(conc.buyers, c.tCmp.clients)} sub="en el período" />
        <Metric label="Nuevos" value={count('nuevo')} sub="primera compra en el período" />
        <Metric label="En riesgo" value={count('en_riesgo')} sub="atrasados vs su ritmo" tone={count('en_riesgo') ? 'warn' : undefined} />
        <Metric label="Perdidos" value={count('perdido')} sub={`${lost.length} compraron en la comparación y no ahora`} tone={count('perdido') ? 'bad' : undefined} />
        <Metric label="Top 10" value={pct(conc.top10Share)} sub="de la venta" />
        <Metric label="80% de la venta" value={`${conc.n80} clientes`} sub={store ? `+ mesón sin cliente ${money(store)}` : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Seg value={status} onChange={setStatus} options={[['todos', 'Todos'], ['activo', 'Activos'], ['nuevo', 'Nuevos'], ['en_riesgo', 'En riesgo'], ['perdido', 'Perdidos']]} />
        <input className="field h-9 text-sm max-w-xs" placeholder="Buscar cliente o RUT…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Table title="Cartera (clic para ver el detalle)" rows={shown} max={150} onRow={(r) => c.open({ kind: 'cliente', id: r.id })} export={{ name: 'clientes', rows: shown }}
        note="Ritmo = días promedio entre compras en los últimos 13 meses. En riesgo: atrasado 1,5 veces su ritmo (mín. 21 días). Perdido: 3 veces (mín. 60 días)."
        cols={[
          ['name', 'Cliente'], ['seller', 'Vendedor'], ['net', 'Neto', (v) => formatCLP(v as number)], ['delta', 'Var.', (v) => deltaTxt(v as number | null)],
          ['docs', 'Docs'], ['ticket', 'Ticket', (v) => formatCLP(v as number)], ['net12', '12 meses', (v) => formatCLP(v as number)],
          ['interval', 'Ritmo', (v) => (v == null ? '—' : `${Math.round(v as number)} d`)], ['last', 'Última', (v) => dShort(v as string)],
          ['status', 'Estado', (v) => CLIENT_STATUS_LABEL[v as ClientStatus]],
        ]}
        rowTone={(r) => (r.status === 'perdido' ? 'bad' : r.status === 'en_riesgo' ? 'warn' : undefined)} />
    </div>
  );
}
