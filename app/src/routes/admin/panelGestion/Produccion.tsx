import { useMemo } from 'react';
import type { CatalogMapEntry } from '@/data/catalogMap';
import { useProductionBatches } from '@/data/productionBatches';
import { processSummary, useProcesses } from '@/data/processes';
import { usePurchases } from '@/data/purchases';
import { Card, Metric, Table } from '@/components/panel/PanelUI';
import { formatCLP } from '@/lib/pricing';
import { COVERAGE_TARGET, kgCoverage, productCosts, receptionTiming, type CoverageRow } from '@/domain/productionReport';
import { Ctx, num, pct } from './shared';

// ---------- Producción (métricas del contrato) ----------

const STATUS: Record<CoverageRow['status'], string> = {
  con_costo: 'Con costo', costo_incompleto: 'Faltan costos de insumos', sin_elaboraciones: 'Sin elaboraciones', sin_cruce: 'Sin cruce con el catálogo',
};
const dayStart = (d: string) => Date.parse(`${d}T00:00:00-03:00`);
const dayEnd = (d: string) => Date.parse(`${d}T23:59:59-03:00`);
const minutes = (s: number | null) => (s == null ? '—' : s < 60 ? `${Math.round(s)} s` : `${(s / 60).toLocaleString('es-CL', { maximumFractionDigits: 1 })} min`);

export function Produccion({ map, ...c }: Ctx & { map: CatalogMapEntry[] }) {
  const { batches, loading, error } = useProductionBatches();
  const processes = useProcesses();
  const purchases = usePurchases(1000);
  const from = dayStart(c.range.from), to = dayEnd(c.range.to);

  const data = useMemo(() => {
    // El costo por producto usa todas las elaboraciones hasta el fin del período:
    // un costo calculado antes sigue siendo el costo vigente del producto.
    const costs = productCosts(batches, to);
    const productOf = new Map(map.filter((m) => m.status === 'confirmado' && m.productId).map((m) => [m.variantId, m.productId!]));
    const sales: Array<{ productId: string | null; name: string; kg: number }> = [];
    let unknownWeightNet = 0;
    for (const l of c.cur.lines) {
      const dim = c.dims.get(l.variantId);
      if (!dim || dim.kgPerUnit == null) { unknownWeightNet += l.net; continue; }
      sales.push({ productId: productOf.get(l.variantId) ?? null, name: dim.product, kg: l.qty * dim.kgPerUnit });
    }
    const inPeriod = batches.filter((b) => b.at >= from && b.at <= to);
    return {
      costs, coverage: kgCoverage(sales, costs), unknownWeightNet,
      byProcess: processSummary(inPeriod.filter((b) => b.status === 'terminada'), processes.items),
      closed: inPeriod.filter((b) => b.status === 'terminada').length,
      timing: receptionTiming(purchases.items, from, to),
    };
  }, [batches, map, c.cur.lines, c.dims, processes.items, purchases.items, from, to]);

  const { coverage: cov, timing } = data;
  const costRows = [...data.costs.values()].sort((a, b) => b.outputKg - a.outputKg);
  const err = error || processes.error || purchases.error;
  return (
    <div className="space-y-4">
      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Metric label="Kilos vendidos con costo real" value={pct(cov.coveredPct, 1)} sub={`meta ${COVERAGE_TARGET}% · ${num(cov.coveredKg)} de ${num(cov.totalKg)} kg`} tone={cov.coveredPct == null || cov.coveredPct < COVERAGE_TARGET ? 'warn' : undefined} />
        <Metric label="Productos del 80% de los kilos" value={`${cov.top80Covered} de ${cov.top80Count}`} sub="con costo calculado" tone={cov.top80Covered < cov.top80Count ? 'warn' : undefined} />
        <Metric label="Elaboraciones terminadas" value={loading ? '…' : data.closed} sub={`${data.byProcess.filter((r) => r.catalogued).length} procesos del catálogo con datos`} />
        <Metric label="Registro de una compra" value={minutes(timing.medianSec)} sub={`mediana · ${timing.timed} recepciones con documento`} />
      </div>

      <Card title="Cómo se calcula">
        <ul className="text-xs text-charcoal-500 space-y-1 list-disc pl-4">
          <li><b>Costo real por kg:</b> costo neto de los insumos consumidos en cada elaboración terminada, repartido entre los productos obtenidos según sus kilos. No incluye mano de obra ni energía. Solo cuentan las elaboraciones con el costo de todos sus insumos.</li>
          <li><b>Kilos vendidos con costo:</b> kilos facturados en el período (Bsale, con los filtros de arriba) de productos que tienen costo real calculado. La meta del contrato es el {COVERAGE_TARGET}% del volumen.</li>
          <li><b>Registro de una compra:</b> tiempo entre abrir y confirmar una recepción con factura o guía. Se excluyen las de más de 4 horas (borradores que quedaron abiertos){timing.excluded ? ` — ${timing.excluded} en el período` : ''}.</li>
          {cov.unmappedKg > 0 && <li>{num(cov.unmappedKg)} kg vendidos son de variantes de Bsale sin cruce con el catálogo: no pueden tener costo hasta cruzarlas en Catálogo → Cruce con Bsale.</li>}
          {data.unknownWeightNet > 0 && <li>Ventas por {formatCLP(data.unknownWeightNet)} netos no tienen peso conocido y no entran en los kilos.</li>}
        </ul>
      </Card>

      <Table
        title="Kilos vendidos y costo real por producto"
        rows={cov.rows.map((r) => ({ ...r, statusLabel: STATUS[r.status], top: r.inTop80 ? 'Sí' : '' }))}
        cols={[
          ['name', 'Producto'], ['kg', 'Kg vendidos', (v) => num(v as number, 1)], ['share', '% kg', (v) => pct(v as number, 1)],
          ['cum', '% acumulado', (v) => pct(v as number, 0)], ['top', 'En el 80%'],
          ['costPerKg', 'Costo real/kg', (v) => (v == null ? '—' : formatCLP(v as number))], ['statusLabel', 'Estado'],
        ]}
        rowTone={(r) => (r.inTop80 && r.status !== 'con_costo' ? 'warn' : undefined)}
        export={{ name: 'cobertura-costo-produccion', rows: cov.rows.map((r) => ({ ...r, statusLabel: STATUS[r.status], top: r.inTop80 ? 'Sí' : '' })) }}
        note="En amarillo, productos que forman el 80% de los kilos y todavía no tienen costo real."
        max={40}
      />

      <Table
        title="Rendimiento por proceso (elaboraciones del período)"
        rows={data.byProcess.map((r) => ({ ...r, nameLabel: r.catalogued ? r.name : `${r.name} (sin catálogo)` }))}
        cols={[
          ['nameLabel', 'Proceso'], ['batches', 'Elab.'], ['inputKg', 'Entrada kg', (v) => num(v as number, 1)], ['outputKg', 'Salida kg', (v) => num(v as number, 1)],
          ['yieldPct', 'Rendimiento', (v) => pct(v as number | null, 1)], ['expectedYieldPct', 'Esperado', (v) => pct(v as number | null, 1)],
          ['deviationPts', 'Desvío', (v) => (v == null ? '—' : `${(v as number) > 0 ? '+' : ''}${num(v as number, 1)} pts`)],
          ['costPerKg', 'Costo/kg', (v) => (v == null ? '—' : formatCLP(v as number))],
        ]}
        rowTone={(r) => (r.deviationPts != null && r.deviationPts < -5 ? 'bad' : undefined)}
        export={{ name: 'rendimiento-por-proceso', rows: data.byProcess }}
        note="La diferencia de peso incluye merma, subproductos y otros destinos. En rojo, más de 5 puntos bajo lo esperado."
      />

      <Table
        title="Costo real por producto (todas las elaboraciones hasta el fin del período)"
        rows={costRows}
        cols={[
          ['name', 'Producto'], ['batches', 'Elab.'], ['outputKg', 'Kg producidos', (v) => num(v as number, 1)],
          ['costedKg', 'Kg con costo', (v) => num(v as number, 1)], ['costPerKg', 'Costo/kg', (v) => (v == null ? '—' : formatCLP(v as number))],
          ['lastAt', 'Última', (v) => new Date(v as number).toLocaleDateString('es-CL')],
        ]}
        export={{ name: 'costo-real-por-producto', rows: costRows }}
      />
    </div>
  );
}
