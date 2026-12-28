import { Icon } from '@/components/ui/Icon';
import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import SampleTag from '@/components/orders/SampleTag';
import { type DraftLine } from '@/data/orders';
import { formatDateShort } from '@/lib/format';
import { commercialCategory, categoryLabel, categoryOrder } from '@/domain/categories';
import { computeLineSubtotal, formatCLP } from '@/lib/pricing';
import { SAMPLE_DEFAULT_GRAMS, lineKey, sampleLabel } from '@/domain/samples';
import { lineQty } from '@/domain/trozos';
import { isSellable, type Product, type StockDoc } from '@/domain/types';
import Chip from '@/components/ui/Chip';
import { FormatPicker } from './FormatPicker';
import { applyFormatPicks, applyTrozoPicks } from '@/domain/orderDraft';
import { findEnvelopeProduct, isTablaProduct } from '@/domain/envelopes';
import { SamplePicker } from './SamplePicker';
import { normText } from './draft';

// Paso 2 del pedido nuevo: habituales del cliente, categorías, búsqueda y líneas elegidas.

// ---------- Step 2: Productos ----------

export function StepProductos({
  products, stock, lines, onLines, onNext, onBack, lastOrder, onRepeat, preferred, habitual = [],
}: {
  products: Product[];
  stock: Map<string, StockDoc>;
  lines: DraftLine[];
  onLines: (lines: DraftLine[]) => void;
  onNext: () => void;
  onBack: () => void;
  preferred: Map<string, { formatId: string; date: number }>;
  habitual?: string[];
  lastOrder: import('@/domain/types').Order | null;
  onRepeat?: () => void;
}) {
  const [openProductId, setOpenProductId] = useState<string | null>(null);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const active = useMemo(() => products.filter(isSellable), [products]);
  // Búsqueda por palabras, en cualquier orden («serrano granel», «coppa 100»).
  const tokens = normText(q.trim()).split(/\s+/).filter(Boolean);
  const nq = tokens.join(' ');
  const shown = tokens.length
    ? active.filter((p) => { const hay = normText(`${p.name} ${(p.aliases ?? []).join(' ')} ${p.formats.map(f => f.label).join(' ')}`); return tokens.every((t) => hay.includes(t)); })
    : cat ? active.filter((p) => commercialCategory(p.name, p.category) === cat) : active;
  const categories = useMemo(() => [...new Set(active.map((p) => commercialCategory(p.name, p.category)))].sort((a, b) => categoryOrder(a) - categoryOrder(b)), [active]);
  const habitualProducts = useMemo(() => {
    const byId = new Map(active.map((p) => [p.id, p]));
    return habitual.map((id) => byId.get(id)).filter((p): p is Product => !!p).slice(0, 12);
  }, [habitual, active]);
  const showRepeat = !!(lastOrder && onRepeat && lines.length === 0);
  const envelopeProduct = useMemo(() => findEnvelopeProduct(products), [products]);
  const openProduct = openProductId ? active.find((p) => p.id === openProductId) : undefined;
  const envelope = openProduct && isTablaProduct(openProduct) ? envelopeProduct : undefined;

  return (
    <section className="space-y-5">
      {showRepeat && lastOrder && (
        <button
          type="button"
          onClick={onRepeat}
          className="w-full card p-3 border-brass-300 bg-brass-50 hover:bg-brass-100 text-left"
        >
          <p className="eyebrow">Repetir último pedido</p>
          <p className="text-sm font-semibold text-charcoal-900 mt-0.5">
            <span className="font-mono">{lastOrder.id}</span> · {formatDateShort(lastOrder.requestedDate)} · {lastOrder.lines.length} {lastOrder.lines.length === 1 ? 'línea' : 'líneas'}
          </p>
        </button>
      )}

      <div className="relative">
        <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-charcoal-300" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && shown.length > 0) { e.preventDefault(); setOpenProductId(shown[0].id); } }}
          placeholder="Buscar producto (ej.: jamón, coppa)"
          enterKeyHint="go"
          className="field h-11 pl-9 pr-9 text-base"
          aria-label="Buscar producto"
        />
        {q && <button type="button" onClick={() => setQ('')} className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 text-charcoal-300 hover:text-charcoal-700 text-lg" aria-label="Borrar búsqueda">×</button>}
      </div>

      {!nq && habitualProducts.length > 0 && (
        <div>
          <p className="eyebrow mb-2 px-0.5">Habituales de este cliente</p>
          <div className="flex flex-wrap gap-1.5">
            {habitualProducts.map((p) => <ProductChip key={p.id} p={p} lines={lines} open={openProductId === p.id} onOpen={setOpenProductId} hint={preferred.get(p.id) ? p.formats.find((f) => f.formatId === preferred.get(p.id)!.formatId)?.label : undefined} />)}
          </div>
        </div>
      )}

      {!nq && categories.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5" role="tablist" aria-label="Familias">
          <Chip active={cat === null} onClick={() => setCat(null)}>Todos</Chip>
          {categories.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(cat === c ? null : c)}>{categoryLabel(c)}</Chip>)}
        </div>
      )}

      <ProductGrid products={shown} lines={lines} openId={openProductId} onOpen={setOpenProductId} />
      {nq && shown.length === 0 && <p className="text-sm text-charcoal-300">Sin productos que coincidan con «{q.trim()}».</p>}

      <button type="button" onClick={() => setSampleOpen(true)} className="w-full rounded-md border border-dashed border-brass-300 bg-white px-3 py-2.5 text-sm text-brass-700 hover:bg-brass-50 text-left">
        <span className="font-semibold">+ Muestra</span> <span className="text-charcoal-500">· sin cargo, {SAMPLE_DEFAULT_GRAMS} g por defecto, sale del granel</span>
      </button>

      <SelectedLines lines={lines} onRemove={(l) => onLines(lines.filter((x) => lineKey(x) !== lineKey(l)))} />


      <div className="flex gap-2 pt-2 sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0 bg-cream-50 py-3 border-t border-charcoal-100 z-10">
        <Button variant="secondary" onClick={onBack} className="flex-1">Volver</Button>
        <Button onClick={onNext} disabled={lines.length === 0} className="flex-1">
          Siguiente{lines.length > 0 ? ` · ${lines.length}` : ''}
        </Button>
      </div>

      {sampleOpen && (
        <SamplePicker
          products={active}
          stock={stock}
          onAdd={(line) => { onLines([...lines.filter((x) => lineKey(x) !== lineKey(line)), line]); setSampleOpen(false); }}
          onClose={() => setSampleOpen(false)}
        />
      )}

      {openProductId && (
        <FormatPicker
          product={active.find((p) => p.id === openProductId)!}
          stock={stock}
          preferred={preferred.get(openProductId)}
          existing={lines.filter((l) => !l.sample && l.productId === openProductId)}
          envelope={envelope}
          existingEnvelopes={envelope ? lines.filter((l) => !l.sample && l.productId === envelope.id) : []}
          onCommit={(picks, trozos, envelopePicks) => {
            const prod = active.find((p) => p.id === openProductId)!;
            const next = applyTrozoPicks(applyFormatPicks(lines, prod, picks), prod, trozos);
            onLines(envelope && envelopePicks ? applyFormatPicks(next, envelope, envelopePicks) : next);
          }}
          onClose={() => setOpenProductId(null)}
        />
      )}
    </section>
  );
}

export function ProductGrid({ products, lines, openId, onOpen }: { products: Product[]; lines: DraftLine[]; openId: string | null; onOpen: (id: string) => void }) {
  const byCat = useMemo(() => {
    const m = new Map<string, Product[]>();
    for (const p of products) {
      const category = commercialCategory(p.name, p.category);
      const list = m.get(category) ?? [];
      list.push(p); m.set(category, list);
    }
    // Sort categories by the canonical CATEGORY_LABEL order — the map
    // insertion order would otherwise depend on which product loaded first.
    const entries = [...m.entries()].sort(([a], [b]) => categoryOrder(a) - categoryOrder(b));
    return new Map(entries);
  }, [products]);

  return (
    <div className="space-y-4">
      {[...byCat.entries()].map(([cat, list]) => (
        <div key={cat}>
          <p className="eyebrow mb-2 px-0.5">{categoryLabel(cat)}</p>
          <div className="flex flex-wrap gap-1.5">
            {list.map((p) => <ProductChip key={p.id} p={p} lines={lines} open={openId === p.id} onOpen={onOpen} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProductChip({ p, lines, open, onOpen, hint }: { p: Product; lines: DraftLine[]; open: boolean; onOpen: (id: string) => void; hint?: string }) {
  const n = lines.filter((l) => !l.sample && l.productId === p.id).length;
  return (
    <button
      type="button"
      onClick={() => onOpen(p.id)}
      className={
        'rounded-md border px-3 py-2 text-sm text-left transition min-h-[40px] ' +
        (open
          ? 'bg-charcoal-900 text-cream-50 border-charcoal-900'
          : n
            ? 'bg-brass-50 border-brass-300 text-brass-700'
            : 'bg-white border-charcoal-200 text-charcoal-700 hover:border-charcoal-300')
      }
    >
      {p.name}
      {hint && <span className="block text-[10px] uppercase tracking-display text-charcoal-300">{hint}</span>}
      {n > 0 && <span className="ml-1.5 text-[10px]">✓{n > 1 ? ` ${n}` : ''}</span>}
    </button>
  );
}

export function SelectedLines({ lines, onRemove }: { lines: DraftLine[]; onRemove: (l: DraftLine) => void }) {
  if (lines.length === 0) return null;
  const total = lines.reduce((s, l) => s + (l.format ? (computeLineSubtotal(l.format, l.qty) ?? 0) : 0), 0);
  return (
    <div className="card p-4">
      <p className="eyebrow mb-2">Líneas en este pedido</p>
      <ul className="divide-y divide-charcoal-100">
        {lines.map((l) => {
          const sub = l.format ? computeLineSubtotal(l.format, l.qty) : undefined;
          return (
          <li key={lineKey(l)} className="flex items-center justify-between gap-2 text-sm py-2 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <div className="text-charcoal-700 truncate font-medium">{l.sample && <SampleTag />}{l.productName}</div>
              <div className="text-xs text-charcoal-300 truncate">
                {l.formatLabel}{l.notes ? ` · ${l.notes}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <div className="font-semibold text-charcoal-700">{l.sample ? sampleLabel(l) : lineQty(l, l.qty)}</div>
                {l.sample ? <div className="text-[11px] text-charcoal-500">sin cargo</div> : sub != null && <div className="text-[11px] text-charcoal-500">{formatCLP(sub)}</div>}
              </div>
              <button onClick={() => onRemove(l)} className="text-[11px] uppercase tracking-display text-charcoal-300 hover:text-red-700">Quitar</button>
            </div>
          </li>
          );
        })}
      </ul>
      {total > 0 && (
        <div className="mt-3 pt-3 border-t border-charcoal-100 flex items-center justify-between text-sm">
          <span className="eyebrow">Total estimado</span>
          <span className="font-semibold text-charcoal-900">{formatCLP(total)}</span>
        </div>
      )}
    </div>
  );
}
