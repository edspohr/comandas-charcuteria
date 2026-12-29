// Piezas cuyo stock Bsale lleva en kilos (29-12-2026, ADR-0020).
//
// «Pieza entera» se pide por unidad, pero la variante de Bsale va por kilo: el
// saldo 89,54 son kilos, no 89 piezas. El registro de stock trae `kgPerUnit`
// (peso promedio de la pieza, lo escribe la sincronización) y ahí onHand y
// reserved van en kilos. La línea sigue contando piezas en reservedQty y anota
// en `reservedKg` los kilos que tomó, para liberar exactamente eso aunque el
// peso promedio cambie. Una línea sin reservedKg tomó reservedQty tal cual
// (pedidos anteriores, sachets, granel y trozos).
//
// ARCHIVO COMPARTIDO: este es el original. functions/src/shared/pieceStock.ts
// es una copia exacta; tests/unit/piece-stock.test.ts falla si difieren:
//   cp app/src/domain/pieceStock.ts functions/src/shared/
// Sin imports a propósito, para que la copia compile igual en ambos lados.

const r3 = (n: number) => Math.round(n * 1000) / 1000;

interface VariantLike { allowDecimal?: boolean; description?: string; label?: string }
interface PieceFormat { unit: string; pricePerKgCLP?: number; avgWeightKg?: number }
interface ReservedLine { reservedQty: number; reservedKg?: number }

export const isKgVariant = (v: VariantLike | undefined) =>
  !!v && (v.allowDecimal === true || /\bkg\b|kilo|granel/i.test(`${v.description ?? ''} ${v.label ?? ''}`));

// Kilos por pieza, o undefined si el saldo ya viene en la unidad del pedido.
// Con variantes de distinto tipo no se puede sumar en kilos: se deja igual.
export function kgPerUnitFor(f: PieceFormat | undefined, variants: Array<VariantLike | undefined>): number | undefined {
  if (!f || f.unit === 'kg' || f.pricePerKgCLP == null || !f.avgWeightKg || f.avgWeightKg <= 0) return undefined;
  return variants.length > 0 && variants.every(isKgVariant) ? f.avgWeightKg : undefined;
}

// Cuánto stock ocupa una unidad de la línea.
export const stockPerUnit = (unit: unknown, kgPerUnit?: number) => (unit !== 'kg' && kgPerUnit && kgPerUnit > 0 ? kgPerUnit : 1);

// Unidades que alcanzan con ese stock: piezas enteras si va en kilos.
export const unitsIn = (stockQty: number, per: number) =>
  per === 1 ? Math.max(0, stockQty) : Math.max(0, Math.floor(stockQty / per + 1e-9));

// Lo que la línea tiene tomado, en la unidad del stock.
export const heldStock = (l: ReservedLine) => l.reservedKg ?? l.reservedQty;

// La misma proporción de lo tomado para `qty` unidades (bitácora, rebajas).
export const heldFor = (l: ReservedLine, qty: number) =>
  l.reservedKg == null || l.reservedQty <= 0 ? qty : r3((l.reservedKg * qty) / l.reservedQty);

export function addReserved<L extends ReservedLine>(l: L, qty: number, per: number): L {
  const out = { ...l, reservedQty: r3(l.reservedQty + qty) };
  if (per !== 1 || l.reservedKg != null) out.reservedKg = r3(heldStock(l) + qty * per);
  return out;
}

export function releaseReservedQty<L extends ReservedLine>(l: L, qty: number): { line: L; stock: number } {
  const stock = qty >= l.reservedQty ? heldStock(l) : heldFor(l, qty);
  const line = { ...l, reservedQty: r3(Math.max(0, l.reservedQty - qty)) };
  if (l.reservedKg != null) line.reservedKg = r3(Math.max(0, l.reservedKg - stock));
  return { line, stock };
}

export function clearReserved<L extends ReservedLine>(l: L): L {
  const out = { ...l, reservedQty: 0 };
  delete out.reservedKg;
  return out;
}
