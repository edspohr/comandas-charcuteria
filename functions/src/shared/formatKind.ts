// Regla única de «qué es granel, qué es pieza» (01-12-2026).
//
// Antes la misma regla estaba copiada en el cruce de catálogo, la carga
// desde Bsale, el diagnóstico de Bsale, las muestras, la producción y el
// granel derivado, con diferencias pequeñas («trozo» era pieza en un lado y
// granel en otro). Si dos copias no coinciden, la app ofrece un formato que
// la factura o la producción no reconocen.
//
// ARCHIVO COMPARTIDO: este es el original. functions/src/shared/formatKind.ts
// es una copia exacta (functions no puede importar desde app/). El test
// tests/unit/format-kind.test.ts falla si las dos copias difieren; para
// actualizar la copia: cp app/src/domain/formatKind.ts functions/src/shared/
//
// Sin imports a propósito, para que la copia compile igual en ambos lados.

export const BULK_FORMAT_ID = 'granel-kg';
export const BULK_LABEL = 'Granel (kg)';

export type FormatKind = 'granel' | 'pieza';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// La pieza gana: «Pieza entera x kg» se cobra por kg, pero es una pieza.
const PIEZA_RE = /\b(pieza|entero|entera)/;
const GRANEL_RE = /\b(kg|kilo|granel|laminad)/;

// Clase de formato según su texto (descripción de la variante Bsale, id o
// nombre del formato). null = ni granel ni pieza (sachet, unidad, pote…).
export function kindFromText(text: string): FormatKind | null {
  const t = norm(text);
  if (PIEZA_RE.test(t)) return 'pieza';
  if (GRANEL_RE.test(t)) return 'granel';
  return null;
}

interface FormatLike { formatId: string; label: string; unit: string }

// Formato granel: se vende por kg y no es una pieza.
export const isBulkFormat = (f: FormatLike) =>
  f.unit === 'kg' && kindFromText(`${f.formatId} ${f.label}`) !== 'pieza';

export const isPieceFormat = (f: FormatLike) =>
  f.formatId === 'pieza' || kindFromText(`${f.formatId} ${f.label}`) === 'pieza';

export function bulkFormatOf<F extends FormatLike>(formats: readonly F[]): F | undefined {
  return formats.find(isBulkFormat);
}

// El granel derivado (app/src/domain/bulkFormats.ts) no se guarda en el
// producto: existe para todo producto que no tenga un granel propio. El
// código que lee el producto directo desde Firestore lo resuelve con esto.
export function resolveFormat<F extends FormatLike>(formats: readonly F[], formatId: string): F | FormatLike & { unit: 'kg' } | undefined {
  const own = formats.find((f) => f.formatId === formatId);
  if (own) return own;
  if (formatId === BULK_FORMAT_ID && formats.length && !bulkFormatOf(formats)) return { formatId: BULK_FORMAT_ID, label: BULK_LABEL, unit: 'kg' };
  return undefined;
}
