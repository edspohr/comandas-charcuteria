import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFactsIndex, useSalesFacts } from '@/data/facts';
import { useBsaleSettings, useDiagnostic } from '@/data/bsaleAdmin';
import { useBsaleVariants, useCatalogMap } from '@/data/catalogMap';
import { useProducts } from '@/data/products';
import { useSyncState } from '@/data/stock';
import { isRealBsale } from '@/integrations/bsale/client';
import { todayInSantiago } from '@/lib/format';
import { addDays, clientRows, compareRange, fmtRange, monthsOf, periodRange, pickDocs, pickLines, totals, variantDims, PERIOD_LABEL, type CompareMode, type Filters, type PeriodKey, type Range } from '@/domain/bsaleAnalytics';
import { setExportPeriod } from '@/components/panel/PanelUI';
import PanelPedidos from './Panel';
import { Clientes } from './panelGestion/Clientes';
import { DetailDrawer } from './panelGestion/DetailDrawer';
import { Explorador } from './panelGestion/Explorador';
import { Muestras } from './panelGestion/Muestras';
import { Produccion } from './panelGestion/Produccion';
import { Productos } from './panelGestion/Productos';
import { Resumen } from './panelGestion/Resumen';
import { Stock } from './panelGestion/Stock';
import { Vendedores } from './panelGestion/Vendedores';
import { Ventas } from './panelGestion/Ventas';
import { Ctx, Detail, Seg, TABS, Tab } from './panelGestion/shared';

// Panel de gestión sobre las ventas reales de Bsale (facturas, boletas y
// notas de crédito de fábrica y tienda). Filtros globales arriba; cada
// pestaña va de la visión general al detalle, y cualquier fila de cliente o
// producto abre su ficha a la derecha. Sin Bsale real, el panel de pedidos.

export default function PanelGestion() {
  if (!isRealBsale) return <PanelPedidos />;
  return <Gestion />;
}

function Gestion() {
  const today = todayInSantiago();
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'resumen');
  const [period, setPeriod] = useState<PeriodKey>('mes');
  const [compare, setCompare] = useState<CompareMode>('anio');
  const [officeId, setOfficeId] = useState<number | undefined>();
  const [sellerId, setSellerId] = useState<string | undefined>();
  const [detail, setDetail] = useState<Detail>(null);

  const { months: index, costs, loading: indexLoading } = useFactsIndex();
  const { settings } = useBsaleSettings();
  const diagnostic = useDiagnostic();
  const variants = useBsaleVariants();
  const map = useCatalogMap();
  const { products } = useProducts();
  const sync = useSyncState();

  const range = useMemo(() => periodRange(period, today), [period, today]);
  const cmpRange = useMemo(() => compareRange(range, compare, period), [range, compare, period]);
  // History for recency/frequency (13 months) is always loaded: ~13 reads,
  // cached for the session.
  const history: Range = useMemo(() => ({ from: addDays(today, -395), to: today }), [today]);
  const wanted = useMemo(() => monthsOf(range, cmpRange, history), [range, cmpRange, history]);
  const { facts, loading } = useSalesFacts(wanted, index);

  const dims = useMemo(() => variantDims(variants, map, products), [variants, map, products]);
  const officeName = useMemo(() => {
    const names = new Map((diagnostic?.offices ?? []).map((o) => [o.id, o.name]));
    return (id: number) => (id === settings.factoryOfficeId ? 'Fábrica' : id === settings.storeOfficeId ? 'Tienda' : names.get(id) ?? `Sucursal ${id}`);
  }, [diagnostic, settings.factoryOfficeId, settings.storeOfficeId]);
  const sellerName = (id: string) => (id === '0' ? 'Sin vendedor' : facts.sellers.get(id) ?? `Usuario ${id}`);
  const clientInfo = (id: string) => (id === '0' ? { name: 'Venta sin cliente (mesón)', rut: '' } : facts.clients.get(id) ?? { name: `Cliente ${id}`, rut: '' });

  const f: Filters = { officeId, sellerId };
  const cur = useMemo(() => ({ docs: pickDocs(facts.docs, range, f), lines: pickLines(facts.lines, range, f) }), [facts, range, officeId, sellerId]);
  const cmp = useMemo(() => ({ docs: pickDocs(facts.docs, cmpRange, f), lines: pickLines(facts.lines, cmpRange, f) }), [facts, cmpRange, officeId, sellerId]);
  const tCur = useMemo(() => totals(cur.docs, cur.lines, dims, costs), [cur, dims, costs]);
  const tCmp = useMemo(() => totals(cmp.docs, cmp.lines, dims, costs), [cmp, dims, costs]);
  const clients = useMemo(() => clientRows(facts.docs, range, cmpRange, today, f, sellerName, clientInfo), [facts, range, cmpRange, today, officeId, sellerId]);

  const periodTxt = `${PERIOD_LABEL[period]} (${fmtRange(range)}) vs ${compare === 'anio' ? 'año anterior' : 'período anterior'} (${fmtRange(cmpRange)})${officeId != null ? ` · ${officeName(officeId)}` : ''}${sellerId ? ` · ${sellerName(sellerId)}` : ''}`;
  setExportPeriod(periodTxt);

  const loadedAll = wanted.filter((m) => index[m]);
  const missing = wanted.filter((m) => m <= today.slice(0, 7) && !index[m]?.complete);
  const noData = !indexLoading && Object.keys(index).length === 0;
  const sellerOptions = [...facts.sellers.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  const offices = [settings.factoryOfficeId, settings.storeOfficeId].filter((x): x is number => !!x);

  const ctx: Ctx = { facts, dims, costs, range, cmpRange, today, cur, cmp, tCur, tCmp, clients, officeName, sellerName, clientInfo, compare, index, settings, open: setDetail, f };

  return (
    <div>
      <header className="mb-3 flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold text-charcoal-900 tracking-display uppercase">Panel de gestión</h1>
          <p className="text-xs text-charcoal-300 mt-1">
            Ventas de Bsale (facturas + boletas − notas de crédito, neto) · {fmtRange(range)}
            {sync?.at ? ` · al día ${new Date(sync.at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
          </p>
        </div>
      </header>

      {tab !== 'pedidos' && (
        <div className="card p-3 mb-3 flex flex-wrap items-center gap-2 lg:sticky lg:top-0 lg:z-10 [&>select]:flex-1 sm:[&>select]:flex-none">
          <Seg value={period} onChange={setPeriod} options={(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((k) => [k, PERIOD_LABEL[k]])} />
          <select className="field h-9 text-xs w-auto" value={compare} onChange={(e) => setCompare(e.target.value as CompareMode)} aria-label="Comparar con">
            <option value="anio">vs. año anterior</option>
            <option value="anterior">vs. período anterior</option>
          </select>
          <select className="field h-9 text-xs w-auto" value={officeId ?? ''} onChange={(e) => setOfficeId(e.target.value ? Number(e.target.value) : undefined)} aria-label="Sucursal">
            <option value="">Fábrica + tienda</option>
            {offices.map((o) => <option key={o} value={o}>{officeName(o)}</option>)}
          </select>
          <select className="field h-9 text-xs w-auto max-w-[12rem]" value={sellerId ?? ''} onChange={(e) => setSellerId(e.target.value || undefined)} aria-label="Vendedor">
            <option value="">Todos los vendedores</option>
            {sellerOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {loading && <span className="text-[11px] text-charcoal-300">Cargando {loadedAll.length} meses…</span>}
        </div>
      )}

      {noData && tab !== 'pedidos' && (
        <div className="rounded-md border border-brass-300 bg-brass-50 text-brass-700 text-sm p-3 mb-3">
          Aún no hay historia de ventas cargada. Un administrador la carga en <Link className="underline" to="/admin/bsale">Bsale → Conexión → Historia de ventas</Link> (2 años, unos minutos).
        </div>
      )}
      {!noData && missing.length > 0 && tab !== 'pedidos' && (
        <p className="text-[11px] text-brass-700 mb-3">Faltan meses por cargar ({missing.slice(0, 4).join(', ')}{missing.length > 4 ? '…' : ''}): las comparaciones pueden quedar incompletas. <Link className="underline" to="/admin/bsale">Cargar en Bsale → Conexión</Link>.</p>
      )}

      <nav className="mb-4 flex gap-1 border-b border-charcoal-100 overflow-x-auto">
        {TABS.map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} className={'px-3.5 py-2.5 text-xs uppercase tracking-display font-medium border-b-2 transition -mb-px whitespace-nowrap ' + (t === tab ? 'border-brass-500 text-charcoal-900' : 'border-transparent text-charcoal-300 hover:text-charcoal-500')}>{label}</button>
        ))}
      </nav>

      {tab === 'resumen' && <Resumen {...ctx} />}
      {tab === 'ventas' && <Ventas {...ctx} />}
      {tab === 'productos' && <Productos {...ctx} />}
      {tab === 'clientes' && <Clientes {...ctx} />}
      {tab === 'vendedores' && <Vendedores {...ctx} />}
      {tab === 'stock' && <Stock {...ctx} />}
      {tab === 'produccion' && <Produccion {...ctx} map={map} />}
      {tab === 'muestras' && <Muestras {...ctx} map={map} />}
      {tab === 'explorador' && <Explorador {...ctx} />}
      {tab === 'pedidos' && <PanelPedidos embedded />}

      {detail && <DetailDrawer detail={detail} onClose={() => setDetail(null)} {...ctx} />}
    </div>
  );
}
