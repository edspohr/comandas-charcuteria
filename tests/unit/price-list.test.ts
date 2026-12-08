import { describe, expect, it } from 'vitest';
import { computeLineSubtotal, orderGrandTotal, priceFormat, priceProducts } from '../../app/src/lib/pricing';
import { ticketFor } from '../../app/src/domain/ticket';
import type { Order, Product, ProductFormat } from '../../app/src/domain/types';

const sachet: ProductFormat = { formatId: 'sachet-5u', label: 'Sachet 5u', unit: 'unidad', priceCLP: 3630, retailPriceCLP: 3800 };
const granel: ProductFormat = { formatId: 'granel-kg', label: 'Granel', unit: 'kg', pricePerKgCLP: 10350, retailPricePerKgCLP: 12000 };
const pieza: ProductFormat = { formatId: 'pieza', label: 'Pieza', unit: 'unidad', pricePerKgCLP: 16053, avgWeightKg: 3.75 };

describe('lista de precios por pedido', () => {
  it('mayorista deja el formato igual', () => {
    expect(priceFormat(sachet, 'mayorista')).toBe(sachet);
    expect(priceFormat(sachet, undefined)).toBe(sachet);
  });
  it('detalle usa el precio de la lista tienda (unidad y kg)', () => {
    expect(priceFormat(sachet, 'detalle').priceCLP).toBe(3800);
    expect(priceFormat(granel, 'detalle').pricePerKgCLP).toBe(12000);
  });
  it('sin precio detalle (o en 0) cae al mayorista', () => {
    expect(priceFormat(pieza, 'detalle').pricePerKgCLP).toBe(16053);
    expect(priceFormat({ ...sachet, retailPriceCLP: 0 }, 'detalle').priceCLP).toBe(3630);
  });
  it('valoriza el catálogo completo', () => {
    const p: Product = { id: 'v', name: 'Vienesa', category: 'x', active: true, discontinued: false, formats: [sachet, granel] };
    const [out] = priceProducts([p], 'detalle');
    expect(computeLineSubtotal(out.formats[0], 2)).toBe(7600);
  });
});

describe('montos en pesos enteros', () => {
  it('pieza estimada se redondea', () => {
    expect(computeLineSubtotal(pieza, 5)).toBe(300994);
  });
});

describe('despacho cobrado', () => {
  const base = { totalCLP: 100000 } as Pick<Order, 'totalCLP' | 'shipping'>;
  it('suma el despacho al total', () => {
    expect(orderGrandTotal({ ...base, shipping: { carrier: 'logiflex', amountCLP: 6500 } })).toBe(106500);
    expect(orderGrandTotal(base)).toBe(100000);
  });
  it('la comanda muestra número, cliente y quién despacha', () => {
    const o = {
      id: 'PED-2026-0002', clientSnapshot: { name: 'Helarte Restaurant Ii', fantasyName: 'Tapas y Birras' }, lines: [],
      requestedDate: '2026-12-08', deliveryMode: 'despacho', shipping: { carrier: 'logiflex', amountCLP: 5000 },
    } as unknown as Order;
    const rows = ticketFor(o, { seller: 'Rafael' });
    expect(rows[1]).toEqual({ kind: 'title', text: 'PEDIDO #0002' });
    expect(rows[2]).toEqual({ kind: 'big', text: 'Tapas y Birras' });
    expect(rows.some((r) => r.kind === 'text' && r.text.includes('DESPACHO LOGIFLEX'))).toBe(true);
  });
});
