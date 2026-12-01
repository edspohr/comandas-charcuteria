import { useEffect, useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCLP } from '@/lib/pricing';
import { addDays, monthsOf, dimOf, CLIENT_STATUS_LABEL, KIND_LABEL } from '@/domain/bsaleAnalytics';
import Button from '@/components/ui/Button';
import { Card, Metric, Table } from '@/components/panel/PanelUI';
import { AXIS, Ctx, Detail, GRID, TOOLTIP, WOOD, dShort, money, num, pct } from './shared';

// ---------- Ficha de detalle ----------

export function DetailDrawer({ detail, onClose, ...c }: Ctx & { detail: NonNullable<Detail>; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const since = addDays(c.today, -395);
  const keyOf = (v: string) => (detail.kind === 'producto' ? (detail.group === 'variante' ? v : dimOf(c.dims, v).productKey) : '');
  const lines = useMemo(() => c.facts.lines.filter((l) => l.date >= since && (detail.kind === 'cliente' ? l.clientId === detail.id : keyOf(l.variantId) === detail.key) && (c.f.officeId == null || l.officeId === c.f.officeId)), [c.facts, detail, since, c.f.officeId]);
  const docs = useMemo(() => (detail.kind === 'cliente' ? c.facts.docs.filter((d) => d.clientId === detail.id && d.date >= since) : []), [c.facts, detail, since]);
  const monthly = useMemo(() => {
    const m = new Map<string, { month: string; net: number; qty: number }>();
    for (const mo of monthsOf({ from: since, to: c.today })) m.set(mo, { month: mo, net: 0, qty: 0 });
    for (const l of lines) { const r = m.get(l.date.slice(0, 7)); if (r) { r.net += l.net; r.qty += l.qty; } }
    return [...m.values()].map((r) => ({ ...r, label: r.month.slice(5) + '/' + r.month.slice(2, 4) }));
  }, [lines, since, c.today]);
  const top = useMemo(() => {
    const m = new Map<string, { key: string; name: string; qty: number; net: number }>();
    for (const l of lines) {
      const [k, name] = detail.kind === 'cliente' ? [l.variantId, `${dimOf(c.dims, l.variantId).product} · ${dimOf(c.dims, l.variantId).format}`] : [l.clientId, c.clientInfo(l.clientId).name];
      const r = m.get(k) ?? { key: k, name, qty: 0, net: 0 }; r.qty += l.qty; r.net += l.net; m.set(k, r);
    }
    return [...m.values()].sort((a, b) => b.net - a.net);
  }, [lines, detail]);

  const client = detail.kind === 'cliente' ? c.clients.find((r) => r.id === detail.id) : undefined;
  const info = detail.kind === 'cliente' ? c.clientInfo(detail.id) : undefined;
  const dim = detail.kind === 'producto' ? (detail.group === 'variante' ? dimOf(c.dims, detail.key) : [...c.dims.values()].find((d) => d.productKey === detail.key)) : undefined;
  const title = detail.kind === 'cliente' ? info!.name : detail.group === 'variante' ? `${dim?.product ?? ''} · ${dim?.format ?? ''}` : dim?.product ?? 'Producto';
  const net12 = lines.reduce((s, l) => s + l.net, 0);
  const cost = lines.reduce((s, l) => s + (c.costs[l.variantId] ? c.costs[l.variantId] * l.qty : 0), 0);
  const costed = lines.reduce((s, l) => s + (c.costs[l.variantId] ? l.net : 0), 0);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-label={title}>
      <button className="absolute inset-0 bg-charcoal-900/30" aria-label="Cerrar" onClick={onClose} />
      <aside className="relative w-full max-w-xl h-full bg-white shadow-xl overflow-y-auto p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">{detail.kind === 'cliente' ? 'Cliente' : 'Producto'} · últimos 13 meses</p>
            <h2 className="text-lg font-semibold text-charcoal-900">{title}</h2>
            {info?.rut && <p className="text-xs text-charcoal-500">RUT {info.rut}{client ? ` · ${client.seller}` : ''}</p>}
            {dim && <p className="text-xs text-charcoal-500">{dim.type}</p>}
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>Cerrar</Button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Metric label="Venta 13 m" value={money(net12)} />
          <Metric label="Margen" value={costed ? pct(((costed - cost) / costed) * 100, 1) : '—'} />
          {client ? <Metric label="Ritmo" value={client.interval == null ? '—' : `${Math.round(client.interval)} d`} sub={`última ${dShort(client.last)}`} tone={client.status === 'perdido' ? 'bad' : client.status === 'en_riesgo' ? 'warn' : undefined} />
            : <Metric label="Unidades" value={num(lines.reduce((s, l) => s + l.qty, 0), 1)} />}
        </div>
        {client && <p className="text-xs text-charcoal-500">{CLIENT_STATUS_LABEL[client.status]} · {docs.filter((d) => d.kind !== 'nota_credito').length} documentos en 13 meses · ticket {formatCLP(client.ticket || (docs.length ? net12 / docs.length : 0))} · cliente desde {dShort(client.first)}</p>}
        <Card title="Mes a mes">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" stroke={AXIS} fontSize={10} tickLine={false} axisLine={false} interval={0} />
              <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v as number)} width={52} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v) => [formatCLP(v as number), 'Neto']} />
              <Bar dataKey="net" fill={WOOD} radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Table title={detail.kind === 'cliente' ? 'Qué compra' : 'Quién lo compra'} rows={top} max={25} export={{ name: `detalle-${detail.kind}`, rows: top }}
          cols={[['name', detail.kind === 'cliente' ? 'Producto' : 'Cliente'], ['qty', 'Unid.', (v) => num(v as number, 1)], ['net', 'Neto', (v) => formatCLP(v as number)]]} />
        {detail.kind === 'cliente' && docs.length > 0 && (
          <Table title="Últimos documentos" rows={[...docs].sort((a, b) => b.date.localeCompare(a.date))} max={15}
            cols={[['date', 'Fecha', (v) => dShort(v as string)], ['kind', 'Tipo', (v) => KIND_LABEL[v as keyof typeof KIND_LABEL]], ['officeId', 'Sucursal', (v) => c.officeName(v as number)], ['net', 'Neto', (v) => formatCLP(v as number)]]} />
        )}
      </aside>
    </div>
  );
}
