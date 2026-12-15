// Hourly safety net for the funeral portal (see backend/jobs.config): welcome e-mails, stage checks,
// dispatch e-mails and proofs, in case a CMS hook didn't run.
import { syncAll } from './core';

export async function syncFuneral() {
    try {
        const r = await syncAll();
        console.log('[Funeral] hourly sync', JSON.stringify(r));
    } catch (e) {
        console.error('[Funeral] hourly sync failed', e);
    }
}
