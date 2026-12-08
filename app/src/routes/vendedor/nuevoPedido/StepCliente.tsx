import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import NuevoClienteDialog from '@/components/clients/NuevoClienteDialog';
import SampleTag from '@/components/orders/SampleTag';
import { searchClients } from '@/data/clients';
import { clientAltName } from '@/domain/parse/client';
import { type Client } from '@/domain/types';

// Paso 1 del pedido nuevo: elegir o crear el cliente.

// ---------- Step 1: Cliente ----------

export function StepCliente({
  clients, uid, selectedId, onSelect, onRepeat, canRepeat, onSelfSamples, shopClient,
}: {
  clients: Client[];
  uid: string;
  selectedId: string | null;
  onSelect: (c: Client) => void;
  onRepeat: () => void;
  canRepeat: boolean;
  onSelfSamples?: () => void;
  shopClient?: Client | null;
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

      {shopClient && !q.trim() && (
        <button type="button" onClick={() => onSelect(shopClient)} className="w-full card px-3.5 py-3 text-left border-charcoal-300 hover:border-brass-500">
          <span className="block text-sm font-semibold text-charcoal-900">Pedir reposición para la tienda</span>
          <span className="block text-xs text-charcoal-500 mt-0.5">Sale de fábrica hacia {shopClient.fantasyName ?? shopClient.name}.</span>
        </button>
      )}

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
