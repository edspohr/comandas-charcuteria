import { describe, expect, it } from 'vitest';
import { usualFromBsale } from '../../app/src/domain/usualFormats';
import type { Product } from '../../app/src/domain/types';

const products = [
  { id: 'pastrami-vacuno', name: 'Pastrami', active: true, discontinued: false, formats: [{ formatId: 'sachet-200g' }, { formatId: 'granel-kg' }] },
  { id: 'old', name: 'Viejo', active: false, discontinued: false, formats: [{ formatId: 'x' }] },
] as unknown as Product[];
const map = [
  { variantId: '5387', productId: 'pastrami-vacuno', formatId: 'sachet-200g', status: 'confirmado' },
  { variantId: '5386', productId: 'pastrami-vacuno', formatId: 'granel-kg', status: 'confirmado' },
  { variantId: '9', productId: 'old', formatId: 'x', status: 'confirmado' },
];

describe('formato habitual desde Bsale', () => {
  it('toma el más reciente, cuenta días de compra e ignora otros clientes, NC e inactivos', () => {
    const r = usualFromBsale([
      { variantId: '5386', clientId: '6227', date: '2026-10-01', qty: 2, kind: 'factura' },
      { variantId: '5387', clientId: '6227', date: '2026-11-20', qty: 10, kind: 'factura' },
      { variantId: '5386', clientId: '6227', date: '2026-12-01', qty: 1, kind: 'nota_credito' },
      { variantId: '5386', clientId: '1', date: '2026-12-02', qty: 1, kind: 'factura' },
      { variantId: '9', clientId: '6227', date: '2026-12-02', qty: 1, kind: 'factura' },
    ], '6227', map, products);
    expect(r.formats.get('pastrami-vacuno')?.formatId).toBe('sachet-200g');
    expect(r.times.get('pastrami-vacuno')).toBe(2);
    expect(r.formats.has('old')).toBe(false);
  });
  it('sin cliente Bsale: vacío', () => { expect(usualFromBsale([], undefined, map, products).formats.size).toBe(0); });
});
