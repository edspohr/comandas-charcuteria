import './common';
import { onCall, HttpsError } from 'firebase-functions/v2/https';

// Milestone 10 will replace this stub with the real Anthropic call + fallback.
// Kept here so the callable name is stable and the client can be wired ahead of time.
export const parseOrder = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Debe iniciar sesión.');
  return { fallback: true, lines: [] };
});

export { bsaleProxy } from './bsaleProxy';
export { claimInvite, adminInviteUser, adminUpdateUser, adminDeleteInvite } from './users';
export { setOwnPin, pinLogin, adminResetPin, verifyPin } from './pin';
export {
  bsaleLinkDocument, bsaleDiagnose, bsaleSyncNow, bsaleScheduledSync, bsaleWebhook, bsaleWebhookInfo,
  bsaleReceiveProduction, bsaleTransferToStore, bsaleCreateClient, bsaleUpdateClient,
  bsaleInvoicePreview, bsaleEmitInvoice, bsaleFactsBackfill, bsaleRefreshCosts, bsaleDailyCosts, bsaleConsumeSamples,
} from './bsale';
export { opportunityWonOnInvoice } from './opportunities';
export { productionStart, productionClose, productionCancel, productionSendToBsale, productionMarkManual, productionLoadDirect, supplyInitialStock } from './production';

export { purchaseCancel } from './purchases';
export { recordAppUsage } from './usage';
export { adminAssignClientOwner } from './portfolio';

export { bsaleReceivables, bsaleClientInvoices, bsaleRecordPayment } from './bsale/receivables';
