// Data hooks (reserved Velo file). They run when the Heyday team edits rows in the CMS.
// The portal's own writes use suppressHooks, so these only react to the team's edits.
// The hourly job (backend/funeral/jobs.js) and the portal itself repeat the same checks,
// so nothing is lost if a hook doesn't run.
import * as funeral from 'backend/funeral/core';

const log = (where, e) => console.error('[Funeral] hook ' + where + ' failed', e);

// ----- Funeral Homes -----
export function FuneralHomes_beforeInsert(item) {
    return funeral.tidyHome(item);
}

// ----- Funeral Staff: tidy the e-mail, then send the welcome e-mail -----
export function FuneralStaff_beforeInsert(item) {
    return funeral.tidyStaff(item);
}
export function FuneralStaff_beforeUpdate(item) {
    return funeral.tidyStaff(item);
}
export async function FuneralStaff_afterInsert(item) {
    try { await funeral.welcomeStaff(item); } catch (e) { log('FuneralStaff_afterInsert', e); }
    return item;
}
export async function FuneralStaff_afterUpdate(item) {
    // A row added empty first and filled in afterwards still gets its welcome e-mail.
    try { await funeral.welcomeStaff(item); } catch (e) { log('FuneralStaff_afterUpdate', e); }
    return item;
}

// ----- Funeral Orders: check stage changes and the "Unlocked" box the team uses -----
export function FuneralOrders_beforeUpdate(item) {
    try { funeral.checkTeamStage(item); } catch (e) { log('FuneralOrders_beforeUpdate', e); }
    try { funeral.checkUnlock(item); } catch (e) { log('FuneralOrders_beforeUpdate unlock', e); }
    return item;
}
export async function FuneralOrders_afterUpdate(item) {
    try { await funeral.afterTeamStage(item); } catch (e) { log('FuneralOrders_afterUpdate', e); }
    try { await funeral.afterUnlock(item); } catch (e) { log('FuneralOrders_afterUpdate unlock', e); }
    return item;
}

// ----- Funeral Proofs: adding a row is how the team sends a proof -----
export async function FuneralProofs_beforeInsert(item) {
    const orderId = funeral.refId(item.order);
    if (orderId) {
        const order = await funeral.getOrderRow(orderId);
        const problem = funeral.proofProblem(order);
        if (problem) return Promise.reject(new Error('This proof can\'t be added: ' + problem + '.'));
    }
    return item;
}
export async function FuneralProofs_afterInsert(item) {
    try { await funeral.processProof(item); } catch (e) { log('FuneralProofs_afterInsert', e); }
    return item;
}
export async function FuneralProofs_afterUpdate(item) {
    try { await funeral.processProof(item); } catch (e) { log('FuneralProofs_afterUpdate', e); }
    return item;
}
