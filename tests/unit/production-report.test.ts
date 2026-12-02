import { describe, expect, it } from 'vitest';
import { kgCoverage, productCosts, receptionTiming } from '../../app/src/domain/productionReport';
import type { ProductionBatch } from '../../functions/src/production/model';

const batch = (id: string, over: Partial<ProductionBatch>): ProductionBatch => ({
  id, process: 'Cocción', status: 'terminada', at: 10, by: 'u', byName: 'U', note: '', inputs: [], inputKg: 100, outputKg: 80,
  knownCostCLP: 160000, costComplete: true,
  outputs: [{ productId: 'jamon', formatId: 'kg', productName: 'Jamón', formatLabel: 'Kilo', unit: 'kg', qty: 60, outputKg: 60 }, { productId: 'tocino', formatId: 'kg', productName: 'Tocino', formatLabel: 'Kilo', unit: 'kg', qty: 20, outputKg: 20 }],
  ...over,
});

describe('costo real por producto', () => {
  it('reparte el costo por kilos, pondera varias elaboraciones y no inventa costos incompletos', () => {
    const costs = productCosts([
      batch('a', {}), // 2.000 $/kg
      batch('b', { knownCostCLP: 240000, outputs: [{ productId: 'jamon', formatId: 'kg', productName: 'Jamón', formatLabel: 'Kilo', unit: 'kg', qty: 80, outputKg: 80 }] }), // 3.000 $/kg
      batch('c', { costComplete: false, knownCostCLP: 1 }),
      batch('d', { status: 'en_proceso' }),
      batch('e', { at: 99 }),
    ], 50);
    expect(costs.get('jamon')).toMatchObject({ outputKg: 200, costedKg: 140, batches: 3 });
    expect(costs.get('jamon')!.costPerKg).toBeCloseTo((60 * 2000 + 80 * 3000) / 140);
    expect(costs.get('tocino')).toMatchObject({ costPerKg: 2000, costedKg: 20, outputKg: 40 });
  });
});

describe('cobertura de kilos vendidos', () => {
  const costs = productCosts([batch('a', {}), batch('x', { costComplete: false, outputs: [{ productId: 'salame', formatId: 'kg', productName: 'Salame', formatLabel: 'Kilo', unit: 'kg', qty: 1, outputKg: 1 }] })]);
  it('mide el % de kilos con costo, el grupo del 80 % y separa los estados', () => {
    const c = kgCoverage([
      { productId: 'jamon', name: 'Jamón', kg: 500 }, { productId: 'jamon', name: 'Jamón', kg: -50 },
      { productId: 'salame', name: 'Salame', kg: 300 },
      { productId: 'coppa', name: 'Coppa', kg: 100 },
      { productId: null, name: 'Variante suelta', kg: 50 },
      { productId: 'tocino', name: 'Tocino', kg: 0 },
    ], costs);
    expect(c.totalKg).toBe(900);
    expect(c.coveredKg).toBe(450);
    expect(c.coveredPct).toBeCloseTo(50);
    expect(c.unmappedKg).toBe(50);
    expect(c.rows.map((r) => [r.name, r.status, r.inTop80])).toEqual([
      ['Jamón', 'con_costo', true], ['Salame', 'costo_incompleto', true], ['Coppa', 'sin_elaboraciones', false], ['Variante suelta', 'sin_cruce', false],
    ]);
    // Jamón + Salame ya suman el 83 %: son los productos que forman el 80 %.
    expect([c.top80Count, c.top80Covered]).toEqual([2, 1]);
  });
  it('sin ventas no hay porcentaje', () => {
    expect(kgCoverage([], costs).coveredPct).toBeNull();
  });
});

describe('tiempo de registro de compras', () => {
  it('mediana de recepciones con documento en el período, sin borradores abandonados', () => {
    const t = receptionTiming([
      { durationSec: 120, docKind: 'factura', receivedAt: 5 }, { durationSec: 300, docKind: 'guia', receivedAt: 6 },
      { durationSec: 240, docKind: 'factura', receivedAt: 7 }, { durationSec: 90000, docKind: 'factura', receivedAt: 8 },
      { durationSec: 30, docKind: 'ninguno', receivedAt: 9 }, { docKind: 'factura', receivedAt: 9 },
      { durationSec: 60, docKind: 'factura', receivedAt: 999 },
    ], 0, 100);
    expect(t).toMatchObject({ receptions: 5, timed: 3, excluded: 1, medianSec: 240, avgSec: 220 });
    expect(receptionTiming([], 0, 1).medianSec).toBeNull();
  });
});
