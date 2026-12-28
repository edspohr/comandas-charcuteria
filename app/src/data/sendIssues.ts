import { collection, doc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { BUILD_LABEL } from '@/lib/buildInfo';

// Bitácora de envíos de pedido con problemas o lentos (28-12). Sin datos del
// cliente ni del pedido. Si no hay señal, Firestore la guarda en el equipo y
// la sube después; nunca detiene ni hace fallar el envío.
export interface SendIssue { stage: 'pin' | 'pedido'; outcome: 'error' | 'sin_respuesta' | 'lento'; ms: number; requestId: string; error?: unknown }

export function logSendIssue(uid: string, i: SendIssue): void {
  try {
    const ref = doc(collection(db, 'sendIssues'));
    const e = i.error as { code?: string; message?: string } | undefined;
    const net = (navigator as unknown as { connection?: { effectiveType?: string } }).connection?.effectiveType;
    void setDoc(ref, {
      by: uid, at: Date.now(), stage: i.stage, outcome: i.outcome, ms: Math.round(i.ms), requestId: i.requestId,
      code: String(e?.code ?? '').slice(0, 80), message: String(e?.message ?? '').slice(0, 300),
      online: navigator.onLine !== false, network: net ?? '', build: BUILD_LABEL, device: navigator.userAgent.slice(0, 200),
    }).catch((err) => console.warn('[envío] bitácora', err));
  } catch (err) { console.warn('[envío] bitácora', err); }
}
