import { describe, expect, it } from 'vitest';
import { allocateIngredients, fmtSupplyQty, qtyIn, remaining, validateProcess } from '../../functions/src/production/model';
import { orderAfterCancel } from '../../functions/src/purchases/cancel';
import { applyReception, lotsFrom, summarize, type Supply } from '../../app/src/domain/purchases';

const tripa: Supply = { id: 'tripa', name: 'Tripa fibrosa 60', kind: 'otro', unit: 'metro', codes: [], aliases: [], createdAt: 0, createdBy: 'u', updatedAt: 0 };
const lot = (id: string, units: number, receivedAt: number) => ({ id, supplyId: 'tripa', supplyName: 'Tripa', kg: 0, units, receivedAt });

describe('insumos por metro', () => {
  it('acepta metros con decimales y consume por FIFO desde units', () => {
    const units = new Map([['tripa', 'metro' as const]]);
    const r = allocateIngredients([{ supplyId: 'tripa', qty: 12.5 }], [lot('a', 10, 1), lot('b', 50, 2)], units, '2026-12-17');
    expect(r.map(c => [c.lotId, c.qty, c.unit])).toEqual([['a', 10, 'metro'], ['b', 2.5, 'metro']]);
    expect(remaining({ ...lot('b', 50, 2), consumedUnits: 2.5 }, 'metro')).toBe(47.5);
    expect(validateProcess({ name: 'Salame', refLabel: '', inputs: [{ supplyId: 'tripa', qty: 3.25 }], outputs: [], expectedYieldPct: null, note: '' }, units)).toBeNull();
  });
  it('suma metros de las cajas en el cuadre, los lotes y la compra', () => {
    const boxes = [{ key: '1', supplyId: 'tripa', units: 25.5, source: 'manual' as const }, { key: '2', supplyId: 'tripa', units: 25.25, source: 'manual' as const }];
    const summary = summarize(boxes, [], [tripa]);
    expect(qtyIn(summary[0], 'metro')).toBe(50.75);
    expect(lotsFrom(boxes, summary)[0].units).toBe(50.75);
    expect(applyReception({ items: [{ supplyId: 'tripa', supplyName: 'Tripa', unit: 'metro', qty: 50 }], received: {} }, summary)).toEqual({ received: { tripa: 50.75 }, status: 'recibida' });
    expect(fmtSupplyQty(50.75, 'metro')).toBe('50,75 m');
  });
});

describe('anular recepción', () => {
  const order = { items: [{ supplyId: 'tripa', qty: 100 }], received: { tripa: 100 }, receptions: ['r1', 'r2'], status: 'recibida' };
  const row = { supplyId: 'tripa', unit: 'metro' as const, kg: 0, units: 40 };
  it('descuenta lo recibido y deja la compra parcial', () => {
    expect(orderAfterCancel(order, 'r2', [row], false)).toEqual({ received: { tripa: 60 }, receptions: ['r1'], status: 'parcial' });
  });
  it('sin recepciones vuelve a por recibir; cerrada o anulada no cambia de estado', () => {
    expect(orderAfterCancel({ ...order, received: { tripa: 40 }, receptions: ['r1'] }, 'r1', [row], false)).toEqual({ received: {}, receptions: [], status: 'por_recibir' });
    expect(orderAfterCancel({ ...order, status: 'cerrada' }, 'r2', [row], false).status).toBe('cerrada');
  });
  it('una factura contra guía no había sumado: solo se quita la recepción', () => {
    expect(orderAfterCancel(order, 'r2', [row], true)).toEqual({ received: { tripa: 100 }, receptions: ['r1'], status: 'recibida' });
  });
});
