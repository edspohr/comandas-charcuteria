import { sortFormats } from '@/domain/bulkFormats';
import { Backdrop, SHEET_ACTIONS, SHEET_PANEL } from '@/components/ui/Sheet';
import { useState } from 'react';
import Button from '@/components/ui/Button';
import SemaphoreBadge from '@/components/ui/SemaphoreBadge';
import Stepper from '@/components/ui/Stepper';
import { availableFor, availableUnits, semaphore } from '@/data/stock';
import { type DraftLine } from '@/data/orders';
import { formatQty } from '@/lib/format';
import { computeLineSubtotal, formatCLP, unitPriceLabel } from '@/lib/pricing';
import { type Product, type ProductFormat, type StockDoc } from '@/domain/types';
import { type FormatPick, type TrozoPick } from '@/domain/orderDraft';
import { readTrozoRows, TrozoRows, trozoRowsFrom } from '@/components/orders/TrozoRows';
import { envelopeFormatFor } from '@/domain/envelopes';

// Hoja para elegir formato y cantidad de un producto (incluye el granel por kg).

export function FormatPicker({
  product, stock, existing, onCommit, onClose, preferred, envelope, existingEnvelopes = [],
}: {
  product: Product;
  stock: Map<string, StockDoc>;
  existing: DraftLine[];
  // Tablas charcuteras: el producto «Sobre» y sus líneas ya en el pedido.
  envelope?: Product;
  existingEnvelopes?: DraftLine[];
  preferred?: { formatId: string; date: number };
  // Todos los formatos tocados, de una vez (no uno por uno).
  onCommit: (picks: FormatPick[], trozos: TrozoPick[], envelopePicks?: FormatPick[]) => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState<Record<string, { qty: number; notes: string }>>(() => {
    const initial: Record<string, { qty: number; notes: string }> = {};
    for (const l of existing) if (!l.trozoGrams) initial[l.formatId] = { qty: l.qty, notes: l.notes ?? '' };
    return initial;
  });
  const [trozos, setTrozos] = useState(() => trozoRowsFrom(existing));
  const [error, setError] = useState<string | null>(null);

  // Sobres: uno por tabla por defecto, del mismo tamaño; se puede ajustar.
  const [withEnvelope, setWithEnvelope] = useState(existingEnvelopes.length > 0);
  const [envQty, setEnvQty] = useState<Record<string, number>>(() => Object.fromEntries(existingEnvelopes.map((l) => [l.formatId, l.qty])));
  const envNeeds = new Map<string, { format: ProductFormat; tablas: number }>();
  if (envelope) {
    for (const fmt of product.formats) {
      const qty = pending[fmt.formatId]?.qty ?? 0;
      const ef = qty > 0 ? envelopeFormatFor(fmt, envelope) : null;
      if (ef) envNeeds.set(ef.formatId, { format: ef, tablas: (envNeeds.get(ef.formatId)?.tablas ?? 0) + qty });
    }
  }

  function commit() {
    const cut = readTrozoRows(trozos);
    if (cut.error) { setError(cut.error); return; }
    const picks: FormatPick[] = [];
    for (const fmt of product.formats) {
      const p = pending[fmt.formatId];
      if (p) picks.push({ format: fmt, qty: p.qty, notes: p.notes || undefined });
    }
    const envelopePicks = envelope
      ? envelope.formats.map((f) => ({ format: f, qty: withEnvelope ? (envQty[f.formatId] ?? envNeeds.get(f.formatId)?.tablas ?? 0) : 0 }))
      : undefined;
    onCommit(picks, cut.picks, envelopePicks);
    onClose();
  }

  return (
    <Backdrop onClose={onClose}>
      <div className={`max-w-md ${SHEET_PANEL}`} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-3">
        <div>
          <p className="eyebrow">Formatos</p>
          <h3 className="font-semibold text-charcoal-900 tracking-display uppercase mt-0.5">{product.name}</h3>
        </div>
        <button onClick={onClose} className="text-charcoal-300 hover:text-charcoal-700 text-xl w-8 h-8 flex items-center justify-center" aria-label="Cerrar">×</button>
      </div>
      <ul className="space-y-4">
        {sortFormats(product.formats, preferred?.formatId).map((fmt) => {
          const av = availableUnits(stock, product.id, fmt.formatId, fmt.unit);
          const inKg = stock.get(`${product.id}__${fmt.formatId}`)?.kgPerUnit ? ` (${formatQty(availableFor(stock, product.id, fmt.formatId), 'kg')})` : '';
          const current = pending[fmt.formatId] ?? { qty: 0, notes: '' };
          const sem = semaphore(av, current.qty || 1);
          return (
            <li key={fmt.formatId} className="border-t border-charcoal-100 pt-4 first:border-none first:pt-0">
              <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                <div className="min-w-0">
                  <span className="font-medium text-charcoal-700">{fmt.label}</span>
                  {fmt.formatId === preferred?.formatId && <span className="block text-xs text-emerald-700">Último formato pedido por este cliente · {new Date(preferred.date).toLocaleDateString('es-CL')}</span>}
                  {unitPriceLabel(fmt) && (
                    <span className="ml-2 text-[11px] uppercase tracking-display text-charcoal-500">
                      {fmt.derived ? `~${unitPriceLabel(fmt)} ref.` : unitPriceLabel(fmt)}
                    </span>
                  )}
                  {fmt.derived && <span className="block text-[11px] text-charcoal-500">Por peso, laminado o según la nota. Se produce a pedido.</span>}
                </div>
                <SemaphoreBadge level={sem} note={`Disponible ${formatQty(av, fmt.unit)}${inKg}`} />
              </div>
              <Stepper
                value={current.qty}
                onChange={(qty) => setPending((s) => ({ ...s, [fmt.formatId]: { ...current, qty } }))}
                step={fmt.unit === 'kg' ? 0.5 : 1}
                decimals={fmt.unit === 'kg' ? 2 : 0}
                quick={fmt.unit === 'kg' ? [0.5, 1, 2, 5] : [1, 5, 10]}
              />
              {current.qty > 0 && computeLineSubtotal(fmt, current.qty) != null && (
                <p className="mt-2 text-xs text-charcoal-500">
                  Subtotal · <span className="font-semibold text-charcoal-700">{formatCLP(computeLineSubtotal(fmt, current.qty))}</span>
                </p>
              )}
              <input
                value={current.notes}
                onChange={(e) => setPending((s) => ({ ...s, [fmt.formatId]: { ...current, notes: e.target.value } }))}
                placeholder="Notas — laminado fino, sin jugo…"
                className="field mt-2.5 h-10 text-sm"
              />
            </li>
          );
        })}
      </ul>
      <TrozoRows product={product} rows={trozos} onRows={(r) => { setTrozos(r); setError(null); }} />
      {envelope && (envNeeds.size > 0 || existingEnvelopes.length > 0) && (
        <div className="mt-4 rounded-md border border-brass-300 bg-brass-50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-charcoal-900">
            <input type="checkbox" className="w-5 h-5" checked={withEnvelope} onChange={(e) => setWithEnvelope(e.target.checked)} />
            Con sobre de presentación
          </label>
          <p className="text-[11px] text-charcoal-500 mt-0.5">Un sobre por tabla, se cobra aparte. Desmarque si el cliente la compra sin sobre.</p>
          {withEnvelope && [...envelope.formats].filter((f) => envNeeds.has(f.formatId) || envQty[f.formatId]).map((f) => (
            <div key={f.formatId} className="mt-2.5">
              <p className="text-xs text-charcoal-700 mb-1">Sobre {f.label}{f.priceCLP ? ` · ${formatCLP(f.priceCLP)} c/u` : ''}</p>
              <Stepper value={envQty[f.formatId] ?? envNeeds.get(f.formatId)?.tablas ?? 0} onChange={(qty) => setEnvQty((s) => ({ ...s, [f.formatId]: qty }))} step={1} decimals={0} quick={[1, 5, 10]} />
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <div className={SHEET_ACTIONS}>
        <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
        <Button onClick={commit} className="flex-1">Agregar</Button>
      </div>
      </div>
    </Backdrop>
  );
}
