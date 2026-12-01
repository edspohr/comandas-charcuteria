import type { Product, ProductFormat } from './types';
import { BULK_FORMAT_ID, BULK_LABEL, isBulkFormat } from './formatKind';

// Granel por peso para todos los productos (30-11): además de los formatos
// que vienen de Bsale (sachets, piezas, unidades), cada producto se puede
// pedir a granel por kg. Si Bsale no tiene esa variante, la app agrega un
// formato `granel-kg` derivado:
//   - precio por kg referencial, calculado desde el sachet más grande
//     (el más parecido al granel); la factura usa el precio de Bsale apenas
//     administración crea la variante y la cruza en Catálogo → Cruce Bsale;
//   - sin stock espejo: el pedido queda «por producir» hasta que despacho
//     lo arme, igual que cualquier formato sin saldo.
// Se agrega al leer el catálogo (data/products.ts), así cubre también los
// productos que se creen después, sin migrar datos.

// Qué cuenta como granel: domain/formatKind.ts (regla única, compartida con functions).
export { BULK_FORMAT_ID, BULK_LABEL, isBulkFormat };

// $/kg del sachet de mayor gramaje con precio, redondeado a $10.
export function referencePricePerKg(formats: ProductFormat[]): number | undefined {
  const priced = formats
    .filter((f) => f.unit !== 'kg' && f.grams && f.grams > 0 && f.priceCLP != null && f.priceCLP > 0)
    .sort((a, b) => b.grams! - a.grams!);
  const f = priced[0];
  if (f) return Math.round((f.priceCLP! / f.grams!) * 1000 / 10) * 10;
  // Pieza: ya viene con precio por kg.
  return formats.find((x) => x.pricePerKgCLP != null && x.pricePerKgCLP > 0)?.pricePerKgCLP;
}

export function withBulkFormat(p: Product): Product {
  if (!p.formats?.length || p.formats.some(isBulkFormat)) return p;
  if (p.formats.some((f) => f.formatId === BULK_FORMAT_ID)) return p;
  const price = referencePricePerKg(p.formats);
  const bulk: ProductFormat = { formatId: BULK_FORMAT_ID, label: BULK_LABEL, unit: 'kg', derived: true, ...(price != null ? { pricePerKgCLP: price } : {}) };
  return { ...p, formats: [...p.formats, bulk] };
}

// Orden en el selector: el último formato del cliente primero, después los
// de Bsale por gramaje, y el granel al final.
export function sortFormats(formats: ProductFormat[], preferredId?: string): ProductFormat[] {
  const rank = (f: ProductFormat) => (f.formatId === preferredId ? 0 : isBulkFormat(f) ? 2 : 1);
  return formats.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f);
}
