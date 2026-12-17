import InventarioInicial from './InventarioInicial';
import { remaining } from '@/data/productionBatches';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Button from '@/components/ui/Button';
import ErrorBanner from '@/components/ui/ErrorBanner';
import { Pill } from '@/components/ui/DataTable';
import BarcodeScanner, { LABEL_FORMATS, TIMBRE_FORMATS, readImage, type ScanHit } from '@/components/scan/BarcodeScanner';
import { DOC_ACCEPT, pageImages } from '@/lib/docFiles';
import { describeFirestoreError } from '@/lib/errors';
import { useCurrentUser } from '@/data/auth';
import { addPurchaseDocuments, archiveBlocker, archiveSupply, cancelPurchase, createSupply, documentUrl, supplyUsage, unitLocked, updateSupply, type SupplyUsage, saveScanTest, usePurchaseOrders, usePurchases, purchaseExists, useScanTests, useSupplies, useSupplyLots } from '@/data/purchases';
import { parseLabel, visibleRaw } from '@/domain/gs1';
import { parseTed } from '@/domain/ted';
import { DOC_KIND_LABEL, SUPPLY_UNITS, SUPPLY_UNIT_LABEL, fmtSupplyQty, type Purchase, type PurchaseDocument, type Supply, type SupplyKind, type SupplyLot, type SupplyUnit } from '@/domain/purchases';
import { formatCLP } from '@/lib/pricing';
import { addDaysIso, todayInSantiago } from '@/lib/format';
import Recibir from './Recibir';
import PorRecibir from './PorRecibir';
import { can, isReadOnly } from '@/domain/permissions';

// Compras e insumos (ADR-0017 + Fase 4 del 06-11). Administración registra
// las compras por recibir; producción, despacho y superAdmin reciben.

type Tab = 'porRecibir' | 'recibir' | 'compras' | 'insumos' | 'laboratorio';
const kg = (n: number) => `${n.toLocaleString('es-CL', { maximumFractionDigits: 1 })} kg`;

export default function Compras() {
  const { current } = useCurrentUser();
  const me = { uid: current!.appUser.uid, name: current!.appUser.displayName };
  const role = current!.appUser.role;
  const canReceive = can(role, 'purchase.receive');
  const canOrder = can(role, 'purchase.order');
  const [params, setParams] = useSearchParams();
  const tabs: Array<[Tab, string]> = [
    ['porRecibir', 'Por recibir'],
    ...(canReceive ? [['recibir', 'Recibir'] as [Tab, string]] : []),
    ['compras', 'Recepciones'], ['insumos', 'Stock de insumos'],
    ...(role === 'superAdmin' ? [['laboratorio', 'Laboratorio'] as [Tab, string]] : []),
  ];
  const asked = params.get('tab') as Tab | null;
  const tab: Tab = asked && tabs.some(([t]) => t === asked) ? asked : 'porRecibir';
  const setTab = (t: Tab) => setParams((p) => { p.set('tab', t); p.delete('compra'); return p; }, { replace: true });
  const { items: supplies, error } = useSupplies();
  const { items: orders } = usePurchaseOrders();
  const startOrderId = params.get('compra');
  return (
    <div>
      <header className="mb-3">
        <h1 className="text-xl sm:text-2xl font-semibold text-charcoal-900 tracking-display uppercase">Compras e insumos</h1>
        <p className="text-xs text-charcoal-300 mt-1">{canOrder ? 'Registre lo que compró; la fábrica lo recibe contra la compra.' : canReceive ? 'Reciba lo que llega contra la compra registrada por administración.' : isReadOnly(role) ? 'Solo lectura.' : ''} El stock de insumos vive en Comandas, no en Bsale.</p>
      </header>
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 mb-4">
        {tabs.map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} className={'shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] uppercase tracking-display font-medium border transition ' + (tab === t ? 'bg-charcoal-900 border-charcoal-900 text-cream-50' : 'bg-white border-charcoal-200 text-charcoal-500 hover:border-charcoal-300')}>{label}</button>
        ))}
      </div>
      {error && <ErrorBanner message={error} />}
      {tab === 'porRecibir' && <PorRecibir me={me} supplies={supplies} canOrder={canOrder} canReceive={canReceive} onReceive={(po) => setParams((p) => { p.set('tab', 'recibir'); p.set('compra', po.id); return p; }, { replace: true })} />}
      {tab === 'recibir' && <Recibir me={me} supplies={supplies} orders={orders} startOrderId={startOrderId} onStarted={() => setParams((p) => { p.delete('compra'); return p; }, { replace: true })} />}
      {tab === 'compras' && <PurchaseList uid={me.uid} canAdd={canReceive} canCancel={canReceive || canOrder} />}
      {tab === 'insumos' && <SupplyStock supplies={supplies} uid={me.uid} canCreate={canReceive || canOrder} canInventory={canOrder} />}
      {tab === 'laboratorio' && <Laboratorio uid={me.uid} />}
    </div>
  );
}

function PurchaseList({ uid, canAdd, canCancel }: { uid: string; canAdd: boolean; canCancel: boolean }) {
  const { items, loading, error } = usePurchases(100);
  const [params] = useSearchParams();
  const wanted = params.get('recepcion');
  const [linked, setLinked] = useState<Purchase | null>(null);
  useEffect(() => { let active = true; setLinked(null); if (wanted) void purchaseExists(wanted).then(p => { if (active) setLinked(p); }).catch(() => {}); return () => { active = false; }; }, [wanted]);
  const [open, setOpen] = useState<string | null>(wanted);
  const visibleItems = linked && !items.some(p => p.id === linked.id) ? [linked, ...items] : items;
  if (loading) return <p className="text-sm text-charcoal-300">Cargando…</p>;
  if (error) return <ErrorBanner message={error} />;
  if (!visibleItems.length) return <p className="text-sm text-charcoal-300">Todavía no hay compras registradas.</p>;
  return (
    <ul className="space-y-2">
      {visibleItems.map((p) => <PurchaseCard key={p.id} p={p} uid={uid} canAdd={canAdd} canCancel={canCancel} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} />)}
    </ul>
  );
}

function PurchaseCard({ p, uid, canAdd, canCancel, open, onToggle }: { p: Purchase; uid: string; canAdd: boolean; canCancel: boolean; open: boolean; onToggle: () => void }) {
  // Kilos sumados; lo que va por unidad o por metro se muestra aparte.
  const totalKg = p.summary.filter((r) => r.unit === 'kg').reduce((a, r) => a + r.kg, 0);
  const other = p.summary.filter((r) => r.unit !== 'kg').map((r) => fmtSupplyQty(r.units, r.unit));
  const qtyText = [...(totalKg > 0 || !other.length ? [kg(totalKg)] : []), ...other].join(' + ');
  const boxes = p.summary.reduce((a, r) => a + r.boxes, 0);
  const off = !!p.cancelled;
  return (
    <li className={`card p-3 ${off ? 'opacity-60' : ''}`}>
      <button className="w-full text-left" onClick={onToggle}>
        <p className="text-sm"><span className="font-semibold text-charcoal-900">{p.supplierName}</span> · {DOC_KIND_LABEL[p.docKind]} <span className="font-mono">{p.folio}</span>{off && <> <Pill tone="bad">Anulada</Pill></>}</p>
        <p className="text-xs text-charcoal-500">
          {new Date(p.receivedAt).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })} · {p.receivedByName} · {p.againstGuide ? 'cobra guía (sin stock)' : `${boxes} caja${boxes === 1 ? "" : "s"} · ${qtyText}`}
          {p.totalCLP ? ` · ${formatCLP(p.totalCLP)}` : ''}
          {!p.documents?.length && <> · <span className="text-red-700">sin documento</span></>}
        </p>
      </button>
      {open && (
        <div className="mt-2 text-sm space-y-1">
          {p.cancelled && <p className="text-xs text-red-700">Anulada el {new Date(p.cancelled.at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })} por {p.cancelled.byName}: {p.cancelled.reason}. Sus lotes salieron del stock.</p>}
          {p.summary.map((r) => <p key={r.supplyId}>{r.name}: <b>{fmtSupplyQty(r.unit === 'kg' ? r.kg : r.units, r.unit)}</b>{r.docKg != null ? ` (doc. ${kg(r.docKg)})` : ''}{r.costPerKg ? ` · ${formatCLP(r.costPerKg)}/kg` : ''}</p>)}
          <p className="text-xs text-charcoal-300">Lectura: {p.read.timbre ? 'timbre' : 'sin timbre'}{p.read.foto ? ' + foto' : ''}{p.durationSec != null ? ` · registrada en ${Math.max(1, Math.round(p.durationSec / 60))} min` : ''}</p>
          {p.note && <p className="text-xs text-charcoal-700">Nota: {p.note}</p>}
          <PurchaseDocs p={p} uid={uid} canAdd={canAdd && !off} />
          {canCancel && !off && <CancelPurchase p={p} />}
        </div>
      )}
    </li>
  );
}

// Anular una recepción mal hecha: solo si nada de lo recibido se usó.
function CancelPurchase({ p }: { p: Purchase }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true); setError(null);
    try { await cancelPurchase(p.id, reason); setOpen(false); } catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }
  if (!open) return <button className="mt-2 text-xs underline text-red-700" onClick={() => setOpen(true)}>Anular recepción</button>;
  return (
    <div className="mt-2 rounded-md border border-red-200 bg-red-50/50 p-2 space-y-2">
      <p className="text-xs text-charcoal-700">Lo recibido sale del stock{p.orderId ? ' y la compra vuelve a quedar pendiente por lo que sumó esta recepción' : ''}. Solo se puede si nada se usó en elaboraciones. El mismo documento se puede volver a recibir.</p>
      <input className="field h-9 text-sm" placeholder="Motivo (p. ej. «cantidades mal ingresadas»)" value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Volver</Button>
        <Button size="sm" disabled={busy || !reason.trim()} onClick={() => void run()}>{busy ? 'Anulando…' : 'Anular con PIN'}</Button>
      </div>
    </div>
  );
}

// Documentos guardados de la compra (fotos o PDF) y agregar más.
function PurchaseDocs({ p, uid, canAdd }: { p: Purchase; uid: string; canAdd: boolean }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const docs = p.documents ?? [];
  useEffect(() => {
    let alive = true;
    Promise.all(docs.map(async (d) => [d.path, await documentUrl(d.path).catch(() => '')] as const))
      .then((pairs) => { if (alive) setUrls(Object.fromEntries(pairs)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs.map((d) => d.path).join()]);

  async function add(list: File[]) {
    if (!list.length) return;
    setBusy(true); setError(null);
    try { await addPurchaseDocuments(p.id, list.map((f) => ({ blob: f, name: f.name })), uid); } catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }
  return (
    <div className="pt-2">
      <p className="eyebrow mb-1">Documento</p>
      {docs.length === 0 && <p className="text-xs text-charcoal-300">Sin foto ni PDF guardado.</p>}
      <ul className="flex gap-2 flex-wrap">
        {docs.map((d: PurchaseDocument) => (
          <li key={d.path}>
            <a href={urls[d.path] || undefined} target="_blank" rel="noreferrer" className="block w-24 h-28 rounded-md border border-charcoal-200 bg-white overflow-hidden" title={d.name}>
              {d.contentType.startsWith('image/') && urls[d.path]
                ? <img src={urls[d.path]} alt={d.name} className="w-full h-full object-cover" />
                : <span className="w-full h-full grid place-items-center text-xs text-charcoal-500 px-1 text-center">{d.contentType === 'application/pdf' ? 'PDF' : '…'}<br />{d.name.slice(0, 18)}</span>}
            </a>
          </li>
        ))}
      </ul>
      {canAdd && <button className="mt-2 text-xs underline text-charcoal-500" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Subiendo…' : '+ Agregar foto o PDF'}</button>}
      <input ref={input} type="file" accept={DOC_ACCEPT} multiple className="hidden" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {error && <p className="text-xs text-red-700 mt-1">{error}</p>}
    </div>
  );
}

function SupplyStock({ supplies, uid, canCreate, canInventory }: { supplies: Supply[]; uid: string; canCreate: boolean; canInventory: boolean }) {
  const { items: lots, loading, error } = useSupplyLots();
  const [open, setOpen] = useState<string | null>(null);
  const soon = addDaysIso(todayInSantiago(), 7);
  const today = todayInSantiago();
  const rows = useMemo(() => {
    const by = new Map<string, SupplyLot[]>();
    for (const l of lots) by.set(l.supplyId, [...(by.get(l.supplyId) ?? []), l]);
    return supplies.map((s) => {
      const ls = (by.get(s.id) ?? []).filter(l => remaining(l, s.unit) > 0).sort((a, b) => a.receivedAt - b.receivedAt);
      const expiries = ls.map((l) => l.expiry).filter(Boolean).sort() as string[];
      return { s, lots: ls, qty: ls.reduce((a, l) => a + remaining(l, s.unit), 0), boxes: ls.reduce((a, l) => a + l.boxes, 0), next: expiries[0] };
    });
  }, [lots, supplies]);
  if (loading) return <p className="text-sm text-charcoal-300">Cargando…</p>;
  return (
    <div className="space-y-2">
      {error && <ErrorBanner message={error} />}
      {canInventory && <InventarioInicial key={uid} uid={uid} supplies={supplies} />}
      {canCreate && <NewSupply uid={uid} existing={supplies} />}
      {!supplies.length && <p className="text-sm text-charcoal-300">Los insumos se crean aquí o al recibir una compra.</p>}
      {supplies.length > 0 && <p className="text-xs text-charcoal-500">Saldo = recepciones e inventario inicial menos insumos utilizados en elaboraciones. Los lotes agotados no aparecen.</p>}
      <ul className="space-y-2">
        {rows.map(({ s, lots: ls, qty, boxes, next }) => (
          <li key={s.id} className="card p-3">
            <button className="w-full text-left flex items-baseline justify-between gap-2" onClick={() => setOpen(open === s.id ? null : s.id)}>
              <span className="text-sm font-semibold text-charcoal-900">{s.name} <span className="text-xs font-normal text-charcoal-300">· {s.kind}</span></span>
              <span className="text-sm whitespace-nowrap">{fmtSupplyQty(qty, s.unit)}</span>
            </button>
            <p className="text-xs text-charcoal-500">
              {ls.length} lote{ls.length === 1 ? '' : 's'} · {boxes} caja{boxes === 1 ? '' : 's'} · {s.codes.length} código{s.codes.length === 1 ? '' : 's'}
              {next && <> · vence <Pill tone={next < today ? 'bad' : next <= soon ? 'warn' : 'muted'}>{next}</Pill></>}
            </p>
            {open === s.id && (
              <ul className="mt-2 divide-y divide-charcoal-100 text-xs">
                {ls.map((l) => (
                  <li key={l.id} className="py-1.5">
                    <b>{fmtSupplyQty(remaining(l, s.unit), s.unit)}</b> · {l.lot ? `lote ${l.lot}` : 'sin lote'}{l.expiry ? ` · vence ${l.expiry}` : ''} · {l.supplierName ?? l.origin} · {new Date(l.receivedAt).toLocaleDateString('es-CL')}{l.costPerKg ? ` · ${formatCLP(l.costPerKg)}/kg` : ''}
                  </li>
                ))}
                {s.codes.length > 0 && <li className="py-1.5 text-charcoal-300 font-mono break-all">Códigos: {s.codes.join(' · ')}</li>}
                {canCreate && <li className="py-1.5"><EditSupply s={s} uid={uid} others={supplies} /></li>}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Insumo nuevo sin pasar por una compra (p. ej. antes de la carga de inventario).
function NewSupply({ uid, existing }: { uid: string; existing: Supply[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'carne' | 'otro'>('carne');
  const [unit, setUnit] = useState<SupplyUnit>('kg');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dup = existing.some((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase());
  async function save() {
    setBusy(true); setError(null);
    try { await createSupply({ name, kind, unit }, uid); setName(''); setOpen(false); } catch (e) { setError(describeFirestoreError(e)); } finally { setBusy(false); }
  }
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>+ Insumo nuevo</Button>;
  return (
    <div className="card p-3 space-y-2">
      <input className="field" placeholder="Nombre (p. ej. Tripa natural de cerdo)" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <div className="grid grid-cols-2 gap-2">
        <select className="field" value={kind} onChange={(e) => setKind(e.target.value as 'carne' | 'otro')}><option value="carne">Carne</option><option value="otro">Otro insumo</option></select>
        <UnitSelect value={unit} onChange={setUnit} />
      </div>
      {dup && <p className="text-xs text-brass-700">Ya existe un insumo con ese nombre.</p>}
      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
        <Button size="sm" disabled={busy || !name.trim() || dup} onClick={save}>{busy ? 'Guardando…' : 'Crear insumo'}</Button>
      </div>
    </div>
  );
}

export function UnitSelect({ value, onChange, disabled }: { value: SupplyUnit; onChange: (u: SupplyUnit) => void; disabled?: boolean }) {
  return <select className="field" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as SupplyUnit)}>{SUPPLY_UNITS.map((u) => <option key={u} value={u}>{SUPPLY_UNIT_LABEL[u]}</option>)}</select>;
}

// Corregir o eliminar un insumo (17-12). Eliminar es borrado suave y solo sin
// saldo, sin procesos y sin compras por recibir; la unidad solo cambia si el
// insumo nunca se usó.
function EditSupply({ s, uid, others }: { s: Supply; uid: string; others: Supply[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(s.name);
  const [kind, setKind] = useState<SupplyKind>(s.kind);
  const [unit, setUnit] = useState<SupplyUnit>(s.unit);
  const [usage, setUsage] = useState<SupplyUsage | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true; setUsage(null);
    supplyUsage(s).then((u) => { if (alive) setUsage(u); }).catch((e) => { if (alive) setError(describeFirestoreError(e)); });
    return () => { alive = false; };
  }, [open, s]);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); setOpen(false); setConfirm(false); } catch (e) { setError(e instanceof Error && !('code' in e) ? e.message : describeFirestoreError(e)); } finally { setBusy(false); }
  }
  if (!open) return <button className="text-xs underline text-charcoal-500" onClick={() => { setName(s.name); setKind(s.kind); setUnit(s.unit); setOpen(true); }}>Editar o eliminar</button>;
  const blocker = usage ? archiveBlocker(usage, s.unit) : null;
  const locked = !usage || unitLocked(usage);
  const changed = name.trim() !== s.name || kind !== s.kind || unit !== s.unit;
  return (
    <div className="space-y-2 pt-1">
      <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nombre del insumo" />
      <div className="grid grid-cols-2 gap-2">
        <select className="field" value={kind} onChange={(e) => setKind(e.target.value as SupplyKind)}><option value="carne">Carne</option><option value="otro">Otro insumo</option></select>
        <UnitSelect value={unit} onChange={setUnit} disabled={locked} />
      </div>
      {usage && locked && <p className="text-charcoal-500">La unidad no se puede cambiar porque el insumo ya tiene recepciones, compras o procesos.</p>}
      {!usage && !error && <p className="text-charcoal-300">Revisando dónde se usa…</p>}
      {error && <p className="text-red-700">{error}</p>}
      <div className="flex gap-2 flex-wrap">
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
        <Button size="sm" disabled={busy || !changed || !name.trim()} onClick={() => void run(() => updateSupply(s, { name, kind, unit }, others))}>Guardar cambios</Button>
        {!confirm && <Button size="sm" variant="ghost" disabled={busy || !usage || !!blocker} onClick={() => setConfirm(true)}>Eliminar</Button>}
      </div>
      {usage && blocker && <p className="text-charcoal-500">No se puede eliminar: {blocker}</p>}
      {confirm && (
        <div className="rounded-md border border-red-200 bg-red-50/50 p-2 space-y-2">
          <p>¿Eliminar «{s.name}»? Deja de aparecer en las listas; las recepciones y elaboraciones pasadas conservan su nombre.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>No</Button>
            <Button size="sm" disabled={busy} onClick={() => void run(() => archiveSupply(s, uid))}>{busy ? 'Eliminando…' : 'Sí, eliminar'}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

// Laboratorio: escanear etiquetas y timbres reales y guardar lo que lee el
// lector, para ajustar el intérprete (scripts/export-scan-tests.ts).
function Laboratorio({ uid }: { uid: string }) {
  const { items } = useScanTests(50);
  const [scanning, setScanning] = useState<'etiquetas' | 'timbre' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // Fotos o PDF del teléfono o del computador: se buscan todos los códigos.
  async function fromFiles(list: File[]) {
    setError(null);
    for (const f of list) {
      setReading(f.name);
      try {
        const hits = (await Promise.all((await pageImages(f)).map((img) => readImage(img, [...LABEL_FORMATS, 'PDF417'])))).flat();
        if (!hits.length) setError(`«${f.name}»: no se encontró ningún código legible.`);
        for (const h of hits) onHit({ ...h, source: 'archivo' }, f.name);
      } catch (e) { setError(`«${f.name}»: ${(e as Error).message}`); }
    }
    setReading(null);
  }

  function onHit(hit: ScanHit, fileName?: string) {
    const ted = parseTed(hit.text);
    const parsed = ted ? { lectura: 'timbre', ...ted } : (({ raw: _r, ...rest }) => rest)(parseLabel(hit.text, hit.format));
    saveScanTest({ at: Date.now(), by: uid, format: hit.format, text: hit.text, symbology: hit.symbology, source: hit.source, parsed: parsed as Record<string, unknown>, note: [note.trim(), fileName].filter(Boolean).join(' · ') || undefined, ua: navigator.userAgent })
      .catch((e) => setError(String(e)));
    return true;
  }

  return (
    <div className="space-y-4">
      <div className="card p-4 space-y-2">
        <p className="text-sm text-charcoal-700">Escanee etiquetas y timbres reales. Cada lectura se guarda con el texto crudo y lo que entendió la app, para ajustar el intérprete. No crea compras ni stock.</p>
        <input className="field" placeholder="Nota para estas lecturas (p. ej. «Agrosuper, pulpa cerdo»)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex gap-2 flex-wrap">
          <Button onClick={() => setScanning('etiquetas')}>Escanear etiquetas</Button>
          <Button variant="secondary" onClick={() => setScanning('timbre')}>Escanear timbre</Button>
          <Button variant="secondary" disabled={!!reading} onClick={() => picker.current?.click()}>{reading ? `Leyendo ${reading.slice(0, 20)}…` : 'Desde archivo'}</Button>
        </div>
        <input ref={picker} type="file" accept={DOC_ACCEPT} multiple className="hidden" onChange={(e) => { void fromFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </div>
      {error && <ErrorBanner message={error} />}
      <ul className="space-y-2">
        {items.map((t) => {
          const p = t.parsed as Record<string, unknown>;
          const fields = Object.entries(p).filter(([k, v]) => k !== 'ais' && v != null && v !== '');
          return (
            <li key={t.id} className="card p-3 text-xs space-y-1">
              <p className="text-charcoal-500">{new Date(t.at).toLocaleTimeString('es-CL')} · <b>{t.format}</b> {t.symbology} · {t.source}{t.note ? ` · ${t.note}` : ''}</p>
              <p className="font-mono break-all text-charcoal-900">{visibleRaw(t.text).slice(0, 400)}</p>
              <p className="text-charcoal-700">{fields.map(([k, v]) => `${k}: ${String(v)}`).join(' · ')}</p>
              {p.ais != null && Object.keys(p.ais as object).length > 0 && <p className="font-mono text-charcoal-300">{Object.entries(p.ais as Record<string, string>).map(([ai, v]) => `(${ai})${v}`).join(' ')}</p>}
            </li>
          );
        })}
        {items.length === 0 && <p className="text-sm text-charcoal-300">Sin lecturas todavía.</p>}
      </ul>
      {scanning && (
        <BarcodeScanner title={scanning === 'timbre' ? 'Laboratorio · timbre' : 'Laboratorio · etiquetas'} formats={scanning === 'timbre' ? TIMBRE_FORMATS : [...LABEL_FORMATS, 'PDF417']} continuous onHit={(h) => onHit(h)} onClose={() => setScanning(null)}
          hint="Cada lectura distinta se guarda. Si una etiqueta no se lee, pruebe con «Foto»." />
      )}
    </div>
  );
}
