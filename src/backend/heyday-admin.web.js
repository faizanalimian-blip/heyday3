// Admin-only web methods for the Heyday setup page (connect Dropbox, check settings).
import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import * as dropbox from 'backend/heyday/dropbox';
import { readSecret } from 'backend/heyday/secrets';
import { getSettings, applyOrder, freeSlots } from 'backend/heyday/core';
import { COLLECTIONS, SETTING_KEYS, SECRET_NAMES } from 'backend/heyday/config';
import { funeralStatus, setupFuneral } from 'backend/funeral/setup';
import { syncAll } from 'backend/funeral/core';

const REQUIRED_SETTINGS = [
    SETTING_KEYS.WEEK1_START,
    SETTING_KEYS.TEAM_EMAIL,
    SETTING_KEYS.PORTAL_URL,
    SETTING_KEYS.PACKAGE_A_PRODUCT_ID,
    SETTING_KEYS.PACKAGE_B_PRODUCT_ID,
    SETTING_KEYS.BOOK_PRODUCT_ID,
    SETTING_KEYS.BOOK_PRODUCT_URL,
    SETTING_KEYS.PACKAGE_A_URL,
    SETTING_KEYS.PACKAGE_B_URL,
    SETTING_KEYS.EMAIL_ID_BOOK_REQUEST,
    SETTING_KEYS.EMAIL_ID_WEEKLY_PROMPT,
    SETTING_KEYS.DROPBOX_APP_FOLDER
];

// TEMP for testing (no admin access yet): only these logged-in members can use the setup page.
// After testing, set the methods back to Permissions.Admin and remove this list and the check.
const TEST_ADMIN_EMAILS = ['faizanalimian@gmail.com', 'sallymariemcdonald@gmail.com'];

async function assertTester() {
    const member = await currentMember.getMember({ fieldsets: ['FULL'] }).catch(() => null);
    const email = String((member && member.loginEmail) || '').trim().toLowerCase();
    if (!TEST_ADMIN_EMAILS.includes(email)) throw new Error('This page is for the Heyday team only.');
}

// Wix needs the function passed to webMethod to be written inline, so each method is
// webMethod(perm, async (...args) => run(fn, args)), not webMethod(perm, run(fn)).
async function run(fn, args) {
    try {
        await assertTester();
        return { ok: true, data: await fn(...args) };
    } catch (e) {
        console.error('Heyday admin error', e);
        return { ok: false, code: 'ERROR', message: e.message || 'Something went wrong.' };
    }
}

export const getAdminStatus = webMethod(Permissions.SiteMember, async (...args) => run(async () => {
    const hasKey = Boolean(await readSecret(SECRET_NAMES.DROPBOX_APP_KEY));
    const hasSecret = Boolean(await readSecret(SECRET_NAMES.DROPBOX_APP_SECRET));
    const connected = await dropbox.isConnected();
    const settings = await getSettings();
    const opts = { suppressAuth: true };
    const counts = {};
    for (const [label, name] of Object.entries(COLLECTIONS)) {
        try { counts[label] = await wixData.query(name).count(opts); } catch (e) { counts[label] = null; }
    }
    return {
        dropbox: {
            hasKey,
            hasSecret,
            connected,
            authorizeUrl: hasKey && hasSecret ? await dropbox.getAuthorizeUrl() : ''
        },
        settings: REQUIRED_SETTINGS.map(key => ({ key, value: settings[key] || '', ok: Boolean(settings[key]) })),
        counts
    };
}, args));

export const connectDropbox = webMethod(Permissions.SiteMember, async (...args) => run(async (code) => {
    await dropbox.connectWithCode(code);
    return true;
}, args));

// "Add by hand": the team gives a family a Package A / Package B child slot, or a book, without an
// order (gifts, phone orders, fixes, testing). It runs the same code as a paid order, so the family
// is created if it doesn't exist yet, and a book goes to the child waiting to pay for theirs.
export const addByHand = webMethod(Permissions.SiteMember, async (...args) => run(async ({ email, item } = {}) => {
    const mail = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error('Please enter the family\'s e-mail address.');
    const keys = { A: SETTING_KEYS.PACKAGE_A_PRODUCT_ID, B: SETTING_KEYS.PACKAGE_B_PRODUCT_ID, book: SETTING_KEYS.BOOK_PRODUCT_ID };
    if (!keys[item]) throw new Error('Choose Package A, Package B or Book.');
    const settings = await getSettings();
    const productId = settings[keys[item]];
    if (!productId) throw new Error(keys[item] + ' is missing in HeydaySettings.');
    if (item === 'book') {
        const fam = await wixData.query(COLLECTIONS.FAMILIES).eq('ownerEmail', mail).limit(1).find({ suppressAuth: true });
        if (!fam.items.length) throw new Error('No family with this e-mail yet. Add a package first.');
    }
    const family = await applyOrder({
        _id: 'MANUAL-' + Date.now(),
        paymentStatus: 'PAID',
        buyerInfo: { email: mail },
        lineItems: [{ catalogReference: { catalogItemId: productId }, quantity: 1 }]
    });
    if (!family) throw new Error('Nothing was added.');
    return { familyCode: family.familyCode || '', email: mail, freeSlots: freeSlots(family), bookCredits: family.bookCredits || 0 };
}, args));

// ----- Funeral home portal setup (separate from the kids' portal) -----
export const getFuneralSetup = webMethod(Permissions.SiteMember, async (...args) => run(async () => funeralStatus(), args));
export const runFuneralSetup = webMethod(Permissions.SiteMember, async (...args) => run(async (step) => setupFuneral(step), args));
export const runFuneralSync = webMethod(Permissions.SiteMember, async (...args) => run(async () => syncAll(), args));

export const testDropbox = webMethod(Permissions.SiteMember, async (...args) => run(async () => {
    const path = '/_connection-test.txt';
    await dropbox.uploadText(path, 'Heyday portal connected to Dropbox on ' + new Date().toISOString() + '\n');
    const meta = await dropbox.getMetadata(path);
    return { ok: Boolean(meta), path };
}, args));
