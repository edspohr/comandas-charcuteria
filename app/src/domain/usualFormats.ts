import type { Order, Product } from './types';
export function usualFormats(orders: Order[], products: Product[]): Map<string, { formatId: string; date: number }> {
  const out = new Map<string, { formatId: string; date: number }>();
  for (const order of [...orders].filter(o => !o.deleted && o.status !== 'anulado').sort((a, b) => b.createdAt - a.createdAt)) {
    for (const line of order.lines) {
      if (line.sample || line.trozoGrams || out.has(line.productId)) continue;
      const p = products.find(p => p.id === line.productId && p.active && !p.discontinued && p.sellable !== false);
      if (p?.formats.some(f => f.formatId === line.formatId)) out.set(line.productId, { formatId: line.formatId, date: order.createdAt });
    }
  }
  return out;
}

// Historial de compras del cliente en Bsale (12-11, Juan: «que guarde el
// formato, sachet 200 gr, según lo que el cliente pidió antes»). Comandas
// partió en limpio el 07-12, así que las facturas de Bsale completan lo que
// aún no está en los pedidos: formato más reciente por producto y cuántas
// veces lo compró. Notas de crédito no cuentan.
export interface BsaleBuy { variantId: string; clientId: string; date: string; qty: number; kind: string }
export function usualFromBsale(lines: BsaleBuy[], bsaleClientId: string | undefined, map: Array<{ variantId: string; productId?: string; formatId?: string; status: string }>, products: Product[]): { formats: Map<string, { formatId: string; date: number }>; times: Map<string, number> } {
  const formats = new Map<string, { formatId: string; date: number }>();
  const times = new Map<string, number>();
  if (!bsaleClientId) return { formats, times };
  const byVariant = new Map(map.filter((m) => m.status === 'confirmado' && m.productId && m.formatId).map((m) => [String(m.variantId), m]));
  const sellable = new Map(products.filter((p) => p.active && !p.discontinued && p.sellable !== false).map((p) => [p.id, p]));
  const mine = lines.filter((l) => String(l.clientId) === String(bsaleClientId) && l.qty > 0 && l.kind !== 'nota_credito').sort((a, b) => b.date.localeCompare(a.date));
  const seenDocDay = new Set<string>();
  for (const l of mine) {
    const m = byVariant.get(String(l.variantId));
    const p = m && sellable.get(m.productId!);
    if (!p || !p.formats.some((f) => f.formatId === m!.formatId)) continue;
    if (!formats.has(p.id)) formats.set(p.id, { formatId: m!.formatId!, date: Date.parse(`${l.date}T12:00:00Z`) });
    const k = `${p.id}|${l.date}`;
    if (!seenDocDay.has(k)) { seenDocDay.add(k); times.set(p.id, (times.get(p.id) ?? 0) + 1); }
  }
  return { formats, times };
}
