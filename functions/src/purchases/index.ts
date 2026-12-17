import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';
import { REGION } from '../common';
import { checkPin } from '../pin';
import { requireRole } from '../bsale/config';
import { cancelPurchase } from './cancel';

// Mismos perfiles que reciben o compran (firestore.rules canReceivePurchases / canOrderPurchases).
export const purchaseCancel = onCall({ region: REGION }, async (req) => {
  const { uid } = requireRole(req, ['produccion', 'despacho', 'admin', 'superAdmin'], 'anular una recepción');
  const id = String(req.data?.purchaseId ?? '');
  const reason = String(req.data?.reason ?? '').trim();
  if (!id || id.length > 300 || id.includes('/') || id.includes('__anulada_')) throw new HttpsError('invalid-argument', 'Recepción inválida.');
  if (!reason) throw new HttpsError('invalid-argument', 'Indique el motivo.');
  await checkPin(req, 'anular_recepcion', id);
  const name = (await getFirestore().doc(`users/${uid}`).get()).get('displayName') ?? uid;
  return cancelPurchase(getFirestore(), id, reason, { uid, name });
});
