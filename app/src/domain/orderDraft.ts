import { trozoFormat, trozoKg } from './trozos';
import type { Product, ProductFormat } from './types';

// Pasted messages and repeated orders carry product/format ids, but may not
// carry a price snapshot. Fill the format before presenting the confirmation.
export function withDraftFormats<T extends { productId: string; formatId: string; sample?: boolean; trozoGrams?: number; format?: ProductFormat }>(lines: T[], products: Product[]): T[] {
  let changed = false;
  const result = lines.map(line => {
    if (line.sample || line.format) return line;
    const product = products.find(p => p.id === line.productId);
    const format = product && (line.trozoGrams ? trozoFormat(product, line.trozoGrams) : product.formats.find(f => f.formatId === line.formatId));
    if (!format) return line;
    changed = true;
    return { ...line, format };
  });
  return changed ? result : lines;
}

// Lo elegido en la hoja de formatos de un producto, aplicado de una vez a las
// líneas del borrador. Antes cada formato se guardaba por separado sobre la
// misma lista y solo quedaba el último (08-12: «pastrami laminado y en sachet,
// solo se suma uno»). qty 0 quita la línea de ese formato.
export interface FormatPick { format: ProductFormat; qty: number; notes?: string }
type PickLine = { productId: string; productName: string; formatId: string; formatLabel: string; unit: ProductFormat['unit']; qty: number; notes?: string; sample?: boolean; trozoGrams?: number; format?: ProductFormat };

export function applyFormatPicks<T extends PickLine>(lines: T[], product: Pick<Product, 'id' | 'name'>, picks: FormatPick[]): T[] {
  let out = [...lines];
  for (const { format, qty, notes } of picks) {
    const idx = out.findIndex((l) => !l.sample && !l.trozoGrams && l.productId === product.id && l.formatId === format.formatId);
    if (qty <= 0) { if (idx >= 0) out = out.filter((_, i) => i !== idx); continue; }
    const next = { productId: product.id, productName: product.name, formatId: format.formatId, formatLabel: format.label, unit: format.unit, qty, notes, format } as T;
    if (idx >= 0) out[idx] = next; else out.push(next);
  }
  return out;
}

// Trozos de peso exacto de un producto: la hoja manda la lista completa y
// reemplaza la anterior. Dos filas del mismo gramaje se suman.
export interface TrozoPick { grams: number; count: number; notes?: string }

export function applyTrozoPicks<T extends PickLine>(lines: T[], product: Pick<Product, 'id' | 'name' | 'formats'>, picks: TrozoPick[]): T[] {
  const merged = new Map<number, TrozoPick>();
  for (const p of picks) {
    if (p.count <= 0) continue;
    const prev = merged.get(p.grams);
    merged.set(p.grams, prev ? { grams: p.grams, count: prev.count + p.count, notes: [prev.notes, p.notes].filter(Boolean).join(' · ') || undefined } : p);
  }
  const out = lines.filter((l) => !(l.trozoGrams && l.productId === product.id));
  for (const { grams, count, notes } of merged.values()) {
    const format = trozoFormat(product, grams);
    if (!format) continue;
    out.push({ productId: product.id, productName: product.name, formatId: format.formatId, formatLabel: format.label, unit: 'kg', qty: trozoKg(grams, count), notes, trozoGrams: grams, format } as T);
  }
  return out;
}
