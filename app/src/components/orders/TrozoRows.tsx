import Stepper from '@/components/ui/Stepper';
import { type DraftLine } from '@/data/orders';
import { formatCLP } from '@/lib/pricing';
import { kgLabel, MAX_TROZO_GRAMS, parseGrams, trozoCount, trozoKg, trozoSource } from '@/domain/trozos';
import type { TrozoPick } from '@/domain/orderDraft';
import type { Product } from '@/domain/types';

// «Trozo» en la hoja de formatos: peso exacto en gramos y cuántos van.

export interface TrozoRow { key: number; grams: string; count: number; notes: string }

let nextKey = 1;
export const emptyTrozo = (): TrozoRow => ({ key: nextKey++, grams: '', count: 1, notes: '' });
export function trozoRowsFrom(lines: DraftLine[]): TrozoRow[] {
  const rows = lines.filter((l) => l.trozoGrams).map((l) => ({ key: nextKey++, grams: String(l.trozoGrams), count: trozoCount(l, l.qty) ?? 1, notes: l.notes ?? '' }));
  return rows.length ? rows : [emptyTrozo()];
}

// Una fila sin tocar no cuenta; una con datos pero sin peso válido, sí falla.
export function readTrozoRows(rows: TrozoRow[]): { picks: TrozoPick[]; error: string | null } {
  const picks: TrozoPick[] = [];
  for (const r of rows) {
    const grams = parseGrams(r.grams);
    if (grams != null) { picks.push({ grams, count: r.count, notes: r.notes.trim() || undefined }); continue; }
    if (r.grams.trim()) return { picks, error: `Peso del trozo: escriba los gramos sin decimales, hasta ${MAX_TROZO_GRAMS.toLocaleString('es-CL')} (ej.: 231).` };
    if (r.count > 1 || r.notes.trim()) return { picks, error: 'Falta el peso del trozo en gramos.' };
  }
  return { picks, error: null };
}

export function TrozoRows({ product, rows, onRows }: { product: Product; rows: TrozoRow[]; onRows: (rows: TrozoRow[]) => void }) {
  const source = trozoSource(product);
  if (!source) return null;
  const patch = (key: number, p: Partial<TrozoRow>) => onRows(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  return (
    <div className="border-t border-charcoal-100 pt-4 mt-4">
      <span className="font-medium text-charcoal-700">Trozo</span>
      {source.pricePerKg != null && (
        <span className="ml-2 text-[11px] uppercase tracking-display text-charcoal-500">{source.reference ? '~' : ''}{formatCLP(source.pricePerKg)} /kg{source.reference ? ' ref.' : ''}</span>
      )}
      {source.pricePerKg == null && <span className="block text-[11px] text-brass-700">Sin precio por kilo en el catálogo: el trozo no suma al total del pedido.</span>}
      <span className="block text-[11px] text-charcoal-500">Escriba el peso exacto de cada trozo y cuántos van.</span>
      <ul className="space-y-4 mt-2.5">
        {rows.map((r) => {
          const grams = parseGrams(r.grams);
          const kg = grams != null ? trozoKg(grams, r.count) : 0;
          return (
            <li key={r.key}>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-sm text-charcoal-500">
                  <input inputMode="numeric" value={r.grams} onChange={(e) => patch(r.key, { grams: e.target.value })} placeholder="gramos" aria-label="Peso del trozo en gramos" className="field h-11 w-24 text-base text-center" />
                  g ×
                </label>
                <Stepper value={r.count} onChange={(count) => patch(r.key, { count })} step={1} decimals={0} quick={[1, 5, 10]} />
              </div>
              {grams != null && r.count > 0 && (
                <p className="mt-2 text-xs text-charcoal-500">
                  {r.count} × {grams} g = {kgLabel(kg)}{source.pricePerKg != null && <> · <span className="font-semibold text-charcoal-700">{formatCLP(kg * source.pricePerKg)}</span></>}
                </p>
              )}
              <input value={r.notes} onChange={(e) => patch(r.key, { notes: e.target.value })} placeholder="Notas del trozo — al vacío, sin piel…" aria-label="Notas del trozo" className="field mt-2.5 h-10 text-sm" />
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => onRows([...rows, emptyTrozo()])} className="mt-2 text-xs underline text-charcoal-500">+ Trozo de otro peso</button>
    </div>
  );
}
