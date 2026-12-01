import { useMemo } from 'react';
import { teamSummary, type Opportunity } from '@/domain/opportunities';

export function TeamView({ opportunities, today, nameOf, onPick }: { opportunities: Opportunity[]; today: string; nameOf: (u?: string) => string; onPick: (uid: string) => void }) {
  const since = useMemo(() => Date.now() - 90 * 86_400_000, []);
  const rows = useMemo(() => teamSummary(opportunities, today, since), [opportunities, today, since]);
  if (rows.length === 0) return <p className="text-sm text-charcoal-300">Todavía no hay oportunidades.</p>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-display text-charcoal-300">
            <th className="p-3">Ejecutivo</th><th className="p-3 text-right">Abiertas</th><th className="p-3 text-right">Vencidas</th><th className="p-3 text-right">Postergadas</th>
            <th className="p-3 text-right">Ganadas</th><th className="p-3 text-right">Perdidas</th><th className="p-3 text-right">Conversión</th><th className="p-3 text-right">Muestras</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-charcoal-100">
          {rows.map((r) => (
            <tr key={r.uid} onClick={() => onPick(r.uid)} className="cursor-pointer hover:bg-cream-100/60">
              <td className="p-3 font-semibold text-charcoal-900">{r.uid ? nameOf(r.uid) : 'Sin asignar'}</td>
              <td className="p-3 text-right">{r.open}</td>
              <td className={'p-3 text-right ' + (r.overdue ? 'text-red-700 font-semibold' : '')}>{r.overdue}</td>
              <td className="p-3 text-right">{r.postponed}</td>
              <td className="p-3 text-right">{r.won}</td>
              <td className="p-3 text-right">{r.lost}</td>
              <td className="p-3 text-right">{r.conversion == null ? '—' : `${Math.round(r.conversion * 100)} %`}</td>
              <td className="p-3 text-right">{r.samples}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-charcoal-300 p-3 border-t border-charcoal-100">Ganadas, perdidas, conversión y muestras: últimos 90 días. Toque un ejecutivo para ver sus abiertas.</p>
    </div>
  );
}
