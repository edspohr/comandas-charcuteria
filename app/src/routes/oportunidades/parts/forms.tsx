import { useState } from 'react';
import Button from '@/components/ui/Button';
import { ACTIVITY_LABEL, LOST_REASONS, NEXT_ACTION_LABEL, type LostReason, type NextActionType } from '@/domain/opportunities';
import { addDaysIso, todayInSantiago } from '@/lib/format';
import Chip from '@/components/ui/Chip';

// Formularios de la ficha de oportunidad: actividad, próxima acción, postergar y perder.

export function ActivityForm({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: (type: 'visita' | 'llamada' | 'nota', note: string, next: { type: NextActionType; date: string } | null) => void }) {
  const [type, setType] = useState<'visita' | 'llamada' | 'nota'>('visita');
  const [note, setNote] = useState('');
  const [nextType, setNextType] = useState<NextActionType>('llamada');
  const [nextDate, setNextDate] = useState(addDaysIso(todayInSantiago(), 7));
  return (
    <div className="rounded-md border border-charcoal-100 p-3 space-y-2">
      <div className="flex gap-1.5">{(['visita', 'llamada', 'nota'] as const).map((t) => <Chip key={t} active={type === t} onClick={() => setType(t)}>{ACTIVITY_LABEL[t]}</Chip>)}</div>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="¿Qué pasó? ¿Qué dijo el cliente?" className="field text-sm w-full min-h-20 py-2" />
      <NextFields type={nextType} date={nextDate} onType={setNextType} onDate={setNextDate} label="Siguiente paso" />
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !note.trim() || !nextDate} onClick={() => onSave(type, note, { type: nextType, date: nextDate })}>{busy ? '…' : 'Guardar'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

export function NextActionForm({ busy, initial, title = 'Próxima acción', onCancel, onSave }: { busy: boolean; initial?: { type: NextActionType; date: string; note?: string }; title?: string; onCancel: () => void; onSave: (n: { type: NextActionType; date: string; note?: string }) => void }) {
  const [type, setType] = useState<NextActionType>(initial?.type ?? 'visita');
  const [date, setDate] = useState(initial?.date ?? addDaysIso(todayInSantiago(), 1));
  const [note, setNote] = useState(initial?.note ?? '');
  return (
    <div className="rounded-md border border-charcoal-100 p-3 space-y-2">
      <NextFields type={type} date={date} onType={setType} onDate={setDate} label={title} />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" className="field h-9 text-sm w-full" />
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !date} onClick={() => onSave({ type, date, ...(note.trim() ? { note: note.trim() } : {}) })}>{busy ? '…' : 'Guardar'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

export function NextFields({ type, date, onType, onDate, label }: { type: NextActionType; date: string; onType: (t: NextActionType) => void; onDate: (d: string) => void; label: string }) {
  return (
    <div>
      <p className="eyebrow mb-1">{label}</p>
      <div className="flex flex-wrap gap-2">
        <select value={type} onChange={(e) => onType(e.target.value as NextActionType)} className="field h-9 text-sm">
          {(Object.keys(NEXT_ACTION_LABEL) as NextActionType[]).map((t) => <option key={t} value={t}>{NEXT_ACTION_LABEL[t]}</option>)}
        </select>
        <input type="date" value={date} min={todayInSantiago()} onChange={(e) => onDate(e.target.value)} className="field h-9 text-sm" />
      </div>
    </div>
  );
}

export function PostponeForm({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: (until: string, note: string) => void }) {
  const tomorrow = addDaysIso(todayInSantiago(), 1);
  const [until, setUntil] = useState(addDaysIso(todayInSantiago(), 30));
  const [note, setNote] = useState('');
  return (
    <div className="rounded-md border border-charcoal-100 p-3 space-y-2">
      <p className="eyebrow">Postergar hasta</p>
      <input type="date" value={until} min={tomorrow} onChange={(e) => setUntil(e.target.value)} className="field h-9 text-sm" />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo (opcional)" className="field h-9 text-sm w-full" />
      <p className="text-[11px] text-charcoal-300">Ese día vuelve a su agenda.</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !until || until < tomorrow} onClick={() => onSave(until, note)}>{busy ? '…' : 'Postergar'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

export function LostForm({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: (r: LostReason, note: string) => void }) {
  const [reason, setReason] = useState<LostReason | ''>('');
  const [note, setNote] = useState('');
  return (
    <div className="rounded-md border border-charcoal-100 p-3 space-y-2">
      <p className="eyebrow">Motivo</p>
      <select value={reason} onChange={(e) => setReason(e.target.value as LostReason)} className="field h-9 text-sm w-full sm:max-w-xs">
        <option value="">Elija un motivo</option>
        {LOST_REASONS.map(([r, l]) => <option key={r} value={r}>{l}</option>)}
      </select>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Detalle (opcional)" className="field h-9 text-sm w-full" />
      <div className="flex gap-2">
        <Button size="sm" variant="danger" disabled={busy || !reason} onClick={() => reason && onSave(reason, note)}>{busy ? '…' : 'Marcar perdida'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}
