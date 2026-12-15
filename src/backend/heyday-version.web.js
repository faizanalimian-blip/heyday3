// Tiny web methods with no other static imports: tell the page which backend build is live
// and which backend modules load, even if the main backend modules are broken.
import { Permissions, webMethod } from 'wix-web-module';
import { HEYDAY_BUILD } from 'public/heyday/build';

export const getBackendBuild = webMethod(Permissions.Anyone, async () => HEYDAY_BUILD);

// TEMP debug: load each module on its own and report what fails. Returns no data, only ok/error text.
const MODULES = {
    'wix-auth': () => import('wix-auth'),
    'wix-secrets-backend.v2': () => import('wix-secrets-backend.v2'),
    'wix-ecom-backend': () => import('wix-ecom-backend'),
    'wix-crm-backend': () => import('wix-crm-backend'),
    'wix-members-backend': () => import('wix-members-backend'),
    'wix-fetch': () => import('wix-fetch'),
    'wix-data': () => import('wix-data'),
    'backend/heyday/config': () => import('backend/heyday/config'),
    'backend/heyday/secrets': () => import('backend/heyday/secrets'),
    'backend/heyday/dropbox': () => import('backend/heyday/dropbox'),
    'backend/heyday/core': () => import('backend/heyday/core')
};

const msg = e => (e && e.message) ? e.message : String(e);

export const getBackendDiagnostics = webMethod(Permissions.SiteMember, async () => {
    const out = [];
    const loaded = {};
    for (const [name, load] of Object.entries(MODULES)) {
        try {
            loaded[name] = await load();
            out.push({ check: 'load ' + name, result: 'ok' });
        } catch (e) {
            out.push({ check: 'load ' + name, result: 'ERROR ' + msg(e) });
        }
    }
    const has = (name, path) => {
        let v = loaded[name];
        for (const p of path) v = v && v[p];
        out.push({ check: name + ' ' + path.join('.'), result: typeof v });
    };
    has('wix-auth', ['elevate']);
    has('wix-secrets-backend.v2', ['secrets', 'getSecretValue']);
    has('wix-secrets-backend.v2', ['secrets', 'listSecretInfo']);
    has('wix-ecom-backend', ['orders', 'searchOrders']);
    has('wix-members-backend', ['currentMember', 'getMember']);

    const tryCall = async (label, fn) => {
        try {
            const r = await fn();
            out.push({ check: label, result: 'ok ' + (r === null || r === undefined ? String(r) : typeof r) });
        } catch (e) {
            out.push({ check: label, result: 'ERROR ' + msg(e) });
        }
    };
    await tryCall('call currentMember.getMember', () => loaded['wix-members-backend'].currentMember.getMember({ fieldsets: ['FULL'] }));
    await tryCall('call readSecret(DROPBOX_APP_KEY)', async () => Boolean(await loaded['backend/heyday/secrets'].readSecret('DROPBOX_APP_KEY')));
    await tryCall('call core.getSettings', () => loaded['backend/heyday/core'].getSettings());
    return out;
});
