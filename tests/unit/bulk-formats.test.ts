import { describe, expect, it } from 'vitest';
import { withBulkFormat, referencePricePerKg, sortFormats, BULK_FORMAT_ID } from '../../app/src/domain/bulkFormats';
import { sampleSourceFor } from '../../app/src/domain/samples';
import { computeLineSubtotal } from '../../app/src/lib/pricing';
import type { Product } from '../../app/src/domain/types';

const p = (formats: Product['formats']): Product => ({ id: 'coppa', name: 'Coppa', category: 'curados', active: true, discontinued: false, formats });

describe('granel por peso para todos los productos', () => {
  it('agrega granel-kg derivado con precio por kg del sachet más grande', () => {
    const out = withBulkFormat(p([
      { formatId: 'sachet-100g', label: 'Sachet 100 g', unit: 'unidad', grams: 100, priceCLP: 3990 },
      { formatId: 'sachet-500g', label: 'Sachet 500 g', unit: 'unidad', grams: 500, priceCLP: 15990 },
    ]));
    const bulk = out.formats.find((f) => f.formatId === BULK_FORMAT_ID)!;
    expect(bulk).toMatchObject({ unit: 'kg', derived: true, pricePerKgCLP: 31980 });
    expect(computeLineSubtotal(bulk, 1.5)).toBe(47970);
  });

  it('no duplica si Bsale ya trae un granel (aunque tenga otro id)', () => {
    const prod = p([{ formatId: 'v-5398', label: 'Granel Laminado', unit: 'kg', pricePerKgCLP: 20000 }]);
    expect(withBulkFormat(prod)).toBe(prod);
  });

  it('una pieza por kg no cuenta como granel, pero presta su precio', () => {
    const out = withBulkFormat(p([{ formatId: 'pieza', label: 'Pieza', unit: 'unidad', pricePerKgCLP: 18000, avgWeightKg: 1.2 }]));
    expect(out.formats.map((f) => f.formatId)).toEqual(['pieza', 'granel-kg']);
    expect(referencePricePerKg(out.formats)).toBe(18000);
  });

  it('sin precios queda sin precio (no inventa) y las muestras salen del granel', () => {
    const out = withBulkFormat(p([{ formatId: 'unidad', label: 'Unidad', unit: 'unidad' }]));
    const bulk = out.formats.find((f) => f.formatId === BULK_FORMAT_ID)!;
    expect(bulk.pricePerKgCLP).toBeUndefined();
    expect(sampleSourceFor(out)).toMatchObject({ byWeight: true, format: { formatId: 'granel-kg' } });
  });

  it('ordena: formato habitual del cliente, Bsale, granel al final', () => {
    const out = withBulkFormat(p([
      { formatId: 'a', label: 'A', unit: 'unidad', grams: 100, priceCLP: 1 },
      { formatId: 'b', label: 'B', unit: 'unidad', grams: 200, priceCLP: 1 },
    ]));
    expect(sortFormats(out.formats).map((f) => f.formatId)).toEqual(['a', 'b', 'granel-kg']);
    expect(sortFormats(out.formats, 'b').map((f) => f.formatId)).toEqual(['b', 'a', 'granel-kg']);
    expect(sortFormats(out.formats, 'granel-kg')[0].formatId).toBe('granel-kg');
  });
});
