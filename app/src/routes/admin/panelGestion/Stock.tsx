import { useMemo, useState } from 'react';
import { useVariantStock } from '@/data/facts';
import { formatCLP } from '@/lib/pricing';
import { stockAnalysis, STOCK_FLAG_LABEL, type StockFlag } from '@/domain/bsaleAnalytics';
import { Metric, Table } from '@/components/panel/PanelUI';
import { Ctx, Seg, money, num } from './shared';

// ---------- Stock ----------

export function Stock(c: Ctx) {
  const stock = useVariantStock();
  const [flag, setFlag] = useState<StockFlag | 'todos'>('todos');
  const [days, setDays] = useState(7);
  // Velocity ignores the global seller/office filters: it's the whole business.
  const allLines = c.facts.lines;
  const rows = useMemo(() => stockAnalysis(stock, allLines, c.today, c.dims, c.costs, c.settings.factoryOfficeId, c.settings.storeOfficeId, days), [stock, allLines, c.today, c.dims, c.costs, c.settings, days]);
  const n = (k: StockFlag) => rows.filter((r) => r.flag === k).length;
  const value = rows.reduce((s, r) => s + (r.stockValue ?? 0), 0);
  const restock = rows.filter((r) => r.restock > 0).sort((a, b) => (a.storeCoverage ?? 0) - (b.storeCoverage ?? 0));
  const shown = flag === 'todos' ? rows : rows.filter((r) => r.flag === flag);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <Metric label="Quiebres" value={n('quiebre')} sub="sin stock y con venta" tone={n('quiebre') ? 'bad' : undefined} />
        <Metric label="Stock bajo" value={n('bajo')} sub="menos de 7 días" tone={n('bajo') ? 'warn' : undefined} />
        <Metric label="Sobre-stock" value={n('sobre')} sub="más de 60 días" />
        <Metric label="Sin movimiento" value={n('sin_movimiento')} sub="con stock, sin venta en 90 días" />
        <Metric label="Valor del stock" value={value ? money(value) : '—'} sub="a costo promedio Bsale" />
      </div>
      <Table title="Reposición sugerida a tienda" rows={restock} export={{ name: 'reposicion-tienda', rows: restock }}
        note={<span>Cubre <select className="field h-7 text-xs w-auto inline-block mx-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[3, 5, 7, 10, 14].map((d) => <option key={d} value={d}>{d} días</option>)}</select> de venta de la tienda (ritmo de los últimos 30 días), sin pasar lo que hay en fábrica. Se traslada desde el Tablero → Nuevo traslado.</span>}
        cols={[['name', 'Producto'], ['format', 'Formato'], ['store', 'En tienda', (v) => num(v as number, 1)], ['storeDaily', 'Venta/día tienda', (v) => num(v as number, 1)], ['storeCoverage', 'Cubre', (v) => (v == null ? '—' : `${num(v as number)} d`)], ['factory', 'En fábrica', (v) => num(v as number, 1)], ['restock', 'Llevar', (v) => <strong>{num(v as number)}</strong>]]} />
      <div className="flex flex-wrap gap-2 items-center">
        <Seg value={flag} onChange={setFlag} options={[['todos', 'Todos'], ...(['quiebre', 'bajo', 'sobre', 'sin_movimiento', 'ok'] as StockFlag[]).map((k) => [k, STOCK_FLAG_LABEL[k]] as [StockFlag, string])]} />
      </div>
      <Table title="Cobertura por formato (ritmo de los últimos 30 días)" rows={shown} max={200} onRow={(r) => c.open({ kind: 'producto', key: r.variantId, group: 'variante' })} export={{ name: 'stock-cobertura', rows: shown }}
        cols={[['name', 'Producto'], ['format', 'Formato'], ['factory', 'Fábrica', (v) => num(v as number, 1)], ['store', 'Tienda', (v) => num(v as number, 1)], ['daily', 'Venta/día', (v) => num(v as number, 2)], ['coverage', 'Cobertura', (v) => (v == null ? '—' : `${num(v as number)} d`)], ['sold90', 'Vendido 90 d', (v) => num(v as number, 1)], ['stockValue', 'Valor', (v) => (v == null ? '—' : formatCLP(v as number))], ['flag', 'Estado', (v) => STOCK_FLAG_LABEL[v as StockFlag]]]}
        rowTone={(r) => (r.flag === 'quiebre' ? 'bad' : r.flag === 'bajo' ? 'warn' : undefined)} />
    </div>
  );
}
