import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, runTransaction } from 'firebase/firestore';
import { db } from './firebase';
import { describeFirestoreError } from '@/lib/errors';
import { validateProcess, type ProcessDef, type SupplyUnit } from '../../../functions/src/production/model';
export { scaleInputs, processSummary, validateProcess } from '../../../functions/src/production/model';
export type { ProcessDef, ProcessOutput, ProcessSummaryRow } from '../../../functions/src/production/model';

// Catálogo de procesos de transformación (02-12). Lo mantienen producción,
// administración y superAdmin (firestore.rules → canManageProcesses).
export function useProcesses() {
  const [state, setState] = useState<{ items: ProcessDef[]; loading: boolean; error: string | null }>({ items: [], loading: true, error: null });
  useEffect(() => onSnapshot(collection(db, 'processes'),
    s => setState({ items: s.docs.map(d => d.data() as ProcessDef).sort((a, b) => a.name.localeCompare(b.name, 'es')), loading: false, error: null }),
    e => setState({ items: [], loading: false, error: describeFirestoreError(e) })), []);
  return state;
}

export type ProcessInput = Pick<ProcessDef, 'name' | 'refLabel' | 'inputs' | 'outputs' | 'expectedYieldPct' | 'note' | 'active'>;

// Crea (sin id) o actualiza un proceso. El nombre no puede repetirse entre
// procesos activos, para que los resultados no se mezclen.
export async function saveProcess(input: ProcessInput, units: Map<string, SupplyUnit>, uid: string, existing: ProcessDef[], id?: string): Promise<ProcessDef> {
  const clean: ProcessInput = { ...input, name: input.name.trim().replace(/\s+/g, ' '), refLabel: input.refLabel.trim(), note: input.note.trim() };
  const problem = validateProcess(clean, units);
  if (problem) throw new Error(problem);
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (clean.active && existing.some(p => p.id !== id && p.active && norm(p.name) === norm(clean.name))) throw new Error(`Ya existe un proceso activo llamado «${clean.name}».`);
  const ref = id ? doc(db, 'processes', id) : doc(collection(db, 'processes'));
  const now = Date.now();
  return runTransaction(db, async tx => {
    const prev = id ? await tx.get(ref) : null;
    if (id && !prev?.exists()) throw new Error('El proceso ya no existe.');
    const def: ProcessDef = {
      ...clean, id: ref.id,
      createdAt: prev?.exists() ? prev.get('createdAt') : now,
      createdBy: prev?.exists() ? prev.get('createdBy') : uid,
      updatedAt: now, updatedBy: uid,
    };
    tx.set(ref, def);
    return def;
  });
}
