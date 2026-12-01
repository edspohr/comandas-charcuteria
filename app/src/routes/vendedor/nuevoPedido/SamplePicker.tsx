import { Backdrop, SHEET_PANEL } from '@/components/ui/Sheet';
import { useState } from 'react';
import Button from '@/components/ui/Button';
import { availableFor } from '@/data/stock';
import { type DraftLine } from '@/data/orders';
import { formatQty } from '@/lib/format';
import { SAMPLE_DEFAULT_GRAMS, SAMPLE_GRAM_OPTIONS, sampleLine, sampleSourceFor } from '@/domain/samples';
import { type Product, type StockDoc } from '@/domain/types';
import { fold } from '@/lib/text';

// Hoja para agregar una muestra al pedido.

// "+ Muestra": product + size. Comes out of the product's bulk format (or one
// unit of its smallest format when it has no bulk).
export function SamplePicker({ products, stock, onAdd, onClose }: { products: Product[]; stock: Map<string, StockDoc>; onAdd: (l: DraftLine) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [productId, setProductId] = useState<string | null>(null);
  const [grams, setGrams] = useState(SAMPLE_DEFAULT_GRAMS);
  const [notes, setNotes] = useState('');
  const norm = fold;
  const candidates = products.filter((p) => sampleSourceFor(p) && (!q || norm(`${p.name} ${(p.aliases ?? []).join(' ')} ${p.formats.map(f => f.label).join(' ')}`).includes(norm(q)))).slice(0, 30);
  const product = products.find((p) => p.id === productId);
  const src = product ? sampleSourceFor(product) : null;
  const line = product ? sampleLine(product, grams, notes.trim() || undefined) : null;
  const av = product && src ? availableFor(stock, product.id, src.format.formatId) : 0;
  return (
    <Backdrop onClose={onClose}>
      <div className={`max-w-md ${SHEET_PANEL}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="eyebrow">Sin cargo</p>
            <h3 className="font-semibold text-charcoal-900 tracking-display uppercase mt-0.5">Agregar muestra</h3>
          </div>
          <button onClick={onClose} className="text-charcoal-300 hover:text-charcoal-700 text-xl w-8 h-8 flex items-center justify-center" aria-label="Cerrar">×</button>
        </div>
        {!product ? (
          <>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto…" className="field h-10 text-sm mb-3" />
            <div className="flex flex-wrap gap-1.5">
              {candidates.map((p) => (
                <button key={p.id} onClick={() => setProductId(p.id)} className="rounded-md border border-charcoal-200 bg-white px-3 py-1.5 text-sm text-charcoal-700 hover:border-charcoal-300">{p.name}</button>
              ))}
              {candidates.length === 0 && <p className="text-xs text-charcoal-300">Sin productos que coincidan.</p>}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-charcoal-900">{product.name}</p>
              <button onClick={() => setProductId(null)} className="text-[11px] uppercase tracking-display text-charcoal-500 underline">Cambiar</button>
            </div>
            {src?.byWeight ? (
              <div>
                <p className="eyebrow mb-1.5">Tamaño</p>
                <div className="flex flex-wrap gap-1.5 items-center">
                  {SAMPLE_GRAM_OPTIONS.map((g) => (
                    <button key={g} onClick={() => setGrams(g)} className={'rounded-md border px-3 py-1.5 text-sm ' + (grams === g ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-700')}>{g} g</button>
                  ))}
                  <input type="number" min={10} max={1000} step={10} value={grams} onChange={(e) => setGrams(Math.max(10, Math.min(1000, Number(e.target.value) || SAMPLE_DEFAULT_GRAMS)))} className="field h-9 w-24 text-sm" aria-label="Gramos" />
                </div>
                <p className="text-xs text-charcoal-500 mt-2">Sale de {src.format.label.toLowerCase()} · disponible {formatQty(av, 'kg')}{av < grams / 1000 ? ' — sin stock: despacho decide al armar' : ''}</p>
              </div>
            ) : (
              <p className="text-sm text-charcoal-700">Este producto no tiene granel: la muestra es <strong>1 × {src?.format.label}</strong>. Disponible {formatQty(av, src?.format.unit ?? 'unidad')}.</p>
            )}
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nota para despacho — laminado fino, para el chef…" className="field h-10 text-sm" />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose} className="flex-1">Cancelar</Button>
              <Button onClick={() => line && onAdd(line)} disabled={!line} className="flex-1">Agregar muestra</Button>
            </div>
          </div>
        )}
      </div>
    </Backdrop>
  );
}
