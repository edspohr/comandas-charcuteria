import { useMemo } from 'react';
import { formatCLP } from '@/lib/pricing';
import {  sellerRows } from '@/domain/bsaleAnalytics';
import { Table } from '@/components/panel/PanelUI';
import { Ctx, deltaTxt, money, num, pct } from './shared';

// ---------- Vendedores ----------

export function Vendedores(c: Ctx) {
  const rows = useMemo(() => sellerRows(c.cur.docs, c.cmp.docs, c.cur.lines, c.clients, c.dims, c.costs, c.sellerName, c.settings.storeOfficeId), [c.cur, c.cmp, c.clients, c.dims, c.costs, c.settings.storeOfficeId]);
  const risk = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of c.clients) if (r.status === 'en_riesgo' || r.status === 'perdido') m.set(r.seller, (m.get(r.seller) ?? 0) + 1);
    return m;
  }, [c.clients]);
  return (
    <div className="space-y-4">
      <p className="text-xs text-charcoal-500 max-w-3xl">Vendedor = usuario de Bsale que emitió el documento (la tienda cuenta como una vendedora más). Margen con el costo promedio de Bsale.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {rows.slice(0, 8).map((v) => (
          <div key={v.id} className="card p-4">
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-semibold text-charcoal-900 truncate">{v.name}</p>
              <p className="text-sm font-semibold text-charcoal-900 tabular-nums">{money(v.net)}</p>
            </div>
            <p className="text-[11px] text-charcoal-300 uppercase tracking-display mt-0.5">
              {pct(v.share)} de la venta · <span className={v.delta == null ? '' : v.delta >= 0 ? 'text-emerald-700' : 'text-red-700'}>{deltaTxt(v.delta)}</span>
            </p>
            <dl className="grid grid-cols-3 gap-1 mt-3 text-center text-xs">
              <div className="rounded bg-cream-100/60 py-1"><dt className="text-[9px] uppercase text-charcoal-300">Clientes</dt><dd className="font-semibold">{v.clients}</dd></div>
              <div className="rounded bg-cream-100/60 py-1"><dt className="text-[9px] uppercase text-charcoal-300">Ticket</dt><dd className="font-semibold">{money(v.ticket)}</dd></div>
              <div className="rounded bg-cream-100/60 py-1"><dt className="text-[9px] uppercase text-charcoal-300">Margen</dt><dd className="font-semibold">{pct(v.marginPct)}</dd></div>
            </dl>
            <p className="mt-2 text-[10px] uppercase tracking-display text-charcoal-500">
              {v.newClients ? `${v.newClients} nuevos · ` : ''}{risk.get(v.name) ? <span className="text-brass-700">{risk.get(v.name)} clientes en riesgo</span> : 'cartera al día'}
            </p>
          </div>
        ))}
      </div>
      <Table title="Detalle por vendedor" rows={rows} export={{ name: 'vendedores', rows }}
        cols={[['name', 'Vendedor'], ['net', 'Neto', (v) => formatCLP(v as number)], ['share', '% venta', (v) => pct(v as number, 1)], ['delta', 'Var.', (v) => deltaTxt(v as number | null)], ['docs', 'Docs'], ['ticket', 'Ticket', (v) => formatCLP(v as number)], ['clients', 'Clientes'], ['newClients', 'Nuevos'], ['kg', 'Kg', (v) => num(v as number)], ['marginPct', 'Margen', (v) => pct(v as number | null, 1)], ['storeShare', '% tienda', (v) => pct(v as number)]]} />
    </div>
  );
}
