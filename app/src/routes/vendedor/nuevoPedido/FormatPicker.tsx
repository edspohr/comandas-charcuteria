import { sortFormats } from '@/domain/bulkFormats';
import { Backdrop, SHEET_ACTIONS, SHEET_PANEL } from '@/components/ui/Sheet';
import { useState } from 'react';
import Button from '@/components/ui/Button';
import SemaphoreBadge from '@/components/ui/SemaphoreBadge';
import Stepper from '@/components/ui/Stepper';
import { availableFor, semaphore } from '@/data/stock';
import { type DraftLine } from '@/data/orders';
import { formatQty } from '@/lib/format';
import { computeLineSubtotal, formatCLP, unitPriceLabel } from '@/lib/pricing';
import { type Product, type StockDoc } from '@/domain/types';
import { type FormatPick } from '@/domain/orderDraft';

// Hoja para elegir formato y cantidad de un producto (incluye el granel por kg).

export function FormatPicker({
  product, stock, existing, onCommit, onClose, preferred,
}: {
  product: Product;
  stock: Map<string, StockDoc>;
  existing: DraftLine[];
  preferred?: { formatId: string; date: number };
  // Todos los formatos tocados, de una vez (no uno por uno).
  onCommit: (picks: FormatPick[]) => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState<Record<string, { qty: number; notes: string }>>(() => {
    const initial: Record<string, { qty: number; notes: string }> = {};
    for (const l of existing) initial[l.formatId] = { qty: l.qty, notes: l.notes ?? '' };
    return initial;
  });

  function commit() {
    const picks: FormatPick[] = [];
    for (const fmt of product.formats) {
      const p = pending[fmt.formatId];
      if (p) picks.push({ format: fmt, qty: p.qty, notes: p.notes || undefined });
    }
    onCommit(picks);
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
          const av = availableFor(stock, product.id, fmt.formatId);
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
                  {fmt.derived && <span className="block text-[11px] text-charcoal-500">Por peso, laminado o trozo según la nota. Se produce a pedido.</span>}
                </div>
                <SemaphoreBadge level={sem} note={`Disponible ${formatQty(av, fmt.unit)}`} />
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
      <div className={SHEET_ACTIONS}>
        <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
        <Button onClick={commit} className="flex-1">Agregar</Button>
      </div>
      </div>
    </Backdrop>
  );
}
