// Modelo puro compartido por servidor, interfaz y pruebas. Costos netos de insumos.
// Unidad de un insumo. Los metros (tripas, desde el 17-12) se guardan, igual
// que las unidades, en units / consumedUnits; solo las unidades son enteras.
export type SupplyUnit = 'kg' | 'unidad' | 'metro';
export const SUPPLY_UNITS: readonly SupplyUnit[] = ['kg', 'unidad', 'metro'];
export const SUPPLY_UNIT_LABEL: Record<SupplyUnit, string> = { kg: 'Por kg', unidad: 'Por unidad', metro: 'Por metro' };
export const SUPPLY_UNIT_SHORT: Record<SupplyUnit, string> = { kg: 'kg', unidad: 'un.', metro: 'm' };
export const isSupplyUnit = (u: unknown): u is SupplyUnit => typeof u === 'string' && (SUPPLY_UNITS as readonly string[]).includes(u);
/** Cantidad de un lote, caja o fila en la medida del insumo (kg o el campo units). */
export const qtyIn = (r: { kg?: number; units?: number }, unit: SupplyUnit) => (unit === 'kg' ? r.kg ?? 0 : r.units ?? 0) || 0;
export const fmtSupplyQty = (n: number, unit: SupplyUnit) => `${n.toLocaleString('es-CL', { maximumFractionDigits: unit === 'unidad' ? 0 : unit === 'kg' ? 3 : 2 })} ${SUPPLY_UNIT_SHORT[unit]}`;
export interface Ingredient { supplyId: string; qty: number }
export interface LotBalance { id: string; supplyId: string; supplyName: string; kg: number; units: number; consumedKg?: number; consumedUnits?: number; receivedAt: number; expiry?: string; costPerKg?: number; purchaseId?: string }
export interface Consumption { lotId: string; supplyId: string; supplyName: string; unit: SupplyUnit; qty: number; costCLP: number | null; purchaseId?: string }
export interface ProducedLine { productId: string; formatId: string; productName: string; formatLabel: string; unit: 'kg' | 'g' | 'unidad'; qty: number; outputKg: number }
export interface ProductionBatch {
  id: string; process: string; status: 'en_proceso' | 'terminada' | 'anulada';
  at: number; by: string; byName: string; note: string;
  inputs: Consumption[]; inputKg: number; knownCostCLP: number; costComplete: boolean;
  outputs?: ProducedLine[]; outputKg?: number; closedAt?: number; closedBy?: string; productionEntryId?: string;
  cancelledAt?: number; cancelledBy?: string;
  // Catálogo de procesos (desde 02-12). Las elaboraciones anteriores solo
  // tienen el nombre escrito a mano y se agrupan por ese nombre.
  processId?: string; expectedYieldPct?: number | null;
}

// Proceso de transformación parametrizado: receta de referencia (insumos por
// tanda), productos que se obtienen y rendimiento esperado.
export interface ProcessOutput { productId: string; formatId?: string }
export interface ProcessDef {
  id: string; name: string; active: boolean;
  refLabel: string;            // qué es «una tanda», ej. «50 kg de pierna»
  inputs: Ingredient[];        // cantidades por tanda
  outputs: ProcessOutput[];
  expectedYieldPct: number | null;
  note: string;
  createdAt: number; createdBy: string; updatedAt: number; updatedBy: string;
}
const round3 = (n: number) => Math.round(n * 1000) / 1000;
export function validateProcess(p: Pick<ProcessDef, 'name' | 'refLabel' | 'inputs' | 'outputs' | 'expectedYieldPct' | 'note'>, units: Map<string, SupplyUnit>): string | null {
  if (!p.name.trim() || p.name.trim().length > 80) return 'Indique el nombre del proceso (hasta 80 caracteres).';
  if (p.refLabel.length > 120 || p.note.length > 500) return 'La tanda o la nota son demasiado largas.';
  if (!p.inputs.length || p.inputs.length > 40) return 'La receta debe tener entre 1 y 40 insumos.';
  const seen = new Set<string>();
  for (const i of p.inputs) {
    const unit = units.get(i.supplyId);
    if (!unit) return 'Hay un insumo que no existe.';
    if (seen.has(i.supplyId)) return 'Hay insumos repetidos en la receta.';
    seen.add(i.supplyId);
    if (!Number.isFinite(i.qty) || i.qty <= 0 || i.qty > 1e6 || round3(i.qty) !== i.qty || (unit === 'unidad' && !Number.isInteger(i.qty))) return 'Revise las cantidades de la receta (positivas, hasta tres decimales; unidades enteras).';
  }
  if (p.outputs.length > 40 || new Set(p.outputs.map(o => `${o.productId}__${o.formatId ?? ''}`)).size !== p.outputs.length) return 'Revise los productos que se obtienen (sin repetir).';
  if (p.expectedYieldPct != null && (!Number.isFinite(p.expectedYieldPct) || p.expectedYieldPct <= 0 || p.expectedYieldPct > 200)) return 'El rendimiento esperado debe estar entre 0 y 200 %.';
  return null;
}
// Cantidades sugeridas para N tandas; las unidades se redondean hacia arriba.
export function scaleInputs(def: Pick<ProcessDef, 'inputs'>, factor: number, units: Map<string, SupplyUnit>): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Number.isFinite(factor) || factor <= 0) return out;
  for (const i of def.inputs) out[i.supplyId] = units.get(i.supplyId) === 'unidad' ? Math.ceil(i.qty * factor - 1e-9) : round3(i.qty * factor);
  return out;
}
export interface ProcessSummaryRow {
  key: string; name: string; catalogued: boolean; batches: number;
  inputKg: number; outputKg: number; yieldPct: number | null;
  expectedYieldPct: number | null; deviationPts: number | null;
  costPerKg: number | null; costedOutputKg: number;
}
// Resultado por proceso con las elaboraciones terminadas. El costo por kg usa
// solo las elaboraciones con todos sus costos; costedOutputKg dice cuántos kg
// respaldan esa cifra. El esperado es el actual del catálogo, si existe.
export function processSummary(batches: ProductionBatch[], defs: Array<Pick<ProcessDef, 'id' | 'name' | 'expectedYieldPct'>> = []): ProcessSummaryRow[] {
  const rows = new Map<string, ProcessSummaryRow & { cost: number }>();
  for (const b of batches) {
    if (b.status !== 'terminada') continue;
    const def = b.processId ? defs.find(d => d.id === b.processId) : undefined;
    const key = b.processId ? `id:${b.processId}` : `libre:${b.process.trim().toLowerCase()}`;
    const r = rows.get(key) ?? { key, name: def?.name ?? b.process.trim(), catalogued: !!b.processId, batches: 0, inputKg: 0, outputKg: 0, yieldPct: null, expectedYieldPct: def?.expectedYieldPct ?? b.expectedYieldPct ?? null, deviationPts: null, costPerKg: null, costedOutputKg: 0, cost: 0 };
    r.batches++; r.inputKg += b.inputKg; r.outputKg += b.outputKg ?? 0;
    if (b.costComplete && (b.outputKg ?? 0) > 0) { r.cost += b.knownCostCLP; r.costedOutputKg += b.outputKg!; }
    rows.set(key, r);
  }
  return [...rows.values()].map(({ cost, ...r }) => {
    const yieldPct = r.inputKg > 0 ? r.outputKg / r.inputKg * 100 : null;
    return { ...r, inputKg: round3(r.inputKg), outputKg: round3(r.outputKg), costedOutputKg: round3(r.costedOutputKg), yieldPct, deviationPts: yieldPct != null && r.expectedYieldPct != null ? yieldPct - r.expectedYieldPct : null, costPerKg: r.costedOutputKg > 0 ? cost / r.costedOutputKg : null };
  }).sort((a, b) => Number(b.catalogued) - Number(a.catalogued) || b.outputKg - a.outputKg);
}
export function remaining(lot: LotBalance, unit: SupplyUnit): number {
  return Math.max(0, Math.round(((unit === 'kg' ? lot.kg - (lot.consumedKg ?? 0) : lot.units - (lot.consumedUnits ?? 0))) * 1000) / 1000);
}
export function allocateIngredients(inputs: Ingredient[], lots: LotBalance[], units: Map<string, SupplyUnit>, today: string): Consumption[] {
  if (!inputs.length || inputs.length > 40) throw new Error('Seleccione entre 1 y 40 insumos.');
  const result: Consumption[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    const unit = units.get(input.supplyId);
    if (!unit || seen.has(input.supplyId) || !Number.isFinite(input.qty) || input.qty <= 0 || input.qty > 1e6 || Math.abs(input.qty * 1000 - Math.round(input.qty * 1000)) > 1e-6 || (unit === 'unidad' && !Number.isInteger(input.qty))) throw new Error('Revise los insumos y sus cantidades (máximo tres decimales, sin repetir).');
    seen.add(input.supplyId);
    let needed = input.qty;
    const eligible = lots.filter(l => l.supplyId === input.supplyId && (!l.expiry || l.expiry >= today)).sort((a, b) => a.receivedAt - b.receivedAt || a.id.localeCompare(b.id));
    for (const lot of eligible) {
      const qty = Math.min(needed, remaining(lot, unit));
      if (qty <= 0) continue;
      const costCLP = unit === 'kg' && Number.isFinite(lot.costPerKg) && lot.costPerKg! >= 0 ? qty * lot.costPerKg! : null;
      result.push({ lotId: lot.id, supplyId: lot.supplyId, supplyName: lot.supplyName, unit, qty, costCLP, ...(lot.purchaseId ? { purchaseId: lot.purchaseId } : {}) });
      needed = Math.round((needed - qty) * 1000) / 1000;
      if (needed === 0) break;
    }
    if (needed > 0) throw new Error(`Stock insuficiente o vencido para ${eligible[0]?.supplyName ?? input.supplyId}. Faltan ${needed} ${unit}.`);
  }
  if (result.length > 180) throw new Error('La elaboración utiliza demasiados lotes. Divídala en dos elaboraciones.');
  return result;
}
export function batchMetrics(batch: ProductionBatch) {
  const outputKg = batch.outputKg ?? 0;
  return {
    yieldPct: batch.inputKg > 0 && batch.status === 'terminada' ? outputKg / batch.inputKg * 100 : null,
    lossKg: batch.status === 'terminada' ? batch.inputKg - outputKg : null,
    costPerKg: batch.costComplete && outputKg > 0 ? batch.knownCostCLP / outputKg : null,
  };
}
