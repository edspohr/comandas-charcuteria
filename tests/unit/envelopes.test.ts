import { describe, expect, it } from 'vitest';
import { envelopeFormatFor, isTablaProduct } from '../../app/src/domain/envelopes';
import type { Product } from '../../app/src/domain/types';

const sobre = { id: 'sobre-1111', name: 'Sobre', formats: [
  { formatId: 'sachet-100g', label: '100gr', unit: 'unidad', priceCLP: 0 },
  { formatId: 'sachet-150g', label: '150gr', unit: 'unidad', priceCLP: 500 },
  { formatId: 'sachet-200g', label: '200gr', unit: 'unidad', priceCLP: 500 },
] } as unknown as Product;

describe('sobre para tablas', () => {
  it('reconoce las tablas', () => { expect(isTablaProduct({ name: 'Tablas Charcuteras' })).toBe(true); expect(isTablaProduct({ name: 'Tabla Charcutera 150 g' })).toBe(true); expect(isTablaProduct({ name: 'Jamón' })).toBe(false); });
  it('mismo tamaño si tiene precio', () => { expect(envelopeFormatFor({ label: '200gr' }, sobre)?.formatId).toBe('sachet-200g'); expect(envelopeFormatFor({ label: '150gr Lomo E' }, sobre)?.formatId).toBe('sachet-150g'); });
  it('sin tamaño con precio: el primero con precio', () => { expect(envelopeFormatFor({ label: '100 Gr' }, sobre)?.formatId).toBe('sachet-150g'); expect(envelopeFormatFor({ label: '250 Gr' }, sobre)?.formatId).toBe('sachet-150g'); });
  it('sin producto sobre: null', () => { expect(envelopeFormatFor({ label: '150gr' }, undefined)).toBeNull(); });
});
