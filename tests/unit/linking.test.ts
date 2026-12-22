import { describe, expect, it } from 'vitest';
import { documentsSince, rankDocuments, suggestDocuments } from '../../app/src/domain/linking';
import type { Order } from '../../app/src/domain/types';
import type { BsaleDocument } from '../../app/src/integrations/bsale/BsaleClient';

const created = Date.parse('2026-12-15T18:00:00Z'); // 15:00 en Santiago
const order = (id: string, over: Partial<Order> = {}) => ({
  id, createdAt: created, requestedDate: '2026-12-16', status: 'armado', stockSource: 'fabrica', totalCLP: 100000,
  clientSnapshot: { name: 'X', rut: '78.205.279-9' }, lines: [{ productId: 'p', formatId: 'kg', qty: 1, subtotalCLP: 100000 }], ...over,
} as unknown as Order);
const fa = (n: number, total: number, over: Partial<BsaleDocument> = {}): BsaleDocument => ({
  id: String(n), type: 'factura', number: `FA-${String(n).padStart(6, '0')}`, officeId: 1, emissionDate: '2026-12-15',
  emittedAt: Date.parse('2026-12-15T00:00:00Z'), clientRut: '78205279-9', clientName: 'X', totalCLP: total, details: [], ...over,
});
const offices = { factoryOfficeId: 1, storeOfficeId: 2 };

describe('facturas sugeridas (22-12)', () => {
  it('propone la factura del mismo día aunque Bsale la feche a medianoche', () => {
    expect(suggestDocuments([order('A')], [fa(1, 101000)], offices).get('A')).toMatchObject({ d: { id: '1' }, level: 'segura', diffCLP: 1000 });
  });
  it('compara también con el despacho incluido', () => {
    const o = order('A', { shipping: { carrier: 'interno', amountCLP: 9000 } });
    expect(suggestDocuments([o], [fa(1, 109000)], offices).get('A')).toMatchObject({ level: 'segura', diffCLP: 0 });
  });
  it('con pesos reales la diferencia es mayor: la propone como probable', () => {
    expect(suggestDocuments([order('A')], [fa(1, 118500)], offices).get('A')?.level).toBe('probable');
    expect(suggestDocuments([order('A')], [fa(1, 250000)], offices).size).toBe(0);
  });
  it('acepta la factura de la tienda en pedidos de fábrica, no al revés', () => {
    expect(suggestDocuments([order('A')], [fa(1, 100000, { officeId: 2 })], offices).size).toBe(1);
    expect(suggestDocuments([order('A', { stockSource: 'tienda' })], [fa(1, 100000)], offices).size).toBe(0);
  });
  it('no propone otro RUT, guías, notas de crédito, anuladas, anteriores ni ya vinculadas', () => {
    const bad = [fa(1, 100000, { clientRut: '11111111-1' }), fa(2, 100000, { type: 'guia' }), fa(3, 100000, { type: 'nota_credito' as never }), fa(4, 100000, { state: 1 }), fa(5, 100000, { emissionDate: '2026-12-14' }), fa(6, 100000, { linkedOrderId: 'Z' })];
    expect(suggestDocuments([order('A')], bad, offices).size).toBe(0);
    expect(rankDocuments(order('A'), bad, offices)).toHaveLength(0);
  });
  it('dos pedidos iguales del mismo cliente: una factura para cada uno y ninguna segura', () => {
    const b = order('B', { requestedDate: '2026-12-19', createdAt: created + 1 });
    const m = suggestDocuments([b, order('A')], [fa(1, 100000, { emissionDate: '2026-12-19' }), fa(2, 100000, { emissionDate: '2026-12-16' })], offices);
    expect([m.get('A')?.d.id, m.get('B')?.d.id]).toEqual(['2', '1']);
    expect([m.get('A')?.level, m.get('B')?.level]).toEqual(['probable', 'probable']);
    expect(suggestDocuments([order('A'), b], [fa(1, 100000)], offices).size).toBe(1);
  });
  it('la referencia con el número del pedido manda sobre el monto', () => {
    expect(suggestDocuments([order('PED-2026-0001')], [fa(1, 100000), fa(2, 400000, { reference: 'PED-2026-0001' })], offices).get('PED-2026-0001')).toMatchObject({ d: { id: '2' }, level: 'segura' });
  });
  it('un pedido con líneas sin precio acepta una factura mayor', () => {
    const o = order('A', { totalCLP: 20000, lines: [{ productId: 'p', formatId: 'kg', qty: 1 }] as never });
    expect(suggestDocuments([o], [fa(1, 100000)], offices).get('A')?.level).toBe('probable');
  });
  it('pide documentos desde el día del pedido más antiguo', () => {
    expect(documentsSince([order('A'), order('B', { createdAt: created + 9e8 })])).toBe(Date.parse('2026-12-15T00:00:00Z'));
    expect(documentsSince([])).toBeUndefined();
  });
});
