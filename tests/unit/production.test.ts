import { describe, expect, it } from 'vitest';
import { allocateIngredients, batchMetrics, processSummary, remaining, scaleInputs, validateProcess, type ProductionBatch } from '../../functions/src/production/model';
const lot = (id: string, kg: number, receivedAt: number, costPerKg?: number) => ({ id, supplyId: 'carne', supplyName: 'Carne', kg, units: 0, receivedAt, costPerKg });
const units = new Map([['carne', 'kg' as const]]);
describe('consumo de insumos', () => {
  it('usa saldo FIFO, conserva la compra de origen y suma costos de distintos lotes', () => {
    const result = allocateIngredients([{ supplyId: 'carne', qty: 8 }], [{ ...lot('old', 10, 1, 1000), consumedKg: 5, purchaseId: 'factura-1' }, lot('new', 20, 2, 2000)], units, '2026-11-16');
    expect(result).toMatchObject([{ lotId: 'old', qty: 5, costCLP: 5000, purchaseId: 'factura-1' }, { lotId: 'new', qty: 3, costCLP: 6000 }]);
    expect(remaining({ ...lot('old', 10, 1), consumedKg: 5 }, 'kg')).toBe(5);
  });
  it('no usa insumos vencidos ni inventa saldos', () => {
    expect(() => allocateIngredients([{ supplyId: 'carne', qty: 6 }], [{ ...lot('old', 10, 1), expiry: '2026-11-15' }, lot('new', 5, 2)], units, '2026-11-16')).toThrow('Stock insuficiente');
  });
  it('rechaza insumos repetidos, cantidades negativas, NaN y unidades fraccionarias', () => {
    for (const qty of [-1, NaN, Infinity, 0, 0.0001]) expect(() => allocateIngredients([{ supplyId: 'carne', qty }], [lot('a', 20, 1)], units, '2026-11-16')).toThrow();
    expect(() => allocateIngredients([{ supplyId: 'carne', qty: 2 }, { supplyId: 'carne', qty: 2 }], [lot('a', 20, 1)], units, '2026-11-16')).toThrow();
    expect(() => allocateIngredients([{ supplyId: 'carne', qty: 1.5 }], [lot('a', 20, 1)], new Map([['carne', 'unidad']]), '2026-11-16')).toThrow();
  });
  it('distingue costos faltantes de costo cero', () => {
    expect(allocateIngredients([{ supplyId: 'carne', qty: 1 }], [lot('a', 20, 1)], units, '2026-11-16')[0].costCLP).toBeNull();
    expect(allocateIngredients([{ supplyId: 'carne', qty: 1 }], [lot('a', 20, 1, 0)], units, '2026-11-16')[0].costCLP).toBe(0);
  });
  it('calcula rendimiento y costo sólo con información completa', () => {
    const batch = { status: 'terminada', inputKg: 10, outputKg: 8, knownCostCLP: 16000, costComplete: true } as ProductionBatch;
    expect(batchMetrics(batch)).toEqual({ yieldPct: 80, lossKg: 2, costPerKg: 2000 });
    expect(batchMetrics({ ...batch, costComplete: false }).costPerKg).toBeNull();
    expect(batchMetrics({ ...batch, status: 'en_proceso' }).yieldPct).toBeNull();
  });
});

describe('catálogo de procesos', () => {
  const u = new Map<string, 'kg' | 'unidad'>([['carne', 'kg'], ['tripa', 'unidad'], ['sal', 'kg']]);
  const base = { name: 'Jamón cocido', refLabel: '50 kg de pierna', note: '', inputs: [{ supplyId: 'carne', qty: 50 }, { supplyId: 'sal', qty: 0.9 }], outputs: [{ productId: 'jamon' }], expectedYieldPct: 82 };
  it('valida nombre, receta, unidades y rendimiento esperado', () => {
    expect(validateProcess(base, u)).toBeNull();
    expect(validateProcess({ ...base, name: '  ' }, u)).toMatch('nombre');
    expect(validateProcess({ ...base, inputs: [] }, u)).toMatch('entre 1 y 40');
    expect(validateProcess({ ...base, inputs: [{ supplyId: 'otro', qty: 1 }] }, u)).toMatch('no existe');
    expect(validateProcess({ ...base, inputs: [{ supplyId: 'carne', qty: 1 }, { supplyId: 'carne', qty: 2 }] }, u)).toMatch('repetidos');
    expect(validateProcess({ ...base, inputs: [{ supplyId: 'tripa', qty: 1.5 }] }, u)).toMatch('cantidades');
    expect(validateProcess({ ...base, inputs: [{ supplyId: 'carne', qty: 0.0001 }] }, u)).toMatch('cantidades');
    expect(validateProcess({ ...base, expectedYieldPct: 0 }, u)).toMatch('rendimiento');
    expect(validateProcess({ ...base, expectedYieldPct: null }, u)).toBeNull();
    expect(validateProcess({ ...base, outputs: [{ productId: 'jamon' }, { productId: 'jamon' }] }, u)).toMatch('sin repetir');
  });
  it('escala la receta por tandas y redondea las unidades hacia arriba', () => {
    expect(scaleInputs({ inputs: [{ supplyId: 'carne', qty: 50 }, { supplyId: 'sal', qty: 0.9 }, { supplyId: 'tripa', qty: 3 }] }, 1.5, u)).toEqual({ carne: 75, sal: 1.35, tripa: 5 });
    expect(scaleInputs({ inputs: [{ supplyId: 'carne', qty: 50 }] }, 0, u)).toEqual({});
    expect(scaleInputs({ inputs: [{ supplyId: 'carne', qty: 50 }] }, NaN, u)).toEqual({});
  });
  it('resume por proceso: rendimiento, desvío contra lo esperado y costo solo con datos completos', () => {
    const b = (id: string, over: Partial<ProductionBatch>) => ({ id, process: 'Jamón cocido', status: 'terminada', at: 1, by: 'u', byName: 'U', note: '', inputs: [], inputKg: 10, outputKg: 8, knownCostCLP: 20000, costComplete: true, ...over }) as ProductionBatch;
    const rows = processSummary([
      b('a', { processId: 'p1', expectedYieldPct: 80 }),
      b('b', { processId: 'p1', inputKg: 10, outputKg: 7, costComplete: false, knownCostCLP: 1 }),
      b('c', { process: 'cocción vieja ', processId: undefined }),
      b('d', { process: 'Cocción vieja', processId: undefined }),
      b('e', { processId: 'p1', status: 'en_proceso' }),
    ], [{ id: 'p1', name: 'Jamón cocido (catálogo)', expectedYieldPct: 82 }]);
    expect(rows[0]).toMatchObject({ name: 'Jamón cocido (catálogo)', catalogued: true, batches: 2, inputKg: 20, outputKg: 15, expectedYieldPct: 82, costPerKg: 2500, costedOutputKg: 8 });
    expect(rows[0].yieldPct).toBeCloseTo(75); expect(rows[0].deviationPts).toBeCloseTo(-7);
    expect(rows[1]).toMatchObject({ catalogued: false, batches: 2, expectedYieldPct: null, deviationPts: null });
  });
});
