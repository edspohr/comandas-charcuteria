import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCLP } from '@/lib/pricing';
import { productRows, seasonality, series, CLIENT_STATUS_LABEL, type ClientStatus, type ProductRow } from '@/domain/bsaleAnalytics';
import { Card, Table } from '@/components/panel/PanelUI';
import { AXIS, Ctx, GOLD, GRID, Kpis, TOOLTIP, WOOD, WOOD_LIGHT, dShort, money } from './shared';

export function Resumen(c: Ctx) {
  const season = useMemo(() => seasonality(c.index, c.today, c.settings.storeOfficeId, c.f.officeId), [c.index, c.today, c.settings.storeOfficeId, c.f.officeId]);
  const pts = useMemo(() => series(c.cur.docs, c.cmp.docs, c.range, c.cmpRange), [c.cur, c.cmp, c.range, c.cmpRange]);
  const prods = useMemo(() => productRows(c.cur.lines, c.cmp.lines, c.dims, c.costs, 'producto'), [c.cur, c.cmp, c.dims, c.costs]);
  const movers = useMemo(() => {
    const withDelta = prods.filter((p) => Math.abs(p.net - p.cmpNet) > 0).map((p) => ({ ...p, diff: p.net - p.cmpNet }));
    return { up: [...withDelta].sort((a, b) => b.diff - a.diff).slice(0, 5), down: [...withDelta].sort((a, b) => a.diff - b.diff).slice(0, 5) };
  }, [prods]);
  const toCall = useMemo(() => c.clients.filter((r) => r.status === 'en_riesgo' || r.status === 'perdido').sort((a, b) => b.net12 - a.net12).slice(0, 8), [c.clients]);
  const channel = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of c.cur.docs) m.set(d.officeId, (m.get(d.officeId) ?? 0) + d.net);
    return [...m.entries()].map(([id, net]) => ({ name: c.officeName(id), net })).sort((a, b) => b.net - a.net);
  }, [c.cur]);
  const cmpLabel = c.compare === 'anio' ? 'Año anterior' : 'Período anterior';

  return (
    <div className="space-y-4">
      <Kpis tCur={c.tCur} tCmp={c.tCmp} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Ventas: período vs comparación">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={pts} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v as number)} width={56} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v, n) => [formatCLP(v as number), n === 'cur' ? 'Período' : cmpLabel]} />
              <Legend formatter={(v) => (v === 'cur' ? 'Período' : cmpLabel)} wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="cmp" stroke={WOOD_LIGHT} strokeWidth={1.5} strokeDasharray="4 3" dot={false} />
              <Line type="monotone" dataKey="cur" stroke={GOLD} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Estacionalidad: últimos 12 meses vs año anterior">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={season} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" stroke={AXIS} fontSize={10} tickLine={false} axisLine={false} interval={0} />
              <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v as number)} width={56} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v, n) => [v == null ? '—' : formatCLP(v as number), n === 'thisYear' ? 'Este año' : 'Año anterior']} />
              <Legend formatter={(v) => (v === 'thisYear' ? 'Este año' : 'Año anterior')} wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="lastYear" fill={WOOD_LIGHT} radius={[2, 2, 0, 0]} />
              <Bar dataKey="thisYear" fill={WOOD} radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Lo que más crece">
          <Movers rows={movers.up} open={c.open} />
        </Card>
        <Card title="Lo que más cae">
          <Movers rows={movers.down} open={c.open} />
        </Card>
        <Card title="Canal">
          <ul className="space-y-2 text-sm">
            {channel.map((ch) => (
              <li key={ch.name}>
                <div className="flex justify-between"><span className="text-charcoal-700">{ch.name}</span><span className="font-semibold tabular-nums">{money(ch.net)}</span></div>
                <div className="h-1.5 bg-charcoal-100 rounded mt-1"><div className="h-1.5 rounded bg-brass-500" style={{ width: `${c.tCur.net ? Math.max(0, (ch.net / c.tCur.net) * 100) : 0}%` }} /></div>
              </li>
            ))}
            {channel.length === 0 && <li className="text-xs text-charcoal-300">Sin ventas en el período.</li>}
          </ul>
        </Card>
      </div>
      <Table title="Clientes a llamar (dejaron de comprar a su ritmo habitual)" rows={toCall} onRow={(r) => c.open({ kind: 'cliente', id: r.id })}
        export={{ name: 'clientes-a-llamar', rows: c.clients.filter((r) => r.status === 'en_riesgo' || r.status === 'perdido') }}
        cols={[['name', 'Cliente'], ['seller', 'Vendedor'], ['last', 'Última compra', (v) => dShort(v as string)], ['interval', 'Compra cada', (v) => (v == null ? '—' : `${Math.round(v as number)} d`)], ['net12', 'Venta 12 m', (v) => formatCLP(v as number)], ['status', 'Estado', (v) => CLIENT_STATUS_LABEL[v as ClientStatus]]]}
        rowTone={(r) => (r.status === 'perdido' ? 'bad' : 'warn')} />
    </div>
  );
}

export function Movers({ rows, open }: { rows: Array<ProductRow & { diff: number }>; open: Ctx['open'] }) {
  if (!rows.length) return <p className="text-xs text-charcoal-300">Sin cambios.</p>;
  return (
    <ul className="divide-y divide-charcoal-100 text-sm">
      {rows.map((r) => (
        <li key={r.key} className="py-1.5 flex justify-between gap-2 cursor-pointer hover:bg-cream-100 -mx-1 px-1 rounded" onClick={() => open({ kind: 'producto', key: r.key, group: 'producto' })}>
          <span className="truncate text-charcoal-700">{r.name}</span>
          <span className={'tabular-nums font-semibold shrink-0 ' + (r.diff >= 0 ? 'text-emerald-700' : 'text-red-700')}>{r.diff >= 0 ? '+' : '−'}{money(Math.abs(r.diff))}</span>
        </li>
      ))}
    </ul>
  );
}
