// Connects the <funeral-portal> custom element to the backend (same pattern as the kids' portal):
// the element fires an "rpc" event, this code calls the matching web method and sends the answer
// back through the "rpc-result" attribute.
//
// Page code (members-only "Funeral Portal" page):
//   import { initFuneralPortal } from 'public/funeral/funeral-controller';
//   $w.onReady(() => initFuneralPortal($w('#funeralPortal')));
import {
    getFuneralPortal, acceptSignupTerms, listOrders, getOrder, saveOrderDetails, savePreferences, deleteDraft, submitOrder,
    prepareUploads, confirmUploads, retryUpload, removeFile, setFileNote, getFileLink, addStory, removeStory,
    addLink, removeLink, getProofLink, respondToProof
} from 'backend/funeral-portal.web';
import { getBackendBuild } from 'backend/heyday-version.web';
import { HEYDAY_BUILD } from 'public/heyday/build';
import wixLocationFrontend from 'wix-location-frontend';
import { authentication, currentMember } from 'wix-members-frontend';

const API = {
    getFuneralPortal, acceptSignupTerms, listOrders, getOrder, saveOrderDetails, savePreferences, deleteDraft, submitOrder,
    prepareUploads, confirmUploads, retryUpload, removeFile, setFileNote, getFileLink, addStory, removeStory,
    addLink, removeLink, getProofLink, respondToProof
};

export function initFuneralPortal(element) {
    console.log('[Funeral] frontend build:', HEYDAY_BUILD);
    getBackendBuild()
        .then(b => console.log('[Funeral] backend build: ', b, b === HEYDAY_BUILD ? '(match)' : '(MISMATCH: one side is old)'))
        .catch(e => console.error('[Funeral] backend build: could not load', e && e.message ? e.message : e));

    element.on('rpc', async (event) => {
        const { id, method, args } = event.detail || {};
        let reply;
        if (!Object.prototype.hasOwnProperty.call(API, method)) {
            reply = { ok: false, code: 'ERROR', message: 'Unknown action.' };
        } else {
            try {
                reply = await API[method](...(Array.isArray(args) ? args : []));
            } catch (e) {
                console.error('[Funeral] rpc failed:', method, e && e.message ? e.message : e);
                reply = { ok: false, code: 'ERROR', message: 'Could not reach the server. Please check your connection and try again.' };
            }
        }
        if (!reply || !reply.ok) console.warn('[Funeral] rpc', method, reply && (reply.code + ': ' + reply.message));
        element.setAttribute('rpc-result', JSON.stringify({ id, reply }));
    });

    element.on('logout', () => {
        Promise.resolve(authentication.logout()).catch(() => {}).then(() => wixLocationFrontend.to('/'));
    });
    element.on('login', () => {
        authentication.promptLogin({ mode: 'login' }).catch(() => {});
    });
    authentication.onLogin(() => element.setAttribute('session', 'member-' + Date.now()));

    // ?order=<id> in the e-mail links opens that order straight away.
    const query = wixLocationFrontend.query || {};
    if (query.order) element.setAttribute('open-order', String(query.order));

    currentMember.getMember()
        .then(member => element.setAttribute('session', member ? 'member' : 'visitor'))
        .catch(() => element.setAttribute('session', 'visitor'));
}
