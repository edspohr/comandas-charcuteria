import { usualFormats } from '@/domain/usualFormats';
import { sortFormats } from '@/domain/bulkFormats';
import { withDraftFormats } from '@/domain/orderDraft';
import { stockForSource, type StockSource } from '@/domain/stockSource';
import { Backdrop, SHEET_ACTIONS, SHEET_PANEL } from '@/components/ui/Sheet';
import { Icon } from '@/components/ui/Icon';

const normText = (x: string) => x.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
import { confirmPin } from '@/data/pin';
import NewOrderTabs from '@/components/orders/NewOrderTabs';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Button from '@/components/ui/Button';
import NuevoClienteDialog from '@/components/clients/NuevoClienteDialog';
import SemaphoreBadge from '@/components/ui/SemaphoreBadge';
import Stepper from '@/components/ui/Stepper';
import SampleTag from '@/components/orders/SampleTag';
import { useCurrentUser } from '@/data/auth';
import { useClients, searchClients, useClientOrders } from '@/data/clients';
import { clientAltName } from '@/domain/parse/client';
import { useProducts } from '@/data/products';
import { useAllStock, availableFor, semaphore } from '@/data/stock';
import { createOrder, useLastOrderForClient, type DraftLine } from '@/data/orders';
import { useSettings } from '@/data/settings';
import { useClientOpportunities, useOpportunity } from '@/data/opportunities';
import { isOpen } from '@/domain/opportunities';
import { can } from '@/domain/permissions';
import { clearDraft, loadDraft, saveDraft } from '@/lib/draft';
import { defaultRequestedDate, minRequestedDate } from '@/domain/cutoff';
import { formatDateLong, formatDateShort, formatQty } from '@/lib/format';
import { describeFirestoreError } from '@/lib/errors';
import { commercialCategory, categoryLabel, categoryOrder } from '@/domain/categories';
import { computeLineSubtotal, formatCLP, unitPriceLabel } from '@/lib/pricing';
import { formatWindow, parseWindow, windowFilled } from '@/domain/delivery';
import { autoReasons, EXCEPTION_KINDS, type ExceptionKind } from '@/domain/exceptions';
import { SAMPLE_DEFAULT_GRAMS, SAMPLE_GRAM_OPTIONS, lineKey, sampleLabel, sampleLine, sampleSourceFor, sellerSamplesClient } from '@/domain/samples';
import { isSellable, type Client, type Product, type ProductFormat, type StockDoc } from '@/domain/types';

interface Draft {
  stockSource?: StockSource;
  clientId: string | null;
  lines: DraftLine[];
  requestedDate: string;
  deliveryMode: 'retiro' | 'despacho';
  deliveryAddress: string;
  receivingHours: string;
  // Horario de entrega (obligatorio) y nombre de fantasía (opcional). Pueden
  // faltar en borradores guardados antes de la 1.0.
  deliveryFrom?: string;
  deliveryTo?: string;
  deliveryNote?: string;
  fantasyName?: string;
  // Condición especial (pide aprobación de super administración).
  exceptionOn?: boolean;
  exceptionKinds?: ExceptionKind[];
  exceptionNote?: string;
  // Oportunidad comercial a la que pertenece (muestras o venta).
  opportunityId?: string;
  step: number;
}

function emptyDraft(cutoffHour: number): Draft {
  return {
    clientId: null,
    lines: [],
    requestedDate: defaultRequestedDate(cutoffHour),
    deliveryMode: 'despacho',
    deliveryAddress: '',
    receivingHours: '',
    step: 1,
  };
}

export default function NuevoPedido() {
  const { current } = useCurrentUser();
  const navigate = useNavigate();
  const uid = current!.appUser.uid;
  const { settings } = useSettings();

  const [draft, setDraft] = useState<Draft>(() => {
    const loaded = loadDraft<Draft>(uid);
    if (!loaded) return emptyDraft(settings.cutoffHour);
    // Drafts persisted from a previous day would open with a requestedDate
    // that's now in the past; snap it forward to the current default.
    const min = minRequestedDate();
    if (loaded.requestedDate < min) {
      return { ...loaded, requestedDate: defaultRequestedDate(settings.cutoffHour) };
    }
    return loaded;
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { clients: allClients } = useClients();
  // Tienda solo pide reposición para la tienda propia: el cliente viene dado.
  const isTienda = current!.appUser.role === 'tienda';
  const clients = useMemo(() => (isTienda ? allClients.filter((c) => c.isInternalShop) : allClients), [allClients, isTienda]);
  useEffect(() => {
    if (!isTienda || draft.clientId || clients.length === 0) return;
    setDraft((d) => ({ ...d, clientId: clients[0].id, stockSource: 'fabrica', deliveryMode: 'despacho', step: Math.max(d.step, 2) }));
  }, [isTienda, clients, draft.clientId]);
  const { products } = useProducts();
  useEffect(() => {
    setDraft(d => {
      const lines = withDraftFormats(d.lines, products);
      return lines === d.lines ? d : { ...d, lines };
    });
  }, [products, draft.lines]);
  const { stock: allStock } = useAllStock();
  const stock = useMemo(() => stockForSource(allStock, draft.stockSource), [allStock, draft.stockSource]);
  // Muestras a nombre del vendedor (sin cliente): un cliente virtual propio.
  const canSelfSamples = can(current!.appUser.role, 'order.create') && !isTienda;
  const selfClient = useMemo(() => sellerSamplesClient(uid, current!.appUser.displayName), [uid, current]);
  const isSelfSamples = draft.clientId === selfClient.id;
  const client = useMemo(
    () => (isSelfSamples ? selfClient : clients.find((c) => c.id === draft.clientId) ?? null),
    [clients, draft.clientId, isSelfSamples, selfClient],
  );
  const lastOrder = useLastOrderForClient(uid, draft.clientId);
  const clientHistory = useClientOrders(draft.clientId);
  const preferred = useMemo(() => usualFormats(clientHistory.orders, products), [clientHistory.orders, products]);
  // Habituales del cliente: lo que más pide, primero (acceso de un toque).
  const habitual = useMemo(() => {
    const times = new Map<string, number>();
    for (const o of clientHistory.orders) {
      if (o.deleted || o.status === 'anulado') continue;
      for (const id of new Set(o.lines.filter((l) => !l.sample).map((l) => l.productId))) times.set(id, (times.get(id) ?? 0) + 1);
    }
    return [...times.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }, [clientHistory.orders]);

  // «Muestras o pedido» desde una oportunidad: trae el cliente y la liga.
  const [params, setParams] = useSearchParams();
  const fromOpp = useOpportunity(params.get('oportunidad'));
  useEffect(() => {
    if (!fromOpp) return;
    setDraft((d) => (d.opportunityId === fromOpp.id ? d : { ...emptyDraft(settings.cutoffHour), clientId: fromOpp.clientId, opportunityId: fromOpp.id, step: 2 }));
    setParams((p) => { p.delete('oportunidad'); return p; }, { replace: true });
  }, [fromOpp, settings.cutoffHour, setParams]);
  const role = current!.appUser.role;
  const manageAllOpps = can(role, 'opportunity.manageAll');
  const clientOpps = useClientOpportunities(can(role, 'opportunity.manageOwn') ? draft.clientId : null, manageAllOpps ? { all: true } : { ownerUid: uid });
  const openOpps = useMemo(() => clientOpps.filter((o) => isOpen(o) && o.ownerUid && (manageAllOpps || o.ownerUid === uid)), [clientOpps, manageAllOpps, uid]);
  const linkedOpp = clientOpps.find((o) => o.id === draft.opportunityId) ?? null;

  useEffect(() => { saveDraft(uid, draft); }, [draft, uid]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }
  function goto(step: number) { update('step', step); window.scrollTo(0, 0); }

  async function submit() {
    if (!client) return;
    const window = { from: draft.deliveryFrom ?? '', to: draft.deliveryTo ?? '', note: draft.deliveryNote };
    if (!windowFilled(window)) { setError('Indique el horario de entrega: una hora o una nota (por ejemplo «en la mañana»).'); goto(3); return; }
    if (isSelfSamples && (draft.lines.length === 0 || draft.lines.some((l) => !l.sample))) { setError('Las muestras a su nombre solo llevan muestras: agréguelas con «+ Muestra» y quite los productos para vender.'); goto(2); return; }
    if (draft.exceptionOn && !draft.exceptionNote?.trim()) { setError('Describa la condición especial para que Ciro pueda aprobarla.'); return; }
    setSubmitting(true);
    setError(null);
    try {
      await confirmPin('crear_pedido', `${isTienda ? 'Enviar reposición' : 'Enviar pedido'} · ${client.fantasyName ?? client.name}`);
      const res = await createOrder(uid, {
        stockSource: draft.stockSource ?? 'fabrica',
        client,
        lines: draft.lines,
        requestedDate: draft.requestedDate,
        deliveryMode: draft.deliveryMode,
        deliveryAddress: draft.deliveryAddress || client.address,
        receivingHours: draft.receivingHours || client.receivingHours,
        deliveryWindow: window,
        fantasyName: draft.fantasyName?.trim() || undefined,
        ...(draft.exceptionOn && draft.exceptionNote?.trim() ? { exception: { kinds: draft.exceptionKinds ?? [], note: draft.exceptionNote.trim() } } : {}),
        source: 'app',
        ...(draft.opportunityId && linkedOpp ? { opportunityId: draft.opportunityId } : {}),
      });
      clearDraft(uid);
      navigate('/tablero', {
        state: { justCreated: res.orderId, status: res.status, parcialLines: res.parcialLines, awaitingApproval: res.awaitingApproval },
      });
    } catch (e: unknown) {
      setError(describeFirestoreError(e));
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto">
      <header className="mb-4 flex items-end justify-between">
        <h1 className="text-2xl font-semibold text-charcoal-900 tracking-display uppercase">{isTienda ? 'Pedir reposición' : 'Nuevo pedido'}</h1>
        <button
          onClick={() => { if (confirm('¿Descartar borrador?')) { clearDraft(uid); setDraft(emptyDraft(settings.cutoffHour)); } }}
          className="text-[11px] uppercase tracking-display text-charcoal-300 hover:text-charcoal-700"
        >
          Descartar
        </button>
      </header>

      {!isTienda && <NewOrderTabs active="manual" />}

      <Steps current={draft.step} onGo={goto} />

      {linkedOpp && (
        <div className="mb-4 rounded-md border border-brass-300 bg-brass-50 px-3.5 py-2.5 text-sm text-brass-700 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p>Oportunidad · <span className="font-semibold">{linkedOpp.title}</span></p>
            {linkedOpp.productsOfInterest.length > 0 && <p className="text-xs mt-0.5">Productos de interés: {linkedOpp.productsOfInterest.join(' · ')}. Para muestras use «+ Muestra».</p>}
          </div>
          <button onClick={() => update('opportunityId', undefined)} className="text-xs underline shrink-0">Quitar</button>
        </div>
      )}

      {draft.step > 1 && client && (
        <button onClick={() => goto(1)} className="mb-4 w-full card px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
          <span className="min-w-0 text-sm text-charcoal-500 truncate">Cliente · <span className="font-semibold text-charcoal-900">{client.fantasyName ?? client.name}</span></span>
          <span className="text-xs underline text-charcoal-500 shrink-0">Cambiar</span>
        </button>
      )}

      {draft.step === 1 && (
        <StepCliente
          clients={clients}
          uid={uid}
          selectedId={draft.clientId}
          onSelect={(c) => {
            // A different client brings its own usual window and fantasy name.
            if (c.id !== draft.clientId) setDraft((d) => ({ ...d, deliveryFrom: undefined, deliveryTo: undefined, deliveryNote: undefined, fantasyName: undefined, opportunityId: undefined }));
            if (c.isInternalShop) update('stockSource', 'fabrica');
            update('clientId', c.id); update('deliveryMode', c.deliveryMode); goto(2);
          }}
          onRepeat={() => {
            if (!lastOrder) return;
            update('lines', lastOrder.lines.filter((l) => !l.sample).map((l) => ({
              productId: l.productId, productName: l.productName,
              formatId: l.formatId, formatLabel: l.formatLabel,
              unit: l.unit, qty: l.qty, notes: l.notes,
            })));
            goto(2);
          }}
          canRepeat={!!lastOrder}
          onSelfSamples={canSelfSamples ? () => {
            if (draft.clientId !== selfClient.id) setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.sample), deliveryFrom: undefined, deliveryTo: undefined, deliveryNote: undefined, fantasyName: undefined, opportunityId: undefined }));
            update('clientId', selfClient.id); update('deliveryMode', 'retiro'); goto(2);
          } : undefined}
        />
      )}

      {draft.step === 2 && isSelfSamples && (
        <p className="card p-3 mb-3 text-xs text-charcoal-700 border-brass-300 bg-brass-50">
          <strong>Muestras a su nombre.</strong> Agréguelas con «+ Muestra». Salen del stock como consumo interno y quedan a su cargo; después las cruza con sus clientes y oportunidades.
        </p>
      )}

      {draft.step === 2 && client && !client.isInternalShop && (
        <label className="block mb-4"><span className="eyebrow block mb-1">Stock de origen</span>
          <select className="field" value={draft.stockSource ?? 'fabrica'} onChange={e => update('stockSource', e.target.value as StockSource)}>
            <option value="fabrica">Fábrica</option><option value="tienda">Tienda</option>
          </select>
          <span className="text-xs text-charcoal-500">El pedido reserva en esta sucursal. Facture desde la misma sucursal en Bsale.</span>
        </label>
      )}
      {draft.step === 2 && client && (
        <StepProductos
          products={products}
          stock={stock}
          lines={draft.lines}
          onLines={(lines) => update('lines', lines)}
          onNext={() => goto(3)}
          onBack={() => goto(1)}
          preferred={preferred}
          habitual={habitual}
          lastOrder={lastOrder}
          onRepeat={lastOrder ? () => {
            update('lines', lastOrder.lines.filter((l) => !l.sample).map((l) => ({
              productId: l.productId, productName: l.productName,
              formatId: l.formatId, formatLabel: l.formatLabel,
              unit: l.unit, qty: l.qty, notes: l.notes,
            })));
          } : undefined}
        />
      )}

      {draft.step === 3 && client && (
        <StepEntrega
          client={client}
          draft={draft}
          onUpdate={update}
          onNext={() => goto(4)}
          onBack={() => goto(2)}
        />
      )}

      {draft.step === 4 && client && (
        <StepConfirmar
          client={client}
          draft={draft}
          openOpps={openOpps}
          stock={stock}
          submitting={submitting}
          error={error}
          onUpdate={update}
          onBack={() => goto(3)}
          onSubmit={submit}
        />
      )}
    </div>
  );
}

// ---------- Stepper header ----------

const STEP_LABELS = ['Cliente', 'Productos', 'Entrega', 'Confirmar'];

function Steps({ current, onGo }: { current: number; onGo: (n: number) => void }) {
  return (
    <ol className="flex items-center gap-2 sm:gap-3 mb-5 sm:mb-8">
      {STEP_LABELS.map((label, i) => {
        const n = i + 1;
        const active = current === n;
        const done = current > n;
        return (
          <li key={label} className="flex-1 min-w-0">
            <button
              onClick={() => onGo(n)}
              disabled={n > current}
              className="w-full text-left group disabled:cursor-not-allowed"
            >
              <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-3">
                <span
                  className={
                    'shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border transition ' +
                    (active
                      ? 'bg-charcoal-900 border-charcoal-900 text-cream-50'
                      : done
                        ? 'bg-brass-500 border-brass-500 text-cream-50'
                        : 'bg-white border-charcoal-200 text-charcoal-300')
                  }
                >
                  {String(n).padStart(2, '0')}
                </span>
                <span
                  className={
                    'text-[10px] sm:text-[11px] uppercase tracking-display font-medium truncate ' +
                    (active ? 'text-charcoal-900' : done ? 'text-brass-600' : 'text-charcoal-300')
                  }
                >
                  {label}
                </span>
              </div>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- Step 1: Cliente ----------

function StepCliente({
  clients, uid, selectedId, onSelect, onRepeat, canRepeat, onSelfSamples,
}: {
  clients: Client[];
  uid: string;
  selectedId: string | null;
  onSelect: (c: Client) => void;
  onRepeat: () => void;
  canRepeat: boolean;
  onSelfSamples?: () => void;
}) {
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  // Sin búsqueda, su cartera primero. Al buscar manda el parecido con lo
  // escrito; la cartera solo desempata.
  const results = useMemo(() => {
    const r = searchClients(clients, q);
    if (!q.trim()) return [...r.filter((c) => c.ownerUid === uid), ...r.filter((c) => c.ownerUid !== uid)];
    return r;
  }, [clients, q, uid]);

  return (
    <section className="space-y-4">
      <div>
        <label className="eyebrow block mb-1.5">Buscar cliente <span className="normal-case tracking-normal font-normal text-charcoal-300">· datos desde Bsale</span></label>
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nombre, fantasía o RUT"
          className="field h-12 text-base"
        />
      </div>

      {onSelfSamples && !q.trim() && (
        <button type="button" onClick={onSelfSamples} className="w-full card px-3.5 py-3 text-left border-brass-300 hover:border-brass-500">
          <span className="block text-sm font-semibold text-charcoal-900">Muestras a mi nombre <SampleTag /></span>
          <span className="block text-xs text-charcoal-500 mt-0.5">Sin cliente: para llevarlas a prospección. Quedan a su cargo y se cruzan después con sus clientes.</span>
        </button>
      )}

      {canRepeat && selectedId && (
        <Button variant="secondary" size="md" onClick={onRepeat} className="w-full">
          Repetir último pedido de este cliente
        </Button>
      )}

      {results.length === 0 ? (
        <div className="card p-5 text-center">
          <p className="text-sm text-charcoal-500 mb-3">No hay clientes que coincidan con «{q}».</p>
          <Button onClick={() => setCreating(true)} className="w-full">+ Crear cliente «{q.trim()}»</Button>
        </div>
      ) : (
        <button onClick={() => setCreating(true)} className="w-full text-left rounded-md border border-dashed border-charcoal-200 px-3.5 py-2.5 text-xs uppercase tracking-display text-charcoal-500 hover:border-brass-500 hover:text-charcoal-900">
          + Cliente nuevo
        </button>
      )}

      {creating && (
        <NuevoClienteDialog
          uid={uid}
          initial={{ fantasyName: q.trim() || undefined }}
          onClose={() => setCreating(false)}
          onCreated={(c) => { setCreating(false); onSelect(c); }}
        />
      )}

      <ul className="space-y-1.5">
        {results.map((c) => (
          <li key={c.id}>
            <button
              onClick={() => onSelect(c)}
              aria-label={`Elegir cliente ${c.fantasyName ?? c.name}`}
              className={
                'w-full text-left card p-3.5 transition hover:border-brass-500 hover:shadow-lift ' +
                (c.id === selectedId ? 'border-brass-500 shadow-lift' : '')
              }
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-charcoal-700">{c.fantasyName ?? c.name}</span>
                {c.ownerUid === uid && (
                  <span className="text-[10px] uppercase tracking-display bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded">Mi cartera</span>
                )}
                {c.isInternalShop && (
                  <span className="text-[10px] uppercase tracking-display bg-charcoal-900 text-cream-50 px-2 py-0.5 rounded">Tienda</span>
                )}
                {!c.invoicingComplete && (
                  <span className="text-[10px] uppercase tracking-display bg-brass-100 text-brass-700 border border-brass-300 px-2 py-0.5 rounded">Facturación incompleta</span>
                )}
              </div>
              {c.contactName && <div className="text-xs text-charcoal-500 mt-0.5">Contacto: {c.contactName}</div>}
              {clientAltName(c) && <div className="text-xs text-charcoal-500 mt-0.5">{clientAltName(c)}</div>}
              <div className="text-xs text-charcoal-300 mt-1">
                {c.rut ?? 'Sin RUT'} · {c.address ?? 'Sin dirección'}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Step 2: Productos ----------

function StepProductos({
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

  function addOrUpdate(product: Product, format: ProductFormat, qty: number, notes?: string) {
    const idx = lines.findIndex((l) => !l.sample && l.productId === product.id && l.formatId === format.formatId);
    if (qty <= 0) {
      if (idx >= 0) onLines(lines.filter((_, i) => i !== idx));
      return;
    }
    const next: DraftLine = {
      productId: product.id, productName: product.name,
      formatId: format.formatId, formatLabel: format.label,
      unit: format.unit, qty, notes,
      format,
    };
    if (idx >= 0) {
      const copy = [...lines]; copy[idx] = next; onLines(copy);
    } else {
      onLines([...lines, next]);
    }
  }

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
          <CatChip active={cat === null} onClick={() => setCat(null)}>Todos</CatChip>
          {categories.map((c) => <CatChip key={c} active={cat === c} onClick={() => setCat(cat === c ? null : c)}>{categoryLabel(c)}</CatChip>)}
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
          onCommit={(fmt, qty, notes) => {
            const prod = active.find((p) => p.id === openProductId)!;
            addOrUpdate(prod, fmt, qty, notes);
          }}
          onClose={() => setOpenProductId(null)}
        />
      )}
    </section>
  );
}

function ProductGrid({ products, lines, openId, onOpen }: { products: Product[]; lines: DraftLine[]; openId: string | null; onOpen: (id: string) => void }) {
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

function ProductChip({ p, lines, open, onOpen, hint }: { p: Product; lines: DraftLine[]; open: boolean; onOpen: (id: string) => void; hint?: string }) {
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

function CatChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={'shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] uppercase tracking-display font-medium border transition ' + (active ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-500 hover:border-charcoal-300')}>
      {children}
    </button>
  );
}

function FormatPicker({
  product, stock, existing, onCommit, onClose, preferred,
}: {
  product: Product;
  stock: Map<string, StockDoc>;
  existing: DraftLine[];
  preferred?: { formatId: string; date: number };
  onCommit: (format: ProductFormat, qty: number, notes?: string) => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState<Record<string, { qty: number; notes: string }>>(() => {
    const initial: Record<string, { qty: number; notes: string }> = {};
    for (const l of existing) initial[l.formatId] = { qty: l.qty, notes: l.notes ?? '' };
    return initial;
  });

  function commit() {
    for (const fmt of product.formats) {
      const p = pending[fmt.formatId];
      if (p) onCommit(fmt, p.qty, p.notes || undefined);
    }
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

// "+ Muestra": product + size. Comes out of the product's bulk format (or one
// unit of its smallest format when it has no bulk).
function SamplePicker({ products, stock, onAdd, onClose }: { products: Product[]; stock: Map<string, StockDoc>; onAdd: (l: DraftLine) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [productId, setProductId] = useState<string | null>(null);
  const [grams, setGrams] = useState(SAMPLE_DEFAULT_GRAMS);
  const [notes, setNotes] = useState('');
  const norm = (x: string) => x.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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

function SelectedLines({ lines, onRemove }: { lines: DraftLine[]; onRemove: (l: DraftLine) => void }) {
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
                <div className="font-semibold text-charcoal-700">{l.sample ? sampleLabel(l) : formatQty(l.qty, l.unit)}</div>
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

// ---------- Step 3: Entrega ----------

const QUICK_WINDOWS: Array<[string, string, string]> = [['09:00', '13:00', 'Mañana 9–13'], ['10:00', '12:00', '10–12'], ['14:00', '18:00', 'Tarde 14–18'], ['09:00', '18:00', 'Todo el día']];

function StepEntrega({
  client, draft, onUpdate, onNext, onBack,
}: {
  client: Client;
  draft: Draft;
  onUpdate: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const [touched, setTouched] = useState(false);
  const valid = windowFilled({ from: draft.deliveryFrom, to: draft.deliveryTo, note: draft.deliveryNote });
  // Prefill: the client's usual window (or what the message/ficha says) and
  // its fantasy name. Only once, when the draft has nothing yet.
  useEffect(() => {
    if (!draft.deliveryFrom && !draft.deliveryTo) {
      const w = client.deliveryWindow ?? parseWindow(draft.receivingHours) ?? parseWindow(client.receivingHours);
      if (w) { onUpdate('deliveryFrom', w.from); onUpdate('deliveryTo', w.to); }
    }
    if (draft.fantasyName === undefined) onUpdate('fantasyName', client.fantasyName ?? '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id]);
  return (
    <section className="space-y-5">
      <div>
        <label className="eyebrow block mb-1.5">Fecha solicitada</label>
        <input
          type="date"
          value={draft.requestedDate}
          min={minRequestedDate()}
          onChange={(e) => onUpdate('requestedDate', e.target.value)}
          className="field"
        />
        <p className="text-xs text-charcoal-300 mt-1.5 first-letter:uppercase">{formatDateLong(draft.requestedDate)}</p>
      </div>

      <div>
        <label className="eyebrow block mb-1.5">Modalidad</label>
        <div className="grid grid-cols-2 gap-2">
          {(['retiro', 'despacho'] as const).map((m) => (
            <button
              key={m}
              onClick={() => onUpdate('deliveryMode', m)}
              className={
                'h-12 rounded-md border text-sm font-medium uppercase tracking-display transition ' +
                (draft.deliveryMode === m
                  ? 'bg-charcoal-900 text-cream-50 border-charcoal-900'
                  : 'bg-white border-charcoal-200 text-charcoal-500 hover:border-charcoal-300')
              }
            >
              {m === 'retiro' ? 'Retiro en tienda' : 'Despacho'}
            </button>
          ))}
        </div>
      </div>

      {draft.deliveryMode === 'despacho' && (
        <div>
          <label className="eyebrow block mb-1.5">Dirección de despacho</label>
          <input
            value={draft.deliveryAddress || client.address || ''}
            onChange={(e) => onUpdate('deliveryAddress', e.target.value)}
            placeholder="Dirección (prefijada del cliente)"
            className="field"
          />
        </div>
      )}

      <div>
        <label className="eyebrow block mb-1.5">Horario de entrega *</label>
        <div className="flex items-center gap-2">
          <input type="time" aria-label="Desde" value={draft.deliveryFrom ?? ''} onChange={(e) => onUpdate('deliveryFrom', e.target.value)} className={'field ' + (touched && !valid ? 'border-red-400' : '')} />
          <span className="text-sm text-charcoal-500">a</span>
          <input type="time" aria-label="Hasta" value={draft.deliveryTo ?? ''} onChange={(e) => onUpdate('deliveryTo', e.target.value)} className={'field ' + (touched && !valid ? 'border-red-400' : '')} />
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {QUICK_WINDOWS.map(([f, t, label]) => (
            <button key={label} type="button" onClick={() => { onUpdate('deliveryFrom', f); onUpdate('deliveryTo', t); }}
              className={'rounded-md border px-2.5 py-1 text-xs ' + (draft.deliveryFrom === f && draft.deliveryTo === t ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-600')}>{label}</button>
          ))}
        </div>
        <input value={draft.deliveryNote ?? ''} onChange={(e) => onUpdate('deliveryNote', e.target.value)} placeholder="O escríbalo: en la mañana, no antes de las 10, tocar timbre…" className="field mt-2 h-10 text-sm" />
        {touched && !valid && <p className="text-xs text-red-700 mt-1">Registre algo del horario: una hora, un rango o una nota.</p>}
        <p className="text-[11px] text-charcoal-300 mt-1">Basta con una hora, un rango o una nota. Un rango completo queda como habitual en la ficha del cliente.</p>
      </div>

      <div>
        <label className="eyebrow block mb-1.5">Nombre de fantasía <span className="normal-case tracking-normal text-charcoal-300">(opcional)</span></label>
        <input value={draft.fantasyName ?? ''} onChange={(e) => onUpdate('fantasyName', e.target.value)} placeholder={`Cómo lo conoce despacho — ${client.name}`} className="field" />
      </div>

      <div className="flex gap-2 pt-2">
        <Button variant="secondary" onClick={onBack} className="flex-1">Volver</Button>
        <Button onClick={() => { setTouched(true); if (valid) onNext(); }} className="flex-1">Siguiente</Button>
      </div>
    </section>
  );
}

// ---------- Step 4: Confirmar ----------

function StepConfirmar({
  client, draft, openOpps, stock, submitting, error, onUpdate, onBack, onSubmit,
}: {
  client: Client;
  draft: Draft;
  openOpps: Array<{ id: string; title: string }>;
  stock: Map<string, StockDoc>;
  submitting: boolean;
  error: string | null;
  onUpdate: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const preview = useMemo(() => draft.lines.map((l) => {
    const av = availableFor(stock, l.productId, l.formatId);
    const subtotalCLP = l.sample ? undefined : l.format ? computeLineSubtotal(l.format, l.qty) : undefined;
    // Samples never go to production: without stock despacho decides.
    return { line: l, available: av, reserved: Math.min(av, l.qty), pending: l.sample ? 0 : Math.max(0, l.qty - av), subtotalCLP };
  }), [draft.lines, stock]);

  const anyPending = preview.some((p) => p.pending > 0);
  const autoExceptions = useMemo(() => autoReasons(draft.lines), [draft.lines]);
  const totalCLP = preview.reduce((s, p) => s + (p.subtotalCLP ?? 0), 0);

  return (
    <section className="space-y-4">
      <div className="card p-4 space-y-2">
        <div>
          <p className="eyebrow">Cliente</p>
          <p className="text-xs text-charcoal-500">Origen del stock: {draft.stockSource === 'tienda' ? 'Tienda' : 'Fábrica'}</p>
          <p className="font-semibold text-charcoal-900 mt-1">{draft.fantasyName?.trim() || client.fantasyName || client.name}</p>
          {(draft.fantasyName?.trim() || client.fantasyName) && client.name !== (draft.fantasyName?.trim() || client.fantasyName) && (
            <p className="text-xs text-charcoal-300 mt-0.5">Razón social: {client.name}</p>
          )}
          <p className="text-xs text-charcoal-300 mt-0.5">{client.rut ?? 'Sin RUT'}</p>
        </div>

        <div className="border-t border-charcoal-100 pt-2">
          <p className="eyebrow">Entrega</p>
          <p className="text-sm text-charcoal-700 mt-1 first-letter:uppercase">
            {formatDateLong(draft.requestedDate)}
          </p>
          <p className="text-xs text-charcoal-500 mt-0.5">
            {draft.deliveryMode === 'retiro'
              ? 'Retiro en tienda'
              : `Despacho · ${draft.deliveryAddress || client.address || 'sin dirección'}`}
          </p>
          {windowFilled({ from: draft.deliveryFrom, to: draft.deliveryTo, note: draft.deliveryNote }) ? (
            <p className="text-xs text-charcoal-700 mt-0.5 font-medium">
              Horario · {formatWindow({ from: draft.deliveryFrom, to: draft.deliveryTo, note: draft.deliveryNote })}
            </p>
          ) : (
            <p className="text-xs text-red-700 mt-0.5">Falta el horario de entrega (paso Entrega).</p>
          )}
        </div>

        {openOpps.length > 0 && (
          <div className="border-t border-charcoal-100 pt-2">
            <label className="eyebrow block">Oportunidad</label>
            <select value={draft.opportunityId ?? ''} onChange={(e) => onUpdate('opportunityId', e.target.value || undefined)} className="field h-9 text-sm w-full mt-1">
              <option value="">No es de una oportunidad</option>
              {openOpps.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          </div>
        )}

        {!client.invoicingComplete && (
          <p className="text-xs text-brass-700 bg-brass-50 border border-brass-300 rounded px-2 py-1.5">
            Datos de facturación incompletos — se creará y quedará marcado.
          </p>
        )}
      </div>

      <div className="card p-4">
        <p className="eyebrow mb-2">Líneas ({preview.length})</p>
        <ul className="divide-y divide-charcoal-100">
          {preview.map((p) => (
            <li key={lineKey(p.line)} className="py-2.5 first:pt-0 last:pb-0 text-sm">
              <div className="flex justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-charcoal-700 truncate font-medium">{p.line.sample && <SampleTag />}{p.line.productName}</div>
                  <div className="text-xs text-charcoal-300 truncate">
                    {p.line.formatLabel}{p.line.notes ? ` · ${p.line.notes}` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold text-charcoal-700">{p.line.sample ? sampleLabel(p.line) : formatQty(p.line.qty, p.line.unit)}</div>
                  {p.line.sample && <div className="text-[11px] text-charcoal-500">sin cargo{p.available < p.line.qty ? ' · sin stock en granel' : ''}</div>}
                  {p.subtotalCLP != null && (
                    <div className="text-[11px] text-charcoal-500">{formatCLP(p.subtotalCLP)}</div>
                  )}
                </div>
              </div>
              {p.pending > 0 && (
                <p className="text-[11px] uppercase tracking-display text-brass-700 mt-1">
                  {formatQty(p.reserved, p.line.unit)} reservado · {formatQty(p.pending, p.line.unit)} a producción
                </p>
              )}
            </li>
          ))}
        </ul>
        {totalCLP > 0 && (
          <div className="mt-3 pt-3 border-t border-charcoal-100 flex items-center justify-between">
            <span className="eyebrow">Total estimado</span>
            <span className="text-lg font-semibold text-charcoal-900 tracking-display">{formatCLP(totalCLP)}</span>
          </div>
        )}
      </div>

      {anyPending && (
        <div className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 p-3 text-sm">
          Alguna línea no tiene stock suficiente. Se enviará lo disponible y el resto queda a producción.
        </div>
      )}

      <div className="card p-4 space-y-3">
        <label className="flex items-start gap-2 text-sm text-charcoal-800">
          <input type="checkbox" className="mt-1 w-4 h-4" checked={!!draft.exceptionOn} onChange={(e) => onUpdate('exceptionOn', e.target.checked)} />
          <span><strong>Condición especial</strong> — precio, formato o corte, pago o entrega fuera de lo habitual. Ciro la aprueba antes de confirmarle al cliente.</span>
        </label>
        {draft.exceptionOn && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {EXCEPTION_KINDS.map(([id, label]) => {
                const on = draft.exceptionKinds?.includes(id) ?? false;
                return <button key={id} type="button" onClick={() => onUpdate('exceptionKinds', on ? (draft.exceptionKinds ?? []).filter((k) => k !== id) : [...(draft.exceptionKinds ?? []), id])}
                  className={'rounded-md border px-2.5 py-1 text-xs ' + (on ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-600')}>{label}</button>;
              })}
            </div>
            <textarea value={draft.exceptionNote ?? ''} onChange={(e) => onUpdate('exceptionNote', e.target.value)} rows={2} placeholder="Qué se le ofreció al cliente: ej. 10% de descuento por volumen, laminado de 1 mm, pago a 30 días…" className="field h-auto py-2 text-sm resize-none" />
          </>
        )}
        {(autoExceptions.length > 0 || (draft.exceptionOn && draft.exceptionNote?.trim())) && (
          <div className="rounded-md bg-brass-50 border border-brass-300 text-brass-700 px-3 py-2 text-xs">
            <p className="font-semibold">Este pedido queda por aprobar: no se confirma al cliente ni se arma hasta que Ciro lo apruebe.</p>
            {autoExceptions.map((r) => <p key={r}>· {r}</p>)}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-3 text-sm">{error}</div>
      )}

      <div className="flex gap-2 pt-2">
        <Button variant="secondary" onClick={onBack} disabled={submitting} className="flex-1">Volver</Button>
        <Button onClick={onSubmit} disabled={submitting} className="flex-1">
          {!submitting && <Icon name="lock" size={16} />}{submitting ? 'Enviando…' : autoExceptions.length || (draft.exceptionOn && draft.exceptionNote?.trim()) ? 'Enviar a aprobación' : 'Enviar pedido'}
        </Button>
      </div>
    </section>
  );
}
