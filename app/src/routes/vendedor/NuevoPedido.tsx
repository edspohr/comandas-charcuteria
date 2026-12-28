import { comunaFromAddress } from '@/domain/comunas';
import { useClientBsaleLines } from '@/data/facts';
import { useCatalogMap } from '@/data/catalogMap';
import { usualFormats, usualFromBsale } from '@/domain/usualFormats';
import { withDraftFormats } from '@/domain/orderDraft';
import { stockForSource, type StockSource } from '@/domain/stockSource';
import { confirmPin, PinCancelled } from '@/data/pin';
import { logSendIssue } from '@/data/sendIssues';
import { SendTimeout, SLOW_SEND_MS, withTimeout } from '@/domain/orderSend';
import NewOrderTabs from '@/components/orders/NewOrderTabs';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCurrentUser } from '@/data/auth';
import { useClients, useClientOrders } from '@/data/clients';
import { useProducts } from '@/data/products';
import { useAllStock } from '@/data/stock';
import { createOrder, useLastOrderForClient } from '@/data/orders';
import { useSettings } from '@/data/settings';
import { useClientOpportunities, useOpportunity } from '@/data/opportunities';
import { isOpen } from '@/domain/opportunities';
import { can } from '@/domain/permissions';
import { clearDraft, loadDraft, saveDraft } from '@/lib/draft';
import { defaultRequestedDate, minRequestedDate } from '@/domain/cutoff';
import { describeFirestoreError } from '@/lib/errors';
import { windowFilled } from '@/domain/delivery';
import { sellerSamplesClient } from '@/domain/samples';
import { priceProducts } from '@/lib/pricing';
import PriceListToggle from '@/components/orders/PriceListToggle';
import { StepCliente } from './nuevoPedido/StepCliente';
import { StepConfirmar } from './nuevoPedido/StepConfirmar';
import { StepEntrega } from './nuevoPedido/StepEntrega';
import { StepProductos } from './nuevoPedido/StepProductos';
import { Draft, emptyDraft } from './nuevoPedido/draft';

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

  const { clients } = useClients();
  // Tienda toma pedidos de clientes como un vendedor y además pide reposición
  // para la tienda propia: la tienda aparece como atajo, no como único cliente.
  const isTienda = current!.appUser.role === 'tienda';
  const shopClient = useMemo(() => (isTienda ? clients.find((c) => c.isInternalShop) ?? null : null), [clients, isTienda]);
  const { products: catalogProducts } = useProducts();
  // Catálogo valorizado con la lista del pedido (mayorista o detalle).
  const products = useMemo(() => priceProducts(catalogProducts, draft.priceList), [catalogProducts, draft.priceList]);
  useEffect(() => {
    setDraft(d => {
      const lines = withDraftFormats(d.lines, products);
      return lines === d.lines ? d : { ...d, lines };
    });
  }, [products, draft.lines]);
  const { stock: allStock } = useAllStock();
  const stock = useMemo(() => stockForSource(allStock, draft.stockSource), [allStock, draft.stockSource]);
  // Muestras a nombre del vendedor (sin cliente): un cliente virtual propio.
  const canSelfSamples = can(current!.appUser.role, 'order.create');
  const selfClient = useMemo(() => sellerSamplesClient(uid, current!.appUser.displayName), [uid, current]);
  const isSelfSamples = draft.clientId === selfClient.id;
  const client = useMemo(
    () => (isSelfSamples ? selfClient : clients.find((c) => c.id === draft.clientId) ?? null),
    [clients, draft.clientId, isSelfSamples, selfClient],
  );
  const lastOrder = useLastOrderForClient(uid, draft.clientId);
  const clientHistory = useClientOrders(draft.clientId);
  // Formato habitual: pedidos de Comandas primero; lo que falte, desde las
  // compras del cliente en Bsale (14-12).
  const bsaleBuys = useClientBsaleLines(client?.bsaleClientId);
  const catalogMap = useCatalogMap();
  const fromBsale = useMemo(() => usualFromBsale(bsaleBuys.lines, client?.bsaleClientId, catalogMap, products), [bsaleBuys.lines, client?.bsaleClientId, catalogMap, products]);
  const preferred = useMemo(() => {
    const m = usualFormats(clientHistory.orders, products);
    for (const [pid, v] of fromBsale.formats) if (!m.has(pid)) m.set(pid, v);
    return m;
  }, [clientHistory.orders, products, fromBsale]);
  // Habituales del cliente: lo que más pide, primero (acceso de un toque).
  const habitual = useMemo(() => {
    const times = new Map<string, number>();
    for (const o of clientHistory.orders) {
      if (o.deleted || o.status === 'anulado') continue;
      for (const id of new Set(o.lines.filter((l) => !l.sample).map((l) => l.productId))) times.set(id, (times.get(id) ?? 0) + 1);
    }
    for (const [id, n] of fromBsale.times) times.set(id, (times.get(id) ?? 0) + n);
    return [...times.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }, [clientHistory.orders, fromBsale]);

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
    if (draft.deliveryMode === 'despacho' && (!draft.shippingCarrier || draft.shippingAmount == null)) { setError('Indique quién despacha (equipo interno o LOGIFLEX) y el valor del despacho; si no se cobra, ponga 0.'); goto(3); return; }
    if (draft.exceptionOn && !draft.exceptionNote?.trim()) { setError('Describa la condición especial para que Ciro pueda aprobarla.'); return; }
    setSubmitting(true);
    setError(null);
    // El id del envío queda en el borrador antes de salir: aunque se cierre la
    // app, el reintento es el mismo envío y no crea un segundo pedido.
    const requestId = draft.requestId ?? crypto.randomUUID();
    if (!draft.requestId) { setDraft((d) => ({ ...d, requestId })); saveDraft(uid, { ...draft, requestId }); }
    let stage: 'pin' | 'pedido' = 'pin';
    let startedAt = Date.now();
    try {
      await confirmPin('crear_pedido', `${client.isInternalShop ? 'Enviar reposición' : 'Enviar pedido'} · ${client.fantasyName ?? client.name}`);
      stage = 'pedido';
      startedAt = Date.now();
      const sending = createOrder(uid, {
        requestId,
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
        priceList: draft.priceList ?? 'mayorista',
        ...(draft.deliveryMode === 'despacho' && draft.shippingCarrier && draft.shippingAmount != null ? { shipping: { carrier: draft.shippingCarrier, amountCLP: draft.shippingAmount, ...((draft.shippingComuna ?? comunaFromAddress(draft.deliveryAddress || client.address)) ? { comuna: draft.shippingComuna ?? comunaFromAddress(draft.deliveryAddress || client.address) } : {}) } } : {}),
        ...(draft.opportunityId && linkedOpp ? { opportunityId: draft.opportunityId } : {}),
      });
      const res = await withTimeout(sending).catch((e) => {
        // Si la respuesta llega tarde, se avisa en vez de dejar la duda.
        if (e instanceof SendTimeout) sending.then((r) => setError(`Listo: el pedido quedó grabado como ${r.orderId}. Toque «Enviar» para cerrar este borrador; no se duplica.`), () => undefined);
        throw e;
      });
      const ms = Date.now() - startedAt;
      if (ms > SLOW_SEND_MS) logSendIssue(uid, { stage, outcome: 'lento', ms, requestId });
      clearDraft(uid);
      navigate('/tablero', {
        state: { justCreated: res.orderId, status: res.status, parcialLines: res.parcialLines, awaitingApproval: res.awaitingApproval },
      });
    } catch (e: unknown) {
      if (!(e instanceof PinCancelled)) logSendIssue(uid, { stage, outcome: e instanceof SendTimeout ? 'sin_respuesta' : 'error', ms: Date.now() - startedAt, requestId, error: e });
      setError(describeFirestoreError(e));
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto">
      <header className="mb-4 flex items-end justify-between">
        <h1 className="text-2xl font-semibold text-charcoal-900 tracking-display uppercase">{client?.isInternalShop ? 'Pedir reposición' : 'Nuevo pedido'}</h1>
        <button
          onClick={() => { if (confirm('¿Descartar borrador?')) { clearDraft(uid); setDraft(emptyDraft(settings.cutoffHour)); } }}
          className="text-[11px] uppercase tracking-display text-charcoal-300 hover:text-charcoal-700"
        >
          Descartar
        </button>
      </header>

      <NewOrderTabs active="manual" />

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
              unit: l.unit, qty: l.qty, notes: l.notes, trozoGrams: l.trozoGrams,
            })));
            goto(2);
          }}
          canRepeat={!!lastOrder}
          shopClient={shopClient}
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
      {draft.step === 2 && client && !client.isInternalShop && !isSelfSamples && (
        <PriceListToggle
          value={draft.priceList ?? 'mayorista'}
          // Al cambiar de lista, las líneas se vuelven a valorizar.
          onChange={(v) => setDraft((d) => ({ ...d, priceList: v, lines: d.lines.map(({ format: _f, ...l }) => l) }))}
        />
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
              unit: l.unit, qty: l.qty, notes: l.notes, trozoGrams: l.trozoGrams,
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
