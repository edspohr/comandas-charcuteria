import { Pill } from '@/components/ui/DataTable';
import { NEXT_ACTION_LABEL, ORIGIN_LABEL, STATUS_LABEL, dueDate, isOverdue, type Opportunity } from '@/domain/opportunities';
import { formatDateShort } from '@/lib/format';
import { STATUS_TONE } from './statusTone';

// ---------- Listas ----------

export function OppList({ items, today, nameOf, showOwner, onOpen, empty }: { items: Opportunity[]; today: string; nameOf: (u?: string) => string; showOwner: boolean; onOpen: (id: string) => void; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-charcoal-300">{empty}</p>;
  return (
    <ul className="card divide-y divide-charcoal-100">
      {items.map((o) => {
        const due = dueDate(o);
        const late = isOverdue(o, today);
        return (
          <li key={o.id}>
            <button onClick={() => onOpen(o.id)} className={'w-full text-left p-3 flex items-start justify-between gap-3 hover:bg-cream-100/60 ' + (late ? 'border-l-4 border-red-500' : '')}>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-charcoal-900 truncate">{o.clientSnapshot.fantasyName ?? o.clientSnapshot.name}</p>
                <p className="text-xs text-charcoal-500 truncate">{o.title}</p>
                <p className="text-[11px] text-charcoal-300 mt-0.5">
                  {ORIGIN_LABEL[o.origin]}{showOwner ? ` · ${o.ownerUid ? nameOf(o.ownerUid) : 'sin asignar'}` : ''}{o.orderIds.length ? ` · ${o.orderIds.length} pedido${o.orderIds.length === 1 ? '' : 's'}` : ''}
                </p>
              </div>
              <div className="text-right shrink-0 space-y-1">
                <Pill tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Pill>
                {due && <p className={'text-[11px] ' + (late ? 'text-red-700 font-semibold' : 'text-charcoal-500')}>{o.status === 'postergada' ? 'Retomar' : o.nextAction ? NEXT_ACTION_LABEL[o.nextAction.type] : ''} {due === today ? 'hoy' : formatDateShort(due)}</p>}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
