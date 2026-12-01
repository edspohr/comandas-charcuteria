import { useMemo } from 'react';
import SamplesPanel from '@/components/panel/SamplesPanel';
import { useClients } from '@/data/clients';
import type { CatalogMapEntry } from '@/data/catalogMap';
import type { Purchase, SampleRow } from '@/domain/samples';
import { Ctx } from './shared';

// ---------- Muestras ----------

// Bsale sales as purchases for the sample conversion: Bsale client → app
// client (bsaleClientId) and variant → product (confirmed cross).
export function Muestras({ map, ...c }: Ctx & { map: CatalogMapEntry[] }) {
  const { clients } = useClients();
  const extra = useMemo<Purchase[]>(() => {
    const clientOf = new Map(clients.filter((x) => x.bsaleClientId).map((x) => [String(x.bsaleClientId), x.id]));
    const productOf = new Map(map.filter((m) => m.status === 'confirmado' && m.productId).map((m) => [m.variantId, m.productId!]));
    const out: Purchase[] = [];
    for (const l of c.facts.lines) {
      if (l.kind === 'nota_credito' || l.net <= 0) continue;
      const clientId = clientOf.get(l.clientId); const productId = productOf.get(l.variantId);
      if (clientId && productId) out.push({ clientId, productId, at: Date.parse(`${l.date}T12:00:00Z`), ref: `Bsale ${l.date.slice(8)}/${l.date.slice(5, 7)}`, revenue: Math.round(l.net * 1.19) });
    }
    return out;
  }, [clients, map, c.facts]);
  const costOf = useMemo(() => {
    const variantOf = new Map<string, string>();
    for (const m of map) if (m.status === 'confirmado' && m.productId && !variantOf.has(`${m.productId}__${m.formatId}`)) variantOf.set(`${m.productId}__${m.formatId}`, m.variantId);
    return (r: SampleRow) => {
      const v = variantOf.get(`${r.productId}__${r.formatId}`);
      const cost = v ? c.costs[v] : undefined;
      if (!cost) return null;
      return c.dims.get(v!)?.kgPerUnit === 1 ? cost * r.kg : cost;
    };
  }, [map, c.costs, c.dims]);
  return <SamplesPanel extraPurchases={extra} costOf={costOf} />;
}
