import { commercialCategory } from '@/domain/categories';
import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, setDoc, writeBatch, runTransaction } from 'firebase/firestore';
import { db } from './firebase';
import type { Product, ProductFormat } from '@/domain/types';
import { BULK_FORMAT_ID, BULK_LABEL, kindFromText } from '@/domain/formatKind';

// Cruce variante Bsale ↔ producto/formato de la app. El diagnóstico deja
// sugerencias; administración las confirma acá. Solo las confirmadas mueven
// stock, documentos y escrituras (functions/src/bsale/sync.ts).

export type MapStatus = 'sugerido' | 'confirmado' | 'ignorado';

export interface CatalogMapEntry {
  variantId: string;
  productId?: string;
  formatId?: string;
  status: MapStatus;
  score?: number;
  bsaleLabel?: string;
  updatedAt?: number;
  updatedBy?: string;
}

export interface BsaleVariantMirror {
  variantId: string;
  bsaleProductId: string;
  productName: string;
  description: string;
  label: string;
  code?: string;
  barCode?: string;
  productType?: string;
  active: boolean;
  stockControl: boolean;
  allowDecimal: boolean;
  priceCLP?: number;
  // Precio con IVA en la lista detalle (tienda).
  retailPriceCLP?: number;
  netPriceCLP?: number;
}

function useCollection<T>(path: string): T[] {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => onSnapshot(collection(db, path), (s) => { const l: T[] = []; s.forEach((d) => l.push(d.data() as T)); setItems(l); }, () => setItems([])), [path]);
  return items;
}

// Human names for Bsale variants, unique across the catalog. Bsale's variant
// `description` is only the format ("Granel laminado", "Sachet 100 gr") and
// product names can repeat across products (an old SKU next to the new one),
// so: product = product name, plus its type or id when another product has
// the same name; format = description, plus the code when it repeats within
// the product or is empty. label = "product · format".
export interface VariantName { product: string; format: string; label: string }
export function variantNames(variants: BsaleVariantMirror[]): Map<string, VariantName> {
  const key = (x: string) => x.trim().toLocaleLowerCase('es');
  const productsByName = new Map<string, Set<string>>();
  const typesByName = new Map<string, Set<string>>();
  const formatCount = new Map<string, number>();
  const variantsPerProduct = new Map<string, number>();
  for (const v of variants) {
    const n = key(v.productName || v.label);
    if (!productsByName.has(n)) { productsByName.set(n, new Set()); typesByName.set(n, new Set()); }
    productsByName.get(n)!.add(v.bsaleProductId);
    typesByName.get(n)!.add(v.productType ?? '');
    const fk = `${v.bsaleProductId}|${key(v.description)}`;
    formatCount.set(fk, (formatCount.get(fk) ?? 0) + 1);
    variantsPerProduct.set(v.bsaleProductId, (variantsPerProduct.get(v.bsaleProductId) ?? 0) + 1);
  }
  const out = new Map<string, VariantName>();
  for (const v of variants) {
    const n = key(v.productName || v.label);
    let product = v.productName || v.label || `Variante ${v.variantId}`;
    if ((productsByName.get(n)?.size ?? 0) > 1) {
      const typesDiffer = (typesByName.get(n)?.size ?? 0) > 1 && v.productType;
      product = `${product} (${typesDiffer ? v.productType : `#${v.bsaleProductId}`})`;
    }
    const repeated = (formatCount.get(`${v.bsaleProductId}|${key(v.description)}`) ?? 0) > 1;
    let format = v.description?.trim() || '';
    if (!format && (variantsPerProduct.get(v.bsaleProductId) ?? 0) > 1) format = v.code || `#${v.variantId}`;
    else if (repeated) format = `${format} (${v.code || `#${v.variantId}`})`;
    out.set(v.variantId, { product, format: format || '—', label: format ? `${product} · ${format}` : product });
  }
  return out;
}

export const useCatalogMap = () => useCollection<CatalogMapEntry>('catalogMap');
export const useBsaleVariants = () => useCollection<BsaleVariantMirror>('bsale/catalog/variants');

export async function setMapping(variantId: string, patch: Partial<CatalogMapEntry>, by: string) {
  await setDoc(doc(db, 'catalogMap', variantId), { variantId, ...patch, updatedAt: Date.now(), updatedBy: by }, { merge: true });
}

export async function confirmMany(entries: CatalogMapEntry[], by: string) {
  for (let i = 0; i < entries.length; i += 400) {
    const b = writeBatch(db);
    for (const e of entries.slice(i, i + 400)) b.set(doc(db, 'catalogMap', e.variantId), { status: 'confirmado', updatedAt: Date.now(), updatedBy: by }, { merge: true });
    await b.commit();
  }
}

export async function ignoreMany(variantIds: string[], by: string) {
  for (let i = 0; i < variantIds.length; i += 400) {
    const b = writeBatch(db);
    for (const id of variantIds.slice(i, i + 400)) b.set(doc(db, 'catalogMap', id), { variantId: id, status: 'ignorado', updatedAt: Date.now(), updatedBy: by }, { merge: true });
    await b.commit();
  }
}

const slug = (s: string) => s.toLocaleLowerCase('es').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const title = (s: string) => s.toLocaleLowerCase('es').replace(/(^|\s)\S/g, (m) => m.toLocaleUpperCase('es'));

// Formato de la app a partir de la descripción de la variante Bsale.
export function formatFromVariant(v: BsaleVariantMirror): ProductFormat {
  const d = `${v.description} ${v.productName}`.toLowerCase();
  const grams = Number(d.match(/(\d{2,4})\s?g(r|rs)?\b/)?.[1] ?? NaN);
  const price = v.priceCLP;
  const kind = kindFromText(d);
  if (kind === 'granel') {
    return { formatId: BULK_FORMAT_ID, label: v.description ? title(v.description) : BULK_LABEL, unit: 'kg', pricePerKgCLP: price };
  }
  if (kind === 'pieza') {
    return { formatId: 'pieza', label: v.description ? title(v.description) : 'Pieza', unit: 'unidad', pricePerKgCLP: price };
  }
  return {
    formatId: Number.isFinite(grams) ? `sachet-${grams}g` : `v-${v.variantId}`,
    label: v.description ? title(v.description) : 'Unidad',
    unit: 'unidad',
    grams: Number.isFinite(grams) ? grams : undefined,
    priceCLP: price,
  };
}

// Crea en la app un producto con todas las variantes de un producto Bsale y
// deja el cruce confirmado. Para lo que el diagnóstico no pudo emparejar.
export async function createProductFromBsale(variants: BsaleVariantMirror[], by: string): Promise<string> {
  if (variants.length === 0) throw new Error('Sin variantes');
  const first = variants[0];
  const id = `${slug(first.productName) || 'producto'}-${first.bsaleProductId}`;
  const formats: ProductFormat[] = [];
  const used = new Set<string>();
  for (const v of variants) {
    const f = formatFromVariant(v);
    if (used.has(f.formatId)) f.formatId = `${f.formatId}-${v.variantId}`;
    used.add(f.formatId);
    formats.push(Object.fromEntries(Object.entries(f).filter(([, x]) => x !== undefined)) as ProductFormat);
  }
  const product: Product = {
    id,
    name: title(first.productName),
    category: commercialCategory(first.productName, (first.productType ?? 'otros').toLowerCase()),
    active: true,
    discontinued: false,
    formats,
  };
  const b = writeBatch(db);
  b.set(doc(db, 'products', id), product);
  variants.forEach((v, i) => b.set(doc(db, 'catalogMap', v.variantId), { variantId: v.variantId, productId: id, formatId: formats[i].formatId, status: 'confirmado', bsaleLabel: v.label, updatedAt: Date.now(), updatedBy: by }, { merge: true }));
  await b.commit();
  return id;
}

// Precios de la lista elegida en Bsale → formatos de la app (solo cruces
// confirmados). Devuelve cuántos formatos cambiaron.
export async function pullPricesFromBsale(products: Product[], map: CatalogMapEntry[], variants: BsaleVariantMirror[]): Promise<number> {
  const priceByKey = new Map<string, number>();
  const retailByKey = new Map<string, number>();
  const vById = new Map(variants.map((v) => [v.variantId, v]));
  for (const m of map) {
    if (m.status !== 'confirmado' || !m.productId || !m.formatId) continue;
    const key = `${m.productId}__${m.formatId}`;
    const p = vById.get(m.variantId)?.priceCLP;
    // 0 en Bsale = sin precio cargado: no borra el precio que ya tiene la app.
    if (p != null && p > 0 && !priceByKey.has(key)) priceByKey.set(key, p);
    const r = vById.get(m.variantId)?.retailPriceCLP;
    // Ceros de la lista tienda = sin precio detalle (queda el mayorista).
    if (r != null && r > 0 && !retailByKey.has(key)) retailByKey.set(key, r);
  }
  let changed = 0;
  const b = writeBatch(db);
  for (const p of products) {
    let touched = false;
    const formats = p.formats.map((f) => {
      const key = `${p.id}__${f.formatId}`;
      const price = priceByKey.get(key);
      const retail = retailByKey.get(key);
      if (price == null && retail == null) return f;
      const byKg = f.unit === 'kg' || f.formatId === 'pieza' || f.pricePerKgCLP != null;
      let next: ProductFormat = f;
      if (price != null) {
        const current = byKg ? f.pricePerKgCLP : f.priceCLP;
        // Un granel derivado que ya tiene variante cruzada deja de ser derivado.
        const { derived, ...rest } = f;
        if (current !== price || derived) next = byKg ? { ...rest, pricePerKgCLP: price } : { ...rest, priceCLP: price };
      }
      if (retail != null && (byKg ? next.retailPricePerKgCLP : next.retailPriceCLP) !== retail) {
        next = byKg ? { ...next, retailPricePerKgCLP: retail } : { ...next, retailPriceCLP: retail };
      }
      if (next === f) return f;
      touched = true; changed++;
      return next;
    });
    if (touched) b.update(doc(db, 'products', p.id), { formats });
  }
  if (changed) await b.commit();
  return changed;
}

// Agrega una presentación faltante sin recrear el producto ni alterar pedidos anteriores.
export async function addVariantFormat(productId: string, variant: BsaleVariantMirror, by: string) {
  const ref = doc(db, 'products', productId);
  await runTransaction(db, async tx => {
    const mapRef = doc(db, 'catalogMap', variant.variantId);
    const [snap, mapped] = await Promise.all([tx.get(ref), tx.get(mapRef)]);
    if (!snap.exists()) throw new Error('Producto inexistente.');
    if (mapped.get('status') === 'confirmado') throw new Error('La variante ya tiene un cruce confirmado. Revíselo antes de cambiarlo.');
    const product = snap.data() as Product;
    const format = formatFromVariant(variant);
    // Distintas variantes por kg (laminado, trozo...) conservan identidad propia.
    if (product.formats.some(f => f.formatId === format.formatId)) format.formatId = `v-${variant.variantId}`;
    if (product.formats.some(f => f.formatId === format.formatId)) throw new Error('Ese formato ya existe. Selecciónelo en el cruce.');
    const clean = Object.fromEntries(Object.entries(format).filter(([, v]) => v !== undefined));
    tx.update(ref, { formats: [...product.formats, clean] });
    tx.set(mapRef, { variantId: variant.variantId, productId, formatId: format.formatId, status: 'confirmado', bsaleLabel: variant.label, updatedBy: by, updatedAt: Date.now() }, { merge: true });
  });
}
