// Connects the <heyday-portal> custom element to the backend.
// The element asks for data by firing an "rpc" event; this code calls the matching
// web method and sends the answer back through the "rpc-result" attribute.
//
// Page code (members-only "My Garden" page):
//   import { initPortal } from 'public/heyday/portal-controller';
//   $w.onReady(() => initPortal($w('#heydayPortal')));
//
// Admin setup page:
//   import { initPortal } from 'public/heyday/portal-controller';
//   $w.onReady(() => initPortal($w('#heydayAdmin'), { admin: true }));
import {
    getPortal, setupFamily, addChild, beginMemory, addUploads, completeFile, completeFiles, deleteFile, retryFile, discardMemory,
    updateStory, listMemories, getFileLink, getChild, requestBook, setReminders, getCopyQuote, startCopyOrder
} from 'backend/heyday-portal.web';
import { getAdminStatus, connectDropbox, testDropbox, addByHand, getFuneralSetup, runFuneralSetup, runFuneralSync } from 'backend/heyday-admin.web';
import { getBackendBuild, getBackendDiagnostics } from 'backend/heyday-version.web';
import { HEYDAY_BUILD } from 'public/heyday/build';
import wixLocationFrontend from 'wix-location-frontend';
import { authentication, currentMember } from 'wix-members-frontend';

// Named imports (not "import * as"): the standard way to call web methods in Velo.
const PORTAL_API = {
    getPortal, setupFamily, addChild, beginMemory, addUploads, completeFile, completeFiles, deleteFile, retryFile, discardMemory,
    updateStory, listMemories, getFileLink, getChild, requestBook, setReminders, getCopyQuote, startCopyOrder
};
const ADMIN_API = { getAdminStatus, connectDropbox, testDropbox, addByHand, getFuneralSetup, runFuneralSetup, runFuneralSync };

// Logs which build the frontend and backend are running (test sites can serve older code).
function logBuild(mode) {
    console.log('[Heyday] frontend build:', HEYDAY_BUILD, '| mode:', mode);
    getBackendBuild()
        .then(b => console.log('[Heyday] backend build: ', b, b === HEYDAY_BUILD ? '(match)' : '(MISMATCH: one side is old)'))
        .catch(e => console.error('[Heyday] backend build: could not load', e && e.message ? e.message : e));
    // TEMP debug: on the setup page, list which backend modules load.
    if (mode === 'admin') {
        getBackendDiagnostics()
            .then(rows => rows.forEach(r => console.log('[Heyday] check:', r.check, '=>', r.result)))
            .catch(e => console.error('[Heyday] diagnostics failed', e && e.message ? e.message : e));
    }
}

export function initPortal(element, options = {}) {
    logBuild(options.admin ? 'admin' : 'portal');
    const api = options.admin ? ADMIN_API : PORTAL_API;
    element.setAttribute('mode', options.admin ? 'admin' : 'portal');

    element.on('rpc', async (event) => {
        const { id, method, args } = event.detail || {};
        console.log('[Heyday] rpc ->', method);
        let reply;
        if (!Object.prototype.hasOwnProperty.call(api, method)) {
            reply = { ok: false, code: 'ERROR', message: 'Unknown action.' };
        } else {
            try {
                reply = await api[method](...(Array.isArray(args) ? args : []));
            } catch (e) {
                console.error('Heyday rpc failed:', method, e && e.message ? e.message : e);
                reply = { ok: false, code: 'ERROR', message: 'Could not reach the server. Please check your connection and try again.' };
            }
        }
        console.log('[Heyday] rpc <-', method, reply && reply.ok ? 'ok' : (reply && (reply.code + ': ' + reply.message)));
        element.setAttribute('rpc-result', JSON.stringify({ id, reply }));
    });

    element.on('navigate', (event) => {
        const url = event.detail && event.detail.url;
        if (url) wixLocationFrontend.to(url);
    });

    element.on('logout', () => {
        Promise.resolve(authentication.logout())
            .catch(() => {})
            .then(() => wixLocationFrontend.to('/'));
    });

    element.on('login', () => {
        authentication.promptLogin({ mode: 'login' }).catch(() => {});
    });

    authentication.onLogin(() => element.setAttribute('session', 'member-' + Date.now()));

    currentMember.getMember()
        .then(member => element.setAttribute('session', member ? 'member' : 'visitor'))
        .catch(() => element.setAttribute('session', 'visitor'));
}
