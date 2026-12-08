import type { Order, OrderLine, PriceList, Product, ProductFormat } from '@/domain/types';

// Chile displays prices without decimals: $12.500, not $12500.00.
const CLP = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

export function formatCLP(value: number | undefined | null): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return CLP.format(Math.round(value));
}

// Best-effort subtotal for a line + format, given optional real packed weight.
// Sachet/unit formats:    qty × priceCLP
// Granel (unit === 'kg'): qty × pricePerKgCLP
// Pieza (unit === 'unidad' + pricePerKgCLP):
//   packedWeightKg × pricePerKgCLP if we have the real weight; else
//   qty × avgWeightKg × pricePerKgCLP as a preview.
export function computeLineSubtotal(
  format: ProductFormat | undefined,
  qty: number,
  packedWeightKg?: number,
): number | undefined {
  const raw = rawLineSubtotal(format, qty, packedWeightKg);
  // Pesos chilenos sin decimales: una pieza estimada (3,75 kg × $16.053) se
  // guarda redondeada, no como $300.993,75.
  return raw == null ? undefined : Math.round(raw);
}

function rawLineSubtotal(format: ProductFormat | undefined, qty: number, packedWeightKg?: number): number | undefined {
  if (!format || qty <= 0) return undefined;
  if (format.priceCLP != null) return qty * format.priceCLP;
  if (format.pricePerKgCLP != null) {
    if (format.unit === 'kg') return qty * format.pricePerKgCLP;
    if (packedWeightKg != null && packedWeightKg > 0) return packedWeightKg * format.pricePerKgCLP;
    if (format.avgWeightKg != null) return qty * format.avgWeightKg * format.pricePerKgCLP;
  }
  return undefined;
}

// Formato valorizado con la lista elegida. Detalle usa el precio de la lista
// tienda; si un formato no lo tiene, queda con el mayorista.
export function priceFormat(format: ProductFormat, list: PriceList | undefined): ProductFormat {
  if (list !== 'detalle') return format;
  const byKg = format.priceCLP == null && format.pricePerKgCLP != null;
  const retail = byKg ? format.retailPricePerKgCLP : format.retailPriceCLP;
  // La lista tienda de Bsale trae ceros en lo que no vende: no es un precio.
  if (retail == null || !(retail > 0)) return format;
  return byKg ? { ...format, pricePerKgCLP: retail } : { ...format, priceCLP: retail };
}

export function priceProducts(products: Product[], list: PriceList | undefined): Product[] {
  if (list !== 'detalle') return products;
  return products.map((p) => ({ ...p, formats: p.formats.map((f) => priceFormat(f, list)) }));
}

// Total a facturar: productos + despacho cobrado.
export function orderGrandTotal(order: Pick<Order, 'totalCLP' | 'shipping'>): number {
  return (order.totalCLP ?? 0) + (order.shipping?.amountCLP ?? 0);
}

// Convenience: unit reference price shown in pickers (per sachet, per kg, per
// piece using avg weight). Used purely for display in the wizard.
export function referenceUnitPrice(format: ProductFormat | undefined): number | undefined {
  if (!format) return undefined;
  if (format.priceCLP != null) return format.priceCLP;
  if (format.pricePerKgCLP != null) {
    if (format.unit === 'kg') return format.pricePerKgCLP;
    if (format.avgWeightKg != null) return format.avgWeightKg * format.pricePerKgCLP;
  }
  return undefined;
}

export function unitPriceLabel(format: ProductFormat | undefined): string {
  if (!format) return '';
  if (format.priceCLP != null) return `${formatCLP(format.priceCLP)} /u`;
  if (format.pricePerKgCLP != null) {
    if (format.unit === 'kg') return `${formatCLP(format.pricePerKgCLP)} /kg`;
    if (format.avgWeightKg != null) return `${formatCLP(format.pricePerKgCLP)} /kg × ~${format.avgWeightKg} kg`;
  }
  return '';
}

// Sum a list of lines. Prefers the stored `subtotalCLP` snapshot; falls back
// to computing from the catalog for lines that don't have one (e.g. drafts).
export function sumLineSubtotals(lines: OrderLine[], productsById: Map<string, Product>): number {
  let total = 0;
  for (const l of lines) {
    if (l.subtotalCLP != null) { total += l.subtotalCLP; continue; }
    const prod = productsById.get(l.productId);
    const fmt = prod?.formats.find((f) => f.formatId === l.formatId);
    const sub = computeLineSubtotal(fmt, l.qty, l.packedWeightKg);
    if (sub != null) total += sub;
  }
  return total;
}
