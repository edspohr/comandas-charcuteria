import { useMemo, useState } from 'react';
import { formatCLP } from '@/lib/pricing';
import { downloadCsv } from '@/lib/csv';
import { fmtRange, pivot, PIVOT_DIM_LABEL, PIVOT_MEASURE_LABEL, type PivotDim, type PivotMeasure } from '@/domain/bsaleAnalytics';
import Button from '@/components/ui/Button';
import { Ctx, num } from './shared';

// ---------- Explorador ----------

export function Explorador(c: Ctx) {
  const [rowDim, setRowDim] = useState<PivotDim>('producto');
  const [colDim, setColDim] = useState<PivotDim | ''>('mes');
  const [measure, setMeasure] = useState<PivotMeasure>('net');
  const res = useMemo(() => pivot(c.cur.lines, rowDim, colDim || null, measure, {
    dims: c.dims, costs: c.costs, office: c.officeName, seller: c.sellerName, client: (id) => c.clientInfo(id).name,
  }), [c.cur, rowDim, colDim, measure, c.dims, c.costs]);
  const fmt = (v: number) => (measure === 'net' || measure === 'margin' ? formatCLP(v) : measure === 'kg' || measure === 'units' ? num(v, 1) : num(v));
  const cols = res.cols.slice(0, 24);
  const exportRows = res.rows.map((r) => ({ label: r.label, ...Object.fromEntries(cols.map((col) => [col.key, Math.round(r.cells[col.key] * 100) / 100])), total: Math.round(r.total * 100) / 100 }));
  const dimOptions = Object.entries(PIVOT_DIM_LABEL) as Array<[PivotDim, string]>;

  return (
    <div className="space-y-3">
      <div className="card p-3 flex flex-wrap items-end gap-3 text-xs">
        <label className="text-charcoal-500">Filas<select className="field mt-1 h-9 text-xs" value={rowDim} onChange={(e) => setRowDim(e.target.value as PivotDim)}>{dimOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-charcoal-500">Columnas<select className="field mt-1 h-9 text-xs" value={colDim} onChange={(e) => setColDim(e.target.value as PivotDim | '')}><option value="">(ninguna)</option>{dimOptions.filter(([k]) => k !== rowDim).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-charcoal-500">Medida<select className="field mt-1 h-9 text-xs" value={measure} onChange={(e) => setMeasure(e.target.value as PivotMeasure)}>{(Object.entries(PIVOT_MEASURE_LABEL) as Array<[PivotMeasure, string]>).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <Button size="sm" variant="secondary" disabled={!res.rows.length} onClick={() => downloadCsv(`explorador-${rowDim}${colDim ? `-${colDim}` : ''}-${measure}`, exportRows, [{ key: 'label', label: PIVOT_DIM_LABEL[rowDim] }, ...cols.map((col) => ({ key: col.key, label: col.label })), { key: 'total', label: 'Total' }], `${fmtRange(c.range)} · ${PIVOT_MEASURE_LABEL[measure]}`)}>Exportar CSV</Button>
        <span className="text-charcoal-300">{res.rows.length} filas · usa los filtros de arriba (período, sucursal, vendedor)</span>
      </div>
      <div className="card p-0 overflow-auto max-h-[70vh]">
        <table className="text-xs w-full">
          <thead className="sticky top-0 bg-cream-50 z-10">
            <tr className="text-[10px] uppercase tracking-display text-charcoal-300 border-b border-charcoal-100">
              <th className="text-left py-2 px-3 sticky left-0 bg-cream-50">{PIVOT_DIM_LABEL[rowDim]}</th>
              {cols.map((col) => <th key={col.key} className="text-right py-2 px-2 whitespace-nowrap">{col.label}</th>)}
              {colDim && <th className="text-right py-2 px-3">Total</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal-100/70">
            {res.rows.slice(0, 300).map((r) => (
              <tr key={r.key} className="hover:bg-cream-100/60">
                <td className="py-1.5 px-3 text-charcoal-900 font-medium sticky left-0 bg-white max-w-[18rem] truncate">{r.label}</td>
                {cols.map((col) => <td key={col.key} className="py-1.5 px-2 text-right tabular-nums text-charcoal-700 whitespace-nowrap">{r.cells[col.key] ? fmt(r.cells[col.key]) : ''}</td>)}
                {colDim && <td className="py-1.5 px-3 text-right tabular-nums font-semibold">{fmt(r.total)}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 bg-cream-100">
            <tr className="font-semibold">
              <td className="py-2 px-3 sticky left-0 bg-cream-100">Total</td>
              {cols.map((col) => <td key={col.key} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{fmt(res.colTotals[col.key])}</td>)}
              {colDim && <td className="py-2 px-3 text-right tabular-nums">{fmt(res.total)}</td>}
            </tr>
          </tfoot>
        </table>
        {res.rows.length > 300 && <p className="text-[11px] text-charcoal-300 p-2">Mostrando 300 de {res.rows.length} filas; el CSV trae todas.</p>}
      </div>
    </div>
  );
}
