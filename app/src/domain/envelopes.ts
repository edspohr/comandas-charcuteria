import type { Product, ProductFormat } from './types';

// Sobre de presentación para las tablas charcuteras (Ramiro, 07 al 14-12):
// algunos clientes compran la tabla con sobre ($500 c/u) y otros sin él. El
// sobre es su propio producto en Bsale («Sobre», 100/150/200 gr), no se
// ofrece suelto en el catálogo y se agrega desde la hoja de la tabla.

const grams = (label: string): number | null => {
  const m = label.toLowerCase().match(/(\d+)\s*(g|gr|grs|gramos)\b/);
  return m ? Number(m[1]) : null;
};
const price = (f: ProductFormat) => f.priceCLP ?? 0;

export const isTablaProduct = (p: Pick<Product, 'name'>) => /\btablas?\s+charcuteras?\b/i.test(p.name);
export const findEnvelopeProduct = (products: Product[]) => products.find((p) => p.active && !p.discontinued && /^sobres?$/i.test(p.name.trim()));

// Sobre del mismo tamaño que la tabla si tiene precio; si no, el primero con
// precio (hoy todos cuestan lo mismo). null si no hay ninguno vendible.
export function envelopeFormatFor(tabla: Pick<ProductFormat, 'label'>, envelope: Pick<Product, 'formats'> | undefined): ProductFormat | null {
  if (!envelope) return null;
  const priced = envelope.formats.filter((f) => price(f) > 0);
  const g = grams(tabla.label);
  return priced.find((f) => g != null && grams(f.label) === g) ?? priced[0] ?? null;
}
