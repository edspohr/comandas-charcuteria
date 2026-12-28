import { describe, expect, it } from 'vitest';
import { ticketFor, ticketText } from '../../app/src/domain/ticket';
import type { Order } from '../../app/src/domain/types';

const order = {
  id: 'PED-2026-0017', clientSnapshot: { name: 'FK SPA', fantasyName: 'Impasto' }, stockSource: 'fabrica',
  requestedDate: '2026-12-09', deliveryMode: 'despacho', deliveryAddress: 'alferez real 1485, Providencia',
  deliveryWindow: { from: '09:00', to: '18:00', note: 'tocar timbre, no antes de las 10' }, shipping: { carrier: 'interno', amountCLP: 5000 },
  lines: [{ productId: 'j', productName: 'Jamón de Pierna Ahumado Artesanal', formatId: 'p', formatLabel: 'Pieza entera (4-5 kg)', unit: 'unidad', qty: 1, reservedQty: 1, pendingProductionQty: 0, notes: 'laminado fino' }],
} as unknown as Order;

describe('comanda impresa (14-12)', () => {
  const rows = ticketFor(order, { seller: 'Rafael Araujo', packer: 'Eduannis' }, new Date('2026-12-09T11:21:00Z'));
  it('entrega grande: día y horario', () => {
    expect(rows).toContainEqual({ kind: 'big', text: 'mié 09-12 09:00–18:00' });
    expect(rows).toContainEqual({ kind: 'note', text: 'tocar timbre, no antes de las 10' });
    expect(rows.some((r) => r.kind === 'text' && r.text.startsWith('DESPACHO INTERNO'))).toBe(true);
  });
  it('productos y notas a doble tamaño: la mitad de caracteres por línea', () => {
    const text = ticketText(rows, 48);
    const i = text.findIndex((l) => l.startsWith('[ ] 1 u'));
    expect(i).toBeGreaterThan(0);
    for (const l of text.slice(i, i + 4)) expect(l.length).toBeLessThanOrEqual(24);
  });
});

describe('indicaciones y retiro en la comanda (22-12)', () => {
  it('imprime condición especial, comentario de la aprobación y del cambio', () => {
    const o = { ...order, approval: { status: 'aprobado', reasons: [], note: 'brisket en bolsas de 430 gr', decisionNote: 'ok, sin jugo', requestedBy: 'a', requestedAt: 1 }, changes: [{ at: 1, by: 'a', side: 'venta', items: [], note: 'llega el miércoles' }] } as unknown as Order;
    const notes = ticketFor(o, { seller: 'R' }).filter((r) => r.kind === 'note').map((r) => (r as { text: string }).text);
    expect(notes).toEqual(expect.arrayContaining(['brisket en bolsas de 430 gr', 'ok, sin jugo', 'llega el miércoles']));
  });
  it('sin indicaciones no agrega el bloque; el retiro va grande', () => {
    const rows = ticketFor({ ...order, deliveryMode: 'retiro' } as Order, { seller: 'R' });
    expect(rows.some((r) => r.kind === 'text' && r.text.startsWith('INDICACIONES'))).toBe(false);
    expect(rows).toContainEqual({ kind: 'big', text: 'RETIRO EN TIENDA' });
  });
  it('un trozo imprime cuántos, de qué peso y el total en kilos', () => {
    const o = { ...order, lines: [{ ...order.lines[0], productName: 'Guanciale', formatLabel: 'Trozo 231 g', unit: 'kg', qty: 0.693, trozoGrams: 231 }] } as unknown as Order;
    expect(ticketFor(o, { seller: 'R' }, new Date())).toContainEqual(expect.objectContaining({ kind: 'item', qty: '3 u', text: 'Guanciale · Trozo 231 g (total 0,693 kg)' }));
  });
});
