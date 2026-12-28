import { formatQty } from '../lib/format';
import { isBulkFormat, isPieceFormat } from './formatKind';
import { referencePricePerKg } from './bulkFormats';
import type { OrderLine, Product, ProductFormat } from './types';

// Trozo de peso exacto (Ciro, 28-12): cualquier producto se puede pedir como
// «N trozos de X gramos» (231 g, 359 g…). La línea se guarda en kilos del
// formato de donde se corta, igual que las muestras, así la reserva, la
// producción, el armado y la factura siguen sumando kilos; `trozoGrams` dice
// de cuánto es cada trozo y la cantidad de trozos sale de ahí.
//   3 trozos de 231 g → qty 0,693 kg, trozoGrams 231.

export const MAX_TROZO_GRAMS = 20_000;

// Un formato por kg que no sirve para cortar un trozo del producto.
const NOT_CUTTABLE = /recorte|untable|c[oó]ctel|\bmix\b/i;

export interface TrozoSource { format: ProductFormat; pricePerKg?: number; reference: boolean }

// De dónde sale y a cuánto el kilo. Único lugar que decide el precio:
//   1) la pieza, si tiene precio por kg;
//   2) si no, el granel (sin contar recortes, untables ni mezclas);
//   3) si el granel no tiene precio, el referencial desde el sachet.
// Recibe el producto ya valorizado con la lista del pedido.
export function trozoSource(p: Pick<Product, 'formats'>): TrozoSource | null {
  const positive = (f: ProductFormat) => (f.pricePerKgCLP != null && f.pricePerKgCLP > 0 ? f.pricePerKgCLP : undefined);
  const piece = p.formats.find((f) => isPieceFormat(f) && positive(f) != null);
  if (piece) return { format: piece, pricePerKg: positive(piece), reference: false };
  const bulks = p.formats.filter((f) => isBulkFormat(f) && !NOT_CUTTABLE.test(f.label));
  const priced = bulks.find((f) => !f.derived && positive(f) != null);
  if (priced) return { format: priced, pricePerKg: positive(priced), reference: false };
  const bulk = bulks[0] ?? p.formats.find(isBulkFormat);
  if (!bulk) return null;
  return { format: bulk, pricePerKg: referencePricePerKg(p.formats.filter((f) => !isBulkFormat(f))), reference: true };
}

export const trozoLabel = (grams: number) => `Trozo ${grams} g`;

// Formato valorizado de la línea: kilos del formato de origen.
export function trozoFormat(p: Pick<Product, 'formats'>, grams: number): ProductFormat | null {
  const s = trozoSource(p);
  if (!s) return null;
  return { formatId: s.format.formatId, label: trozoLabel(grams), unit: 'kg', ...(s.pricePerKg != null ? { pricePerKgCLP: s.pricePerKg } : {}) };
}

// Gramos escritos a mano: solo enteros, sin redondear a opciones fijas.
export function parseGrams(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= MAX_TROZO_GRAMS ? n : null;
}

export const trozoKg = (grams: number, count: number) => Math.round(grams * count) / 1000;

type Qty = Pick<OrderLine, 'unit'> & { trozoGrams?: number };

// Trozos que hay en esos kilos; null si no calza en trozos enteros (peso
// real empacado, o una reserva parcial).
export function trozoCount(l: { trozoGrams?: number }, kg: number): number | null {
  if (!l.trozoGrams) return null;
  const n = (kg * 1000) / l.trozoGrams;
  return Math.abs(n - Math.round(n)) < 1e-6 ? Math.round(n) : null;
}

const KG3 = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 });
export const kgLabel = (kg: number) => `${KG3.format(kg)} kg`;

// Cantidad de una línea para mostrar: «3 u» en trozos; en kilos exactos
// cuando no son trozos enteros. El resto, como siempre.
export function lineQty(l: Qty, qty: number): string {
  if (!l.trozoGrams) return formatQty(qty, l.unit);
  const n = trozoCount(l, qty);
  return n == null ? kgLabel(qty) : `${n} u`;
}
