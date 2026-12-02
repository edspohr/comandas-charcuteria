import type { ProductionBatch } from '../../../functions/src/production/model';

// Informe productivo (A2, cierre 02-12): las métricas del contrato.
// - Costo real de producción por producto: costo neto de los insumos de cada
//   elaboración terminada, repartido entre sus productos por kilos obtenidos.
// - Cobertura: qué parte de los kilos vendidos tiene ese costo calculado
//   (meta del contrato: el 80 % del volumen).
// - Tiempo de registro de una compra: duración de la recepción con documento.
// No incluye mano de obra ni energía.

export const COVERAGE_TARGET = 80;

export interface ProductCost { productId: string; name: string; outputKg: number; costedKg: number; costPerKg: number | null; batches: number; lastAt: number }

export function productCosts(batches: ProductionBatch[], until = Infinity): Map<string, ProductCost> {
  const out = new Map<string, ProductCost & { cost: number; ids: Set<string> }>();
  for (const b of batches) {
    if (b.status !== 'terminada' || b.at > until || !(b.outputKg! > 0)) continue;
    const cpk = b.costComplete ? b.knownCostCLP / b.outputKg! : null;
    for (const o of b.outputs ?? []) {
      const r = out.get(o.productId) ?? { productId: o.productId, name: o.productName, outputKg: 0, costedKg: 0, costPerKg: null, batches: 0, lastAt: 0, cost: 0, ids: new Set<string>() };
      r.outputKg += o.outputKg;
      if (cpk != null) { r.cost += cpk * o.outputKg; r.costedKg += o.outputKg; }
      r.ids.add(b.id); r.lastAt = Math.max(r.lastAt, b.at);
      out.set(o.productId, r);
    }
  }
  return new Map([...out].map(([k, { cost, ids, ...r }]) => [k, { ...r, batches: ids.size, costPerKg: r.costedKg > 0 ? cost / r.costedKg : null }]));
}

export type CoverageStatus = 'con_costo' | 'costo_incompleto' | 'sin_elaboraciones' | 'sin_cruce';
export interface CoverageRow { key: string; productId: string | null; name: string; kg: number; share: number; cum: number; inTop80: boolean; costPerKg: number | null; status: CoverageStatus }
export interface Coverage { totalKg: number; coveredKg: number; coveredPct: number | null; unmappedKg: number; top80Count: number; top80Covered: number; rows: CoverageRow[] }

// sales: kilos vendidos por producto de la app (productId null = variante de
// Bsale sin cruce confirmado). Las notas de crédito restan.
export function kgCoverage(sales: Array<{ productId: string | null; name: string; kg: number }>, costs: Map<string, ProductCost>): Coverage {
  const acc = new Map<string, { productId: string | null; name: string; kg: number }>();
  for (const s of sales) {
    const key = s.productId ?? `sin-cruce:${s.name}`;
    const r = acc.get(key) ?? { productId: s.productId, name: s.name, kg: 0 };
    r.kg += s.kg; acc.set(key, r);
  }
  const list = [...acc].filter(([, r]) => r.kg > 0.0005).sort((a, b) => b[1].kg - a[1].kg);
  const totalKg = list.reduce((n, [, r]) => n + r.kg, 0);
  let cum = 0, coveredKg = 0, unmappedKg = 0, top80Count = 0, top80Covered = 0;
  const rows: CoverageRow[] = list.map(([key, r]) => {
    const before = cum; cum += r.kg;
    const c = r.productId ? costs.get(r.productId) : undefined;
    const status: CoverageStatus = !r.productId ? 'sin_cruce' : !c ? 'sin_elaboraciones' : c.costPerKg == null ? 'costo_incompleto' : 'con_costo';
    const inTop80 = totalKg > 0 && before / totalKg * 100 < COVERAGE_TARGET;
    if (status === 'con_costo') coveredKg += r.kg;
    if (!r.productId) unmappedKg += r.kg;
    if (inTop80) { top80Count++; if (status === 'con_costo') top80Covered++; }
    return { key, productId: r.productId, name: c?.name ?? r.name, kg: r.kg, share: totalKg ? r.kg / totalKg * 100 : 0, cum: totalKg ? cum / totalKg * 100 : 0, inTop80, costPerKg: c?.costPerKg ?? null, status };
  });
  return { totalKg, coveredKg, coveredPct: totalKg > 0 ? coveredKg / totalKg * 100 : null, unmappedKg, top80Count, top80Covered, rows };
}

// Recepciones con documento (factura o guía); las sin documento no son el
// trámite que el contrato quiere acortar. Más de 4 h se considera un borrador
// que quedó abierto y no cuenta para el tiempo típico.
export const MAX_REASONABLE_SEC = 4 * 3600;
export function receptionTiming(purchases: Array<{ durationSec?: number; docKind: string; receivedAt: number }>, from = 0, to = Infinity) {
  const inRange = purchases.filter(p => p.receivedAt >= from && p.receivedAt <= to && p.docKind !== 'ninguno');
  const timed = inRange.map(p => p.durationSec).filter((s): s is number => typeof s === 'number' && s > 0);
  const valid = timed.filter(s => s <= MAX_REASONABLE_SEC).sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  return {
    receptions: inRange.length, timed: valid.length, excluded: timed.length - valid.length,
    medianSec: valid.length ? (valid.length % 2 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2) : null,
    avgSec: valid.length ? valid.reduce((n, s) => n + s, 0) / valid.length : null,
  };
}
