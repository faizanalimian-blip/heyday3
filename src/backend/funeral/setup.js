// One-time setup for the funeral portal, run from the "Funeral portal" card on the Heyday admin page.
// Creates the Funeral* CMS collections (admin-only), the stage list and missing settings.
// Safe to run again: anything that already exists is left alone.
import wixData from 'wix-data';
import { collections } from 'wix-data.v2';
import { elevate } from 'wix-auth';
import { F_COLLECTIONS, SCHEMAS, STAGES, F_SETTING_DEFAULTS, F_SETTINGS, F_EMAILS } from './config';
import { getSettings, setSetting } from './core';

const OPTS = { suppressAuth: true, suppressHooks: true };
const ADMIN_ONLY = { insert: 'ADMIN', update: 'ADMIN', remove: 'ADMIN', read: 'ADMIN' };

function api(name) {
    const fn = collections && collections[name];
    if (typeof fn !== 'function') throw new Error('Wix collections API not available: ' + name);
    return elevate(fn);
}

async function exists(id) {
    try {
        await wixData.query(id).limit(1).find(OPTS);
        return true;
    } catch (e) {
        return false;
    }
}

export async function funeralStatus() {
    const settings = await getSettings();
    const list = [];
    for (const s of SCHEMAS) {
        let count = null;
        try { count = await wixData.query(s.id).count(OPTS); } catch (e) { count = null; }
        list.push({ id: s.id, count });
    }
    const keys = Object.values(F_SETTINGS).concat(Object.values(F_EMAILS));
    return {
        collections: list,
        settings: keys.map(key => ({ key, value: settings[key] || '', ok: Boolean(settings[key]) }))
    };
}

export async function setupFuneral() {
    const log = [];
    for (const s of SCHEMAS) {
        if (await exists(s.id)) { log.push(s.id + ': already there'); continue; }
        try {
            await api('createDataCollection')({
                _id: s.id,
                displayName: s.name,
                displayField: 'title',
                fields: s.fields,
                permissions: ADMIN_ONLY
            });
            log.push(s.id + ': created');
        } catch (e) {
            console.error('[Funeral] could not create', s.id, e);
            log.push(s.id + ': FAILED (' + (e && e.message ? e.message : e) + ')');
        }
    }
    if (await exists(F_COLLECTIONS.STAGES)) {
        let added = 0;
        for (const st of STAGES) {
            const row = await wixData.get(F_COLLECTIONS.STAGES, st.key, OPTS).catch(() => null);
            if (row) {
                if (row.title !== st.title || row.position !== st.position) await wixData.update(F_COLLECTIONS.STAGES, { ...row, title: st.title, position: st.position }, OPTS);
            } else {
                await wixData.insert(F_COLLECTIONS.STAGES, { _id: st.key, title: st.title, position: st.position }, OPTS);
                added += 1;
            }
        }
        log.push('Stages: ' + (added ? added + ' added' : 'all there'));
    }
    const settings = await getSettings();
    let addedSettings = 0;
    for (const [key, value] of Object.entries(F_SETTING_DEFAULTS)) {
        if (!(key in settings)) { await setSetting(key, value); addedSettings += 1; }
    }
    log.push('Settings: ' + (addedSettings ? addedSettings + ' added' : 'all there'));
    return { log, status: await funeralStatus() };
}
