import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addReserved, heldFor, heldStock, kgPerUnitFor, releaseReservedQty, stockPerUnit, unitsIn } from '../../app/src/domain/pieceStock';
import { planLineEdit } from '../../app/src/domain/orderEdit';
import type { OrderLine } from '../../app/src/domain/types';

const root = resolve(__dirname, '../..');
const pieza = { unit: 'unidad', pricePerKgCLP: 19660, avgWeightKg: 2.25 };
const kgVariant = { allowDecimal: true, label: 'Salame Angus Kg · pieza entera' };
const line = (over: Partial<OrderLine>): OrderLine => ({ productId: 'a', productName: 'Angus', formatId: 'pieza', formatLabel: 'Pieza', unit: 'unidad', qty: 10, reservedQty: 0, pendingProductionQty: 0, ...over });
const ID = 'a__pieza';

describe('pieceStock: piezas con stock en kilos', () => {
  it('la copia de functions es idéntica al original de la app', () => {
    // Si falla: cp app/src/domain/pieceStock.ts functions/src/shared/
    expect(readFileSync(resolve(root, 'functions/src/shared/pieceStock.ts'), 'utf8')).toBe(readFileSync(resolve(root, 'app/src/domain/pieceStock.ts'), 'utf8'));
  });
  it('solo convierte una pieza con peso promedio cuya variante va por kilo', () => {
    expect(kgPerUnitFor(pieza, [kgVariant])).toBe(2.25);
    // Costillar Ahumado: la variante va por unidad.
    expect(kgPerUnitFor(pieza, [{ allowDecimal: false, label: 'Pernil · ahumado pieza' }])).toBeUndefined();
    expect(kgPerUnitFor(pieza, [kgVariant, { allowDecimal: false, label: 'unidad' }])).toBeUndefined();
    expect(kgPerUnitFor(pieza, [])).toBeUndefined();
    expect(kgPerUnitFor({ unit: 'unidad' }, [kgVariant])).toBeUndefined();
    expect(kgPerUnitFor({ unit: 'kg', pricePerKgCLP: 1, avgWeightKg: 1 }, [kgVariant])).toBeUndefined();
  });
  it('89,54 kg alcanzan para 39 piezas de 2,25 kg, no para 89', () => {
    expect(unitsIn(89.54, 2.25)).toBe(39);
    expect(unitsIn(4.5, 2.25)).toBe(2);
    expect(unitsIn(0.3, 0.1)).toBe(3);
    expect(unitsIn(-1, 2.25)).toBe(0);
    expect(stockPerUnit('kg', 2.25)).toBe(1);
  });
  it('libera lo que tomó, también en líneas anteriores y mixtas', () => {
    const l = addReserved(line({}), 4, 2.25);
    expect(l).toMatchObject({ reservedQty: 4, reservedKg: 9 });
    expect(releaseReservedQty(l, 1)).toMatchObject({ stock: 2.25, line: { reservedQty: 3, reservedKg: 6.75 } });
    expect(releaseReservedQty(l, 4).stock).toBe(9);
    // Anterior al cambio: tomó 3 «unidades» y libera 3.
    const old = line({ reservedQty: 3 });
    expect(heldStock(old)).toBe(3);
    expect(addReserved(old, 2, 2.25)).toMatchObject({ reservedQty: 5, reservedKg: 7.5 });
    expect(heldFor(old, 2)).toBe(2);
  });
});

describe('planLineEdit con piezas en kilos', () => {
  const kg = new Map([[ID, 2.25]]);
  it('subir de 3 a 67 reserva lo que alcanza y manda el resto a producción', () => {
    const p = planLineEdit([line({ qty: 3, reservedQty: 3, reservedKg: 6.75 })], [{ ...line({}), qty: 67 }], new Map([[ID, 82.79]]), kg);
    expect(p.lines[0]).toMatchObject({ qty: 67, reservedQty: 39, reservedKg: 87.75, pendingProductionQty: 28 });
    expect(p.reserveDelta.get(ID)).toBe(81);
  });
  it('bajar y quitar devuelven los kilos exactos', () => {
    const cur = [line({ qty: 4, reservedQty: 4, reservedKg: 9 })];
    const down = planLineEdit(cur, [{ ...line({}), qty: 1 }], new Map([[ID, 0]]), kg);
    expect(down.lines[0]).toMatchObject({ reservedQty: 1, reservedKg: 2.25 });
    expect(down.reserveDelta.get(ID)).toBe(-6.75);
    expect(planLineEdit(cur, [], new Map([[ID, 0]]), kg).reserveDelta.get(ID)).toBe(-9);
  });
  it('lo que libera una pieza sirve para un trozo del mismo producto', () => {
    const p = planLineEdit([line({ qty: 1, reservedQty: 1, reservedKg: 2.25 })], [{ ...line({}), unit: 'kg', trozoGrams: 500, qty: 1.5 }], new Map([[ID, 0]]), kg);
    expect(p.lines[0]).toMatchObject({ reservedQty: 1.5, pendingProductionQty: 0 });
    expect(p.lines[0].reservedKg).toBeUndefined();
    expect(p.reserveDelta.get(ID)).toBe(-0.75);
  });
});
