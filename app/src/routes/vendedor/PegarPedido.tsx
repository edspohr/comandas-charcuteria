import NewOrderTabs from '@/components/orders/NewOrderTabs';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '@/components/ui/Button';
import { useCurrentUser } from '@/data/auth';
import { useProducts } from '@/data/products';
import { parseLocal, type ParsedLine, type MatchStatus } from '@/domain/parse/local';
import { geminiEnabled, parseWithGeminiFull } from '@/domain/parse/gemini';
import { applySamples } from '@/domain/parse/samples';
import { isSellable } from '@/domain/types';
import { SAMPLE_DEFAULT_GRAMS, sampleLine } from '@/domain/samples';
import { rutProblem } from '@/lib/rut';
import { clientAltName, CONFIDENT_MATCH, extractClientHints, hintsHaveSomething, isClientInfoLine, missingBillingData, rankClients, rankClientsInText, type ClientHints } from '@/domain/parse/client';
import { searchClients, useClients } from '@/data/clients';
import NuevoClienteDialog from '@/components/clients/NuevoClienteDialog';
import type { Client } from '@/domain/types';
import { loadDraft, saveDraft } from '@/lib/draft';
import { defaultRequestedDate } from '@/domain/cutoff';
import { useSettings } from '@/data/settings';
import { formatQty } from '@/lib/format';
import type { Product } from '@/domain/types';

// Same shape used by the wizard's Draft.
interface WizardDraft {
  clientId: string | null;
  lines: Array<{
    productId: string;
    productName: string;
    formatId: string;
    formatLabel: string;
    unit: 'g' | 'kg' | 'unidad';
    qty: number;
    notes?: string;
    sample?: boolean;
    sampleGrams?: number;
  }>;
  requestedDate: string;
  deliveryMode: 'retiro' | 'despacho';
  deliveryAddress: string;
  receivingHours: string;
  step: number;
}

const SAMPLE = `Buenos días! Para mañana necesito:
- 3 kg de jamón cocido laminado fino
- 12 sachet 500g longaniza chillán
- 2 piezas de coppa
- 500g pastrami vacuno sin jugo`;

const SAMPLE_NUEVO = `Hola, soy Camila del Café Botánico. Queremos empezar a comprarles:
- 2 kg de jamón cocido laminado
- 6 sachet de queso gouda ahumado
- 1 pieza de coppa
Dirección: Av. Italia 1450, Ñuñoa. Recibimos de 9 a 13 hrs.
RUT 77.845.210-3, fono +56 9 6123 4455. Gracias!`;

export default function PegarPedido() {
  const { current } = useCurrentUser();
  const uid = current!.appUser.uid;
  const navigate = useNavigate();
  const { products: allProducts, loading } = useProducts();
  // Pedido IA matches only against what is offered to clients.
  const products = useMemo(() => allProducts.filter(isSellable), [allProducts]);
  const { clients } = useClients();
  const { settings } = useSettings();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedLine[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<'ai' | 'local' | null>(null);
  // Only true when Gemini failed at runtime (not when the engine is off).
  const [aiFallback, setAiFallback] = useState(false);
  // Client detected in the message: hints + either an existing match or the
  // client the vendedor just created from the hints.
  const [hints, setHints] = useState<ClientHints | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  // Todos los que podrían ser (Andar Café, 06-11): «No es este» ofrece los otros.
  const [candidates, setCandidates] = useState<Client[]>([]);
  const [creating, setCreating] = useState(false);

  async function interpret() {
    if (busy || text.trim().length < 3) return;
    setBusy(true);
    setEngine(null);
    setAiFallback(false);
    setClient(null);
    // Deterministic hints always run; Gemini can enrich them.
    let h: ClientHints = extractClientHints(text);
    let usedFallback = false;
    try {
      if (geminiEnabled()) {
        try {
          const remote = await parseWithGeminiFull(text, products);
          if (remote.client) h = { ...h, ...Object.fromEntries(Object.entries(remote.client).filter(([, v]) => v != null && v !== '')) };
          if (remote.lines.length > 0) {
            setParsed(applySamples(remote.lines, text, products));
            setEngine('ai');
            return;
          }
        } catch (err) {
          // Log to console + surface a non-blocking notice: silent fallback
          // reads as a broken promise ("interpretar con IA" que no interpreta).
          console.warn('[parse] Gemini failed, falling back to local:', err);
          usedFallback = true;
        }
      }
      setParsed(applySamples(parseLocal(text, products).filter((l) => !isClientInfoLine(l.raw)), text, products));
      setEngine('local');
      if (usedFallback) setAiFallback(true);
    } finally {
      setHints(hintsHaveSomething(h) || h.rutInvalid ? h : {});
      const eligible = clients.filter(c => !c.isInternalShop);
      const ranked = hintsHaveSomething(h) ? rankClients(h, eligible) : rankClientsInText(text, eligible);
      if (!hintsHaveSomething(h) && ranked[0]) { h = { fantasyName: ranked[0].client.fantasyName || ranked[0].client.name }; setHints(h); }
      setCandidates(ranked.filter((r) => r.score >= 30).map((r) => r.client));
      setClient(ranked[0] && ranked[0].score >= CONFIDENT_MATCH && (!ranked[1] || ranked[0].score > ranked[1].score) ? ranked[0].client : null);
      setBusy(false);
    }
  }

  function useSample(which: 'existente' | 'nuevo' = 'existente') {
    setText(which === 'nuevo' ? SAMPLE_NUEVO : SAMPLE);
  }

  function selectSuggestion(idx: number, productId: string, catalog: Product[]) {
    setParsed((prev) => {
      if (!prev) return prev;
      const copy = [...prev];
      const line = copy[idx];
      const prod = catalog.find((p) => p.id === productId);
      if (!prod) return prev;
      if (line.sample) {
        const s = sampleLine(prod, line.sampleGrams ?? SAMPLE_DEFAULT_GRAMS);
        if (!s) return prev;
        copy[idx] = { ...line, productId: prod.id, productName: prod.name, formatId: s.formatId, formatLabel: s.formatLabel, unit: s.unit, qty: s.qty, sampleGrams: s.sampleGrams, status: 'review' };
        return copy;
      }
      const fmt = prod.formats.find((f) => f.formatId === line.formatId) ?? prod.formats[0];
      copy[idx] = {
        ...line,
        productId: prod.id,
        productName: prod.name,
        formatId: fmt.formatId,
        formatLabel: fmt.label,
        unit: fmt.unit,
        status: 'review',
      };
      return copy;
    });
  }

  function updateFormat(idx: number, formatId: string) {
    setParsed((prev) => {
      if (!prev) return prev;
      const copy = [...prev];
      const line = copy[idx];
      const prod = products.find((p) => p.id === line.productId);
      const fmt = prod?.formats.find((f) => f.formatId === formatId);
      if (!fmt) return prev;
      copy[idx] = { ...line, formatId, formatLabel: fmt.label, unit: fmt.unit };
      return copy;
    });
  }

  function updateQty(idx: number, qty: number) {
    setParsed((prev) => {
      if (!prev) return prev;
      const copy = [...prev];
      copy[idx] = { ...copy[idx], qty };
      return copy;
    });
  }

  function removeLine(idx: number) {
    setParsed((prev) => prev ? prev.filter((_, i) => i !== idx) : prev);
  }

  function transferToWizard(withClient: Client | null = client) {
    const usable = (parsed ?? []).filter((l) => l.productId && l.formatId && l.unit && l.qty && l.qty > 0);
    if (usable.length === 0) return;
    // If there's already a draft with lines, warn before overwriting.
    const existing = loadDraft<WizardDraft>(uid);
    if (existing && existing.lines.length > 0) {
      const proceed = confirm(`Hay un borrador con ${existing.lines.length} línea${existing.lines.length === 1 ? '' : 's'}. Reemplazarlo con estas ${usable.length}?`);
      if (!proceed) return;
    }
    const draft: WizardDraft = {
      clientId: withClient?.id ?? null,
      lines: usable.map((l) => ({
        productId: l.productId!,
        productName: l.productName!,
        formatId: l.formatId!,
        formatLabel: l.formatLabel!,
        unit: l.unit!,
        qty: l.qty!,
        notes: l.notes,
        ...(l.sample ? { sample: true, sampleGrams: l.sampleGrams } : {}),
      })),
      requestedDate: defaultRequestedDate(settings.cutoffHour),
      deliveryMode: withClient?.deliveryMode ?? hints?.deliveryMode ?? 'despacho',
      deliveryAddress: withClient ? '' : (hints?.address ?? ''),
      receivingHours: withClient ? '' : (hints?.receivingHours ?? ''),
      step: withClient ? 2 : 1,
    };
    saveDraft(uid, draft);
    navigate('/vendedor/nuevo');
  }

  return (
    <div className="max-w-2xl mx-auto">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-charcoal-900 tracking-display uppercase">Nuevo pedido</h1>
      </header>
      <NewOrderTabs active="ia" />
      <p className="text-xs text-charcoal-500 mb-4">Pegue el mensaje del cliente tal como llegó por WhatsApp. La IA identifica <strong className="text-charcoal-700">el pedido</strong> (productos, formatos, cantidades, muestras) y <strong className="text-charcoal-700">al cliente</strong>: si ya existe lo reconoce por nombre, RUT o teléfono; si es nuevo, propone crearlo con los datos del mensaje. Usted revisa antes de continuar.</p>

      <div className="card p-4 mb-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          placeholder="Pegue aquí el mensaje del cliente…"
          className="field h-auto py-3 text-sm resize-y"
        />
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          <Button onClick={interpret} disabled={loading || busy || text.trim().length < 3} className="flex-1">
            {busy ? 'Interpretando…' : 'Interpretar con IA'}
          </Button>
        </div>
        <div className="mt-2 flex items-center gap-2 flex-wrap text-[11px] text-charcoal-300">
          <span className="uppercase tracking-display">Probar con un ejemplo:</span>
          <button onClick={() => useSample('existente')} disabled={busy} className="rounded-md border border-dashed border-charcoal-200 px-2 py-1 hover:border-brass-500 hover:text-charcoal-700">Pedido de cliente conocido</button>
          <button onClick={() => useSample('nuevo')} disabled={busy} className="rounded-md border border-dashed border-charcoal-200 px-2 py-1 hover:border-brass-500 hover:text-charcoal-700">Pedido de cliente nuevo</button>
        </div>
      </div>

      {aiFallback && (
        <div className="mb-4 rounded-md bg-brass-50 border border-brass-300 text-brass-700 px-3 py-2 text-xs">
          Se usó el intérprete local (Gemini no disponible en este momento). El resultado puede ser menos preciso; revise cada línea.
        </div>
      )}

      {parsed && hints && (
        <ClientDetected
          hints={hints}
          client={client}
          candidates={candidates}
          clients={clients}
          onPick={setClient}
          onCreate={() => setCreating(true)}
        />
      )}

      {creating && hints && (
        <NuevoClienteDialog
          uid={uid}
          initial={hints}
          onClose={() => setCreating(false)}
          onCreated={(c) => { setCreating(false); setClient(c); transferToWizard(c); }}
        />
      )}

      {parsed && parsed.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
            <p className="eyebrow">
              Líneas propuestas · {parsed.length}
              {engine === 'ai' && <span className="ml-2 normal-case tracking-normal text-brass-700">· Gemini</span>}
              {engine === 'local' && <span className="ml-2 normal-case tracking-normal text-charcoal-300">· fallback local</span>}
            </p>
            <span className="text-[10px] uppercase tracking-display text-charcoal-300">
              {parsed.filter((l) => l.status === 'verified').length} verificadas · {parsed.filter((l) => l.status === 'review').length} a revisar · {parsed.filter((l) => l.status === 'not_found').length} no encontradas
            </span>
          </div>
          <ul className="space-y-2 mb-4">
            {parsed.map((line, i) => (
              <li key={i}>
                <ParsedLineCard
                  line={line}
                  products={products}
                  onSelectSuggestion={(pid) => selectSuggestion(i, pid, products)}
                  onFormatChange={(fid) => updateFormat(i, fid)}
                  onQtyChange={(q) => updateQty(i, q)}
                  onRemove={() => removeLine(i)}
                />
              </li>
            ))}
          </ul>
          <Button onClick={() => transferToWizard()} disabled={!parsed.some((l) => l.productId && l.formatId && (l.qty ?? 0) > 0)} className="w-full">
            {client ? `Continuar con ${client.fantasyName ?? client.name} →` : 'Continuar en el wizard →'}
          </Button>
        </section>
      )}
      {parsed && parsed.length === 0 && (
        <div className="card p-6 text-center text-sm text-charcoal-500">
          No se pudieron identificar líneas. Ajuste el texto e intente de nuevo.
        </div>
      )}
    </div>
  );
}

const STATUS_STYLE: Record<MatchStatus, string> = {
  verified:  'bg-emerald-50 text-emerald-800 border-emerald-200',
  review:    'bg-brass-50 text-brass-700 border-brass-300',
  not_found: 'bg-red-50 text-red-800 border-red-200',
};
const STATUS_LABEL: Record<MatchStatus, string> = {
  verified: 'Verificado',
  review: 'Revisar',
  not_found: 'No encontrado',
};

function ParsedLineCard({
  line, products, onSelectSuggestion, onFormatChange, onQtyChange, onRemove,
}: {
  line: ParsedLine;
  products: Product[];
  onSelectSuggestion: (pid: string) => void;
  onFormatChange: (fid: string) => void;
  onQtyChange: (q: number) => void;
  onRemove: () => void;
}) {
  const prod = products.find((p) => p.id === line.productId);

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2 mb-2">
        <p className="text-xs text-charcoal-300 italic truncate">{line.sample && <span className="not-italic mr-1.5 inline-block rounded bg-brass-100 border border-brass-300 text-brass-700 px-1.5 py-px text-[9px] uppercase tracking-display font-semibold">Muestra</span>}"{line.raw}"</p>
        <span className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-display font-semibold ${STATUS_STYLE[line.status]}`}>
          {STATUS_LABEL[line.status]}
        </span>
      </div>

      {line.status === 'not_found' ? (
        <p className="text-sm text-red-800">{line.sample ? 'No encontramos ese producto en el catálogo. Agregue la muestra en el paso Productos con «+ Muestra».' : 'No encontramos un producto para esta línea. Borre y agregue manualmente en el wizard.'}</p>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="eyebrow block mb-1">Producto</label>
            <select
              value={line.productId ?? ''}
              onChange={(e) => onSelectSuggestion(e.target.value)}
              className="field h-10 text-sm"
            >
              {line.suggestions?.map((s) => (
                <option key={s.productId} value={s.productId}>{s.productName}</option>
              ))}
            </select>
          </div>

          {prod && line.sample && (
            <p className="text-sm text-charcoal-700">Muestra sin cargo · <strong>{line.unit === 'kg' ? `${Math.round((line.qty ?? 0) * 1000)} g` : line.formatLabel}</strong> <span className="text-charcoal-500">(sale del granel; el tamaño se ajusta en el paso Productos)</span></p>
          )}
          {prod && !line.sample && (
            <div>
              <label className="eyebrow block mb-1">Formato</label>
              <select
                value={line.formatId ?? ''}
                onChange={(e) => onFormatChange(e.target.value)}
                className="field h-10 text-sm"
              >
                {prod.formats.map((f) => (
                  <option key={f.formatId} value={f.formatId}>{f.label}</option>
                ))}
              </select>
            </div>
          )}

          {!line.sample && <div>
            <label className="eyebrow block mb-1">Cantidad {line.unit && `(${line.unit === 'kg' ? 'kg' : line.unit === 'g' ? 'g' : 'u'})`}</label>
            <input
              type="number"
              inputMode="decimal"
              step={line.unit === 'kg' ? '0.1' : '1'}
              value={line.qty ?? ''}
              onChange={(e) => onQtyChange(parseFloat(e.target.value))}
              className="field h-10 text-sm"
            />
            {line.qty && line.unit && <p className="text-[11px] text-charcoal-300 mt-1">{formatQty(line.qty, line.unit)}</p>}
          </div>}

          {line.notes && (
            <p className="text-xs text-charcoal-500">Notas: <em>{line.notes}</em></p>
          )}
        </div>
      )}

      <div className="mt-3 pt-3 border-t border-charcoal-100 text-right">
        <button onClick={onRemove} className="text-[11px] uppercase tracking-display text-charcoal-300 hover:text-red-700">
          Quitar línea
        </button>
      </div>
    </div>
  );
}

// Cliente detectado en el mensaje: el más probable, los otros que calzan y un
// buscador antes de crear uno nuevo. Un cliente con datos incompletos se
// elige igual: se avisa qué falta para facturar.
function ClientDetected({ hints, client, candidates, clients, onPick, onCreate }: {
  hints: ClientHints; client: Client | null; candidates: Client[]; clients: Client[];
  onPick: (c: Client | null) => void; onCreate: () => void;
}) {
  const [q, setQ] = useState('');
  const others = candidates.filter((c) => c.id !== client?.id);
  const results = q.trim() ? searchClients(clients.filter((c) => !c.isInternalShop), q).slice(0, 8) : [];
  const missing = client ? missingBillingData(client) : [];
  const row = (c: Client) => (
    <li key={c.id}>
      <button className="w-full text-left p-2.5 hover:bg-cream-100/60" onClick={() => { onPick(c); setQ(''); }}>
        <span className="text-sm font-semibold text-charcoal-900">{c.fantasyName ?? c.name}</span>
        {clientAltName(c) && <span className="text-xs text-charcoal-500"> · {clientAltName(c)}</span>}
        <span className="block text-[11px] text-charcoal-400">{c.rut ?? 'Sin RUT'} · {c.address ?? 'Sin dirección'}{!c.invoicingComplete ? ' · datos incompletos' : ''}</span>
      </button>
    </li>
  );
  return (
    <section className="mb-4">
      <p className="eyebrow mb-2">Cliente detectado en el mensaje</p>
      <div className={'card p-4 ' + (client ? 'border-emerald-200' : 'border-brass-300')}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0 text-sm">
            {client ? (
              <>
                <p className="font-semibold text-charcoal-900">{client.fantasyName ?? client.name} <span className="ml-2 text-[10px] uppercase tracking-display bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 rounded">Cliente existente</span></p>
                {clientAltName(client) && <p className="text-xs text-charcoal-600">{clientAltName(client)}</p>}
                <p className="text-xs text-charcoal-500 mt-0.5">{client.rut ?? 'Sin RUT'} · {client.address ?? 'Sin dirección'}</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-charcoal-900">{hints.fantasyName ?? hints.name ?? 'Cliente nuevo'} <span className="ml-2 text-[10px] uppercase tracking-display bg-brass-50 text-brass-700 border border-brass-300 px-1.5 rounded">{others.length ? 'Elija el cliente' : 'No lo encontramos'}</span></p>
                <p className="text-xs text-charcoal-500 mt-0.5">{[hints.rut, hints.phone, hints.address, hints.receivingHours].filter(Boolean).join(' · ') || 'Sin más datos en el mensaje'}</p>
              </>
            )}
          </div>
          {client && <Button size="sm" variant="secondary" onClick={() => onPick(null)}>No es este</Button>}
        </div>
        {client && missing.length > 0 && (
          <p className="mt-2 text-xs rounded-md bg-brass-50 border border-brass-300 text-brass-700 p-2">Faltan datos para facturar: {missing.join(', ')}. El pedido se envía igual; pídale estos datos al cliente y anótelos en la nota del pedido para que administración los complete.</p>
        )}
        {!client && hints.rutInvalid && <p className="mt-2 text-xs rounded-md bg-red-50 border border-red-200 text-red-800 p-2">{rutProblem(hints.rutInvalid)}</p>}
        {!client && (
          <div className="mt-3 space-y-2">
            {others.length > 0 && (
              <>
                <p className="text-xs text-charcoal-600">¿Es alguno de estos?</p>
                <ul className="card divide-y divide-charcoal-100">{others.map(row)}</ul>
              </>
            )}
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar otro cliente (nombre, razón social o RUT)" className="field h-10 text-sm" />
            {results.length > 0 && <ul className="card divide-y divide-charcoal-100">{results.map(row)}</ul>}
            {q.trim() && results.length === 0 && <p className="text-xs text-charcoal-400">Ningún cliente coincide con «{q.trim()}».</p>}
            <Button size="sm" onClick={onCreate}>Crear cliente con estos datos</Button>
          </div>
        )}
      </div>
    </section>
  );
}
