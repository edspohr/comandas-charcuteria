import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCLP } from '@/lib/pricing';
import {  productRows, type ProductGroup } from '@/domain/bsaleAnalytics';
import { Card, Metric, Table } from '@/components/panel/PanelUI';
import { AXIS, Ctx, GRID, Seg, TOOLTIP, WOOD, WOOD_LIGHT, deltaTxt, money, num, pct } from './shared';

// ---------- Productos ----------

export function Productos(c: Ctx) {
  const [group, setGroup] = useState<ProductGroup>('producto');
  const [q, setQ] = useState('');
  const rows = useMemo(() => productRows(c.cur.lines, c.cmp.lines, c.dims, c.costs, group), [c.cur, c.cmp, c.dims, c.costs, group]);
  const shown = q ? rows.filter((r) => `${r.name} ${r.format} ${r.type}`.toLowerCase().includes(q.toLowerCase())) : rows;
  const types = useMemo(() => productRows(c.cur.lines, c.cmp.lines, c.dims, c.costs, 'tipo').slice(0, 12), [c.cur, c.cmp, c.dims, c.costs]);
  const abc = (k: 'A' | 'B' | 'C') => rows.filter((r) => r.abc === k && r.net > 0).length;
  const noSale = rows.filter((r) => r.net <= 0 && r.cmpNet > 0).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <Metric label="Clase A" value={abc('A')} sub="hacen el 80% de la venta" />
        <Metric label="Clase B" value={abc('B')} sub="el 15% siguiente" />
        <Metric label="Clase C" value={abc('C')} sub="el último 5%" />
        <Metric label="Dejaron de venderse" value={noSale} sub="vendían en la comparación" tone={noSale ? 'warn' : undefined} />
        <Metric label="Margen bruto" value={pct(c.tCur.marginPct, 1)} sub={`costo conocido en ${pct(c.tCur.costCoverage * 100)} de la venta`} tone={c.tCur.costCoverage < 0.6 ? 'warn' : undefined} />
      </div>
      <Card title="Venta por tipo de producto">
        <ResponsiveContainer width="100%" height={Math.max(160, types.length * 26)}>
          <BarChart data={types} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
            <XAxis type="number" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v as number)} />
            <YAxis dataKey="name" type="category" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} width={150} />
            <Tooltip contentStyle={TOOLTIP} formatter={(v, n) => [formatCLP(v as number), n === 'net' ? 'Período' : 'Comparación']} />
            <Bar dataKey="cmpNet" fill={WOOD_LIGHT} opacity={0.5} radius={[0, 3, 3, 0]} />
            <Bar dataKey="net" fill={WOOD} radius={[0, 3, 3, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <div className="flex flex-wrap items-center gap-2">
        <Seg value={group} onChange={setGroup} options={[['producto', 'Por producto'], ['variante', 'Por formato'], ['tipo', 'Por tipo']]} />
        <input className="field h-9 text-sm max-w-xs" placeholder="Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Table title="Productos (clic para ver el detalle)" rows={shown} max={150} onRow={(r) => group !== 'tipo' && c.open({ kind: 'producto', key: r.key, group })}
        export={{ name: `productos-${group}`, rows: shown }}
        cols={[
          ['name', 'Producto', (v, r) => <span>{v as string}{r.format ? <span className="text-charcoal-300 font-normal"> · {r.format as string}</span> : null}</span>],
          ['abc', 'ABC'], ['units', 'Unid.', (v) => num(v as number, 1)], ['kg', 'Kg', (v) => (v == null ? '—' : num(v as number, 1))],
          ['net', 'Neto', (v) => formatCLP(v as number)], ['share', '% venta', (v) => pct(v as number, 1)], ['avgPrice', 'Precio prom.', (v) => formatCLP(v as number)],
          ['marginPct', 'Margen', (v) => pct(v as number | null, 1)], ['clients', 'Clientes'], ['cmpNet', 'Comparación', (v) => formatCLP(v as number)], ['delta', 'Var.', (v) => deltaTxt(v as number | null)],
        ]}
        rowTone={(r) => (r.marginPct != null && r.marginPct < 15 ? 'bad' : r.net <= 0 && r.cmpNet > 0 ? 'warn' : undefined)} />
    </div>
  );
}
