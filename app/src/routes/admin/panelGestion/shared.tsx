import { useFactsIndex, type SalesFacts } from '@/data/facts';
import { useBsaleSettings } from '@/data/bsaleAdmin';
import { delta, totals, type ClientRow, type CompareMode, type Filters, type ProductGroup, type Range, type VariantDim } from '@/domain/bsaleAnalytics';
import { Metric } from '@/components/panel/PanelUI';

// Panel de gestión: pestañas, formato de cifras, colores de gráficos y contexto común.

export type Tab = 'resumen' | 'ventas' | 'productos' | 'clientes' | 'vendedores' | 'stock' | 'produccion' | 'muestras' | 'explorador' | 'pedidos';
export const TABS: Array<[Tab, string]> = [
  ['resumen', 'Resumen'], ['ventas', 'Ventas'], ['productos', 'Productos'], ['clientes', 'Clientes'], ['vendedores', 'Vendedores'],
  ['stock', 'Stock'], ['produccion', 'Producción'], ['muestras', 'Muestras'], ['explorador', 'Explorador'], ['pedidos', 'Pedidos'],
];
export const GOLD = '#a8834a';
export const WOOD = '#4d3b28';
export const WOOD_LIGHT = '#b39776';
export const GRID = '#e5e2dd';
export const AXIS = '#8b8177';
export const TOOLTIP = { borderRadius: 8, border: '1px solid #e5e2dd', fontSize: 12 };
export const money = (v: number): string => (v < 0 ? `−${money(-v)}` : v >= 1_000_000 ? `$${(v / 1_000_000).toLocaleString('es-CL', { maximumFractionDigits: 1 })} M` : `$${Math.round(v / 1000).toLocaleString('es-CL')} k`);
export const num = (v: number, d = 0) => v.toLocaleString('es-CL', { maximumFractionDigits: d, minimumFractionDigits: 0 });
export const pct = (v: number | null | undefined, d = 0) => (v == null ? '—' : `${v.toLocaleString('es-CL', { maximumFractionDigits: d })}%`);
export const deltaTxt = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${Math.round(v)}%`);
export const dShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: '2-digit' });

export type Detail = { kind: 'cliente'; id: string } | { kind: 'producto'; key: string; group: ProductGroup } | null;


export interface Ctx {
  facts: SalesFacts; dims: Map<string, VariantDim>; costs: Record<string, number>; range: Range; cmpRange: Range; today: string;
  cur: { docs: SalesFacts['docs']; lines: SalesFacts['lines'] }; cmp: { docs: SalesFacts['docs']; lines: SalesFacts['lines'] };
  tCur: ReturnType<typeof totals>; tCmp: ReturnType<typeof totals>; clients: ClientRow[];
  officeName: (id: number) => string; sellerName: (id: string) => string; clientInfo: (id: string) => { name: string; rut: string };
  compare: CompareMode; index: ReturnType<typeof useFactsIndex>['months']; settings: ReturnType<typeof useBsaleSettings>['settings'];
  open: (d: Detail) => void; f: Filters;
}

// ---------- Resumen ----------

export function Kpis({ tCur, tCmp }: Pick<Ctx, 'tCur' | 'tCmp'>) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
      <Metric label="Venta neta" value={money(tCur.net)} delta={delta(tCur.net, tCmp.net)} sub={`antes ${money(tCmp.net)}`} />
      <Metric label="Margen bruto" value={pct(tCur.marginPct, 1)} deltaUnit=" pts" delta={tCur.marginPct != null && tCmp.marginPct != null ? tCur.marginPct - tCmp.marginPct : null}
        sub={tCur.margin != null ? `${money(tCur.margin)} · costo en ${pct(tCur.costCoverage * 100)}` : 'sin costos en Bsale'} tone={tCur.costCoverage < 0.6 ? 'warn' : undefined} />
      <Metric label="Documentos" value={num(tCur.docs)} delta={delta(tCur.docs, tCmp.docs)} sub={tCur.creditNotes ? `${tCur.creditNotes} NC (${money(tCur.creditNet)})` : 'sin notas de crédito'} />
      <Metric label="Ticket promedio" value={money(tCur.ticket)} delta={delta(tCur.ticket, tCmp.ticket)} />
      <Metric label="Clientes" value={num(tCur.clients)} delta={delta(tCur.clients, tCmp.clients)} sub="con RUT (sin mesón)" />
      <Metric label="Kilos" value={`${num(tCur.kg)} kg`} delta={delta(tCur.kg, tCmp.kg)} sub={tCur.kgCoverage < 0.95 ? `kg conocidos en ${pct(tCur.kgCoverage * 100)}` : undefined} />
    </div>
  );
}

// ---------- Controles ----------

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-md border border-charcoal-200">
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)} className={'shrink-0 whitespace-nowrap px-2.5 py-1.5 text-[11px] uppercase tracking-display font-medium transition ' + (value === k ? 'bg-charcoal-900 text-cream-50' : 'bg-white text-charcoal-500 hover:bg-cream-100')}>{label}</button>
      ))}
    </div>
  );
}
