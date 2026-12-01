import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCLP } from '@/lib/pricing';
import { delta, series, byKind, byWeekday } from '@/domain/bsaleAnalytics';
import { Card, Export, Table } from '@/components/panel/PanelUI';
import { AXIS, Ctx, GOLD, GRID, Kpis, TOOLTIP, WOOD, WOOD_LIGHT, deltaTxt, money, num, pct } from './shared';

// ---------- Ventas ----------

export function Ventas(c: Ctx) {
  const pts = useMemo(() => series(c.cur.docs, c.cmp.docs, c.range, c.cmpRange), [c.cur, c.cmp, c.range, c.cmpRange]);
  const wd = useMemo(() => byWeekday(c.cur.docs), [c.cur]);
  const kinds = useMemo(() => byKind(c.cur.docs), [c.cur]);
  const nc = useMemo(() => {
    const m = new Map<string, { id: string; name: string; docs: number; net: number }>();
    for (const d of c.cur.docs) if (d.kind === 'nota_credito') { const r = m.get(d.clientId) ?? { id: d.clientId, name: c.clientInfo(d.clientId).name, docs: 0, net: 0 }; r.docs++; r.net += d.net; m.set(d.clientId, r); }
    return [...m.values()].sort((a, b) => a.net - b.net);
  }, [c.cur]);
  const monthly = useMemo(() => Object.entries(c.index).sort(([a], [b]) => b.localeCompare(a)).slice(0, 24).map(([m, e]) => ({
    month: m, net: e.net ?? 0, factory: c.settings.factoryOfficeId ? e.netByOffice?.[String(c.settings.factoryOfficeId)] ?? 0 : 0,
    store: c.settings.storeOfficeId ? e.netByOffice?.[String(c.settings.storeOfficeId)] ?? 0 : 0, docs: e.docCount,
    yoy: delta(e.net ?? 0, c.index[`${Number(m.slice(0, 4)) - 1}-${m.slice(5)}`]?.net ?? 0),
  })), [c.index, c.settings]);

  return (
    <div className="space-y-4">
      <Kpis tCur={c.tCur} tCmp={c.tCmp} />
      <Card title="Venta neta por día (por semana en períodos largos)" action={<Export name="ventas-serie" rows={pts} cols={[['date', 'Desde'], ['cur', 'Período CLP'], ['cmp', 'Comparación CLP']]} />}>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={pts} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
            <XAxis dataKey="label" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} minTickGap={12} />
            <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v as number)} width={56} />
            <Tooltip contentStyle={TOOLTIP} formatter={(v, n) => [formatCLP(v as number), n === 'cur' ? 'Período' : 'Comparación']} />
            <Bar dataKey="cmp" fill={WOOD_LIGHT} opacity={0.5} radius={[2, 2, 0, 0]} />
            <Bar dataKey="cur" fill={GOLD} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Por día de la semana">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={wd} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="name" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v as number)} width={56} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v, n) => [n === 'net' ? formatCLP(v as number) : v, n === 'net' ? 'Venta' : 'Documentos']} />
              <Bar dataKey="net" fill={WOOD} radius={[3, 3, 0, 0]}>{wd.map((w, i) => <Cell key={i} fill={w.net === Math.max(...wd.map((x) => x.net)) ? GOLD : WOOD} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Table title="Por tipo de documento" rows={kinds} cols={[['name', 'Tipo'], ['docs', 'Documentos', (v) => num(v as number)], ['net', 'Neto', (v) => formatCLP(v as number)]]} export={{ name: 'ventas-por-tipo-documento', rows: kinds }} />
      </div>
      <Table title="Mes a mes (24 meses)" rows={monthly} export={{ name: 'ventas-mensuales', rows: monthly }}
        cols={[['month', 'Mes'], ['net', 'Neto', (v) => formatCLP(v as number)], ['factory', 'Fábrica', (v) => formatCLP(v as number)], ['store', 'Tienda', (v) => formatCLP(v as number)], ['docs', 'Documentos', (v) => num(v as number)], ['yoy', 'vs. año ant.', (v) => deltaTxt(v as number | null)]]} />
      <Table title="Notas de crédito por cliente" rows={nc} onRow={(r) => r.id !== '0' && c.open({ kind: 'cliente', id: r.id })} export={{ name: 'notas-de-credito', rows: nc }}
        note={nc.length ? `${num(c.tCur.creditNotes)} notas por ${formatCLP(-c.tCur.creditNet)}: ${pct(c.tCur.net ? (-c.tCur.creditNet / (c.tCur.net - c.tCur.creditNet)) * 100 : 0, 1)} de lo facturado.` : undefined}
        cols={[['name', 'Cliente'], ['docs', 'Notas'], ['net', 'Monto neto', (v) => formatCLP(v as number)]]} />
    </div>
  );
}
