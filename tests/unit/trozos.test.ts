import { describe, expect, it } from 'vitest';
import { lineQty, parseGrams, trozoCount, trozoFormat, trozoKg, trozoSource } from '../../app/src/domain/trozos';
import { applyFormatPicks, applyTrozoPicks, withDraftFormats } from '../../app/src/domain/orderDraft';
import { packingReductions, planLineEdit } from '../../app/src/domain/orderEdit';
import { pickingTotals } from '../../app/src/domain/picking';
import { withBulkFormat } from '../../app/src/domain/bulkFormats';
import { lineKey } from '../../app/src/domain/samples';
import { sendFingerprint } from '../../app/src/domain/orderSend';
import { computeLineSubtotal, priceProducts } from '../../app/src/lib/pricing';
import { usualFormats } from '../../app/src/domain/usualFormats';
import type { Order, OrderLine, Product, ProductFormat } from '../../app/src/domain/types';

const prod = (formats: ProductFormat[], id = 'guanciale'): Product => ({ id, name: 'Guanciale', category: 'qa', active: true, discontinued: false, formats });
const pieza: ProductFormat = { formatId: 'pieza', label: 'Pieza entera (1–1,5 kg)', unit: 'unidad', pricePerKgCLP: 22000, retailPricePerKgCLP: 30000, avgWeightKg: 1.5 };
const granel: ProductFormat = { formatId: 'granel-kg', label: 'Granel laminado (kg)', unit: 'kg', pricePerKgCLP: 25000 };
const sachet: ProductFormat = { formatId: 'sachet-200g', label: 'Sachet 200 g', unit: 'unidad', grams: 200, priceCLP: 4500, retailPriceCLP: 6000 };
const g = prod([pieza, granel, sachet]);

describe('trozo de peso exacto', () => {
  it('acepta cualquier gramaje entero y nada más', () => {
    expect(['231', ' 359 ', '1', '20000'].map(parseGrams)).toEqual([231, 359, 1, 20000]);
    expect(['', '0', '231,5', '231.5', '-5', '1e3', '20001', 'abc'].map(parseGrams)).toEqual(Array(8).fill(null));
  });
  it('los kilos y la cantidad de trozos van y vuelven sin perder gramos', () => {
    for (const gr of [1, 7, 231, 333, 359, 1499]) for (let n = 1; n <= 60; n++) {
      const kg = trozoKg(gr, n);
      expect(Math.round(kg * 1000)).toBe(gr * n);
      expect(trozoCount({ trozoGrams: gr }, kg)).toBe(n);
    }
    expect(lineQty({ unit: 'kg', trozoGrams: 231 }, 0.693)).toBe('3 u');
    expect(lineQty({ unit: 'kg', trozoGrams: 231 }, 0.7)).toBe('0,7 kg');
    expect(lineQty({ unit: 'kg' }, 2)).toBe('2 kg');
  });
  it('sale de la pieza y a su precio; si no hay, del granel; si no hay precio, el referencial del sachet', () => {
    expect(trozoSource(g)).toMatchObject({ format: { formatId: 'pieza' }, pricePerKg: 22000, reference: false });
    expect(trozoSource(prod([granel, sachet]))).toMatchObject({ format: { formatId: 'granel-kg' }, pricePerKg: 25000 });
    expect(trozoSource(prod([{ ...granel, pricePerKgCLP: 0 }, sachet]))).toMatchObject({ pricePerKg: 22500, reference: true });
    expect(trozoSource(withBulkFormat(prod([sachet])))).toMatchObject({ format: { derived: true }, pricePerKg: 22500, reference: true });
    expect(trozoSource(withBulkFormat(prod([{ formatId: 'u', label: 'Unidad', unit: 'unidad' }])))!.pricePerKg).toBeUndefined();
  });
  it('no corta trozos de los recortes ni del untable', () => {
    const rec: ProductFormat = { formatId: 'v-1', label: 'Recortes (kg)', unit: 'kg', pricePerKgCLP: 6500 };
    const unt: ProductFormat = { formatId: 'v-2', label: 'Untable (kg)', unit: 'kg', pricePerKgCLP: 19990 };
    expect(trozoSource(prod([rec, unt, granel]))!.format.formatId).toBe('granel-kg');
    expect(trozoSource(prod([rec, pieza]))!.format.formatId).toBe('pieza');
  });
  it('valoriza al peso exacto en las dos listas', () => {
    expect(computeLineSubtotal(trozoFormat(g, 231)!, trozoKg(231, 3))).toBe(15246);
    expect(computeLineSubtotal(trozoFormat(g, 200)!, trozoKg(200, 10))).toBe(44000);
    const retail = priceProducts([withBulkFormat(g)], 'detalle')[0];
    expect(computeLineSubtotal(trozoFormat(retail, 359)!, trozoKg(359, 1))).toBe(10770);
    expect(trozoSource(priceProducts([withBulkFormat(prod([sachet]))], 'detalle')[0])!.pricePerKg).toBe(30000);
  });
  it('en el borrador conviven con la pieza y entre ellos, se reemplazan y suman iguales', () => {
    const base = applyFormatPicks([], g, [{ format: pieza, qty: 1 }]);
    const two = applyTrozoPicks(base, g, [{ grams: 231, count: 1 }, { grams: 359, count: 2 }, { grams: 231, count: 2 }]);
    expect(two.map((l) => [l.formatLabel, l.qty])).toEqual([['Pieza entera (1–1,5 kg)', 1], ['Trozo 231 g', 0.693], ['Trozo 359 g', 0.718]]);
    expect(new Set(two.map((l) => lineKey(l as never))).size).toBe(3);
    const pz = applyFormatPicks(two, g, [{ format: pieza, qty: 0 }]);
    expect(pz).toHaveLength(2);
    expect(applyTrozoPicks(pz, g, [])).toEqual([]);
  });
  it('un pedido repetido recupera el precio del trozo, no el de la pieza', () => {
    const [l] = withDraftFormats([{ productId: 'guanciale', formatId: 'pieza', qty: 0.231, trozoGrams: 231 } as { productId: string; formatId: string; qty: number; trozoGrams?: number; format?: ProductFormat }], [g]);
    expect(l.format).toMatchObject({ unit: 'kg', label: 'Trozo 231 g', pricePerKgCLP: 22000 });
  });
  it('la huella del envío distingue el gramaje y no cambia para líneas sin trozo', () => {
    const f = (trozoGrams?: number) => sendFingerprint({ client: { id: 'c' }, lines: [{ productId: 'p', formatId: 'pieza', qty: 0.6, ...(trozoGrams ? { trozoGrams } : {}) }], requestedDate: '2026-12-29', deliveryMode: 'despacho', source: 'app' } as never);
    expect(new Set([f(), f(200), f(300)]).size).toBe(3);
  });

  const line = (grams: number, n: number, over: Partial<OrderLine> = {}): OrderLine => ({ productId: 'guanciale', productName: 'Guanciale', formatId: 'pieza', formatLabel: `Trozo ${grams} g`, unit: 'kg', trozoGrams: grams, qty: trozoKg(grams, n), reservedQty: trozoKg(grams, n), pendingProductionQty: 0, unitPriceSnapshotCLP: 22000, subtotalCLP: Math.round(trozoKg(grams, n) * 22000), ...over });
  it('editar cambia solo el trozo indicado y reserva en kilos', () => {
    const plan = planLineEdit([line(231, 3), line(359, 1)], [line(231, 4), line(359, 1), { ...line(500, 2) }], new Map([['guanciale__pieza', 10]]));
    expect(plan.lines.map((l) => [l.trozoGrams, l.qty, l.subtotalCLP])).toEqual([[231, 0.924, 20328], [359, 0.359, 7898], [500, 1, 22000]]);
    expect(plan.reserveDelta.get('guanciale__pieza')).toBeCloseTo(1.231, 6);
    expect(plan.items.map((i) => [i.trozoGrams, lineQty(i, i.before), lineQty(i, i.after)])).toEqual([[231, '3 u', '4 u'], [500, '0 u', '2 u']]);
  });
  it('avisa al vendedor si faltó un trozo, no por la variación del corte', () => {
    expect(packingReductions([line(231, 3)], [line(231, 3, { packedQty: 0.688 })])).toEqual([]);
    expect(packingReductions([line(231, 3)], [line(231, 3, { packedQty: 0.462 })])).toHaveLength(1);
  });
  it('el total para armar separa los gramajes', () => {
    const o = (lines: OrderLine[]) => ({ lines } as Order);
    expect(pickingTotals([o([line(231, 3), line(359, 1)]), o([line(231, 2)])]).map((r) => [r.formatLabel, lineQty(r, r.qty), r.orders])).toEqual([['Trozo 231 g', '5 u', 2], ['Trozo 359 g', '1 u', 1]]);
  });
  it('un trozo no deja «Pieza» como formato habitual del cliente', () => {
    expect(usualFormats([{ status: 'confirmado', createdAt: 1, lines: [line(231, 1)] } as Order], [g]).size).toBe(0);
  });
});
