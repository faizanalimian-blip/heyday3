// Heyday Members Portal – core data logic.
// All collections are admin-only; this module reads/writes them with suppressAuth,
// and every public entry point checks that the record belongs to the logged-in family.
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import { orders, checkout } from 'wix-ecom-backend';
import { contacts, triggeredEmails } from 'wix-crm-backend';
import { elevate } from 'wix-auth';
import { LIMITS, COLLECTIONS, CHILD_STATUS, FILE_STATE, SETTING_KEYS, COPY_DEFAULTS, STORES_APP_ID } from './config';
import * as dropbox from './dropbox';

const OPTS = { suppressAuth: true };
function elevatedCheckout(method, ...args) {
    if (!checkout || typeof checkout[method] !== 'function') throw new Error('Wix checkout API not available: ' + method);
    return elevate(checkout[method])(...args);
}
// Elevate at call time (not at load time) so a missing API can't break the whole module.
function elevatedSearchOrders(...args) {
    if (!orders || typeof orders.searchOrders !== 'function') throw new Error('Wix orders API not available: searchOrders');
    return elevate(orders.searchOrders)(...args);
}

// ---------- small helpers ----------

export class PortalError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

function pad(n, len) {
    return String(n).padStart(len, '0');
}

function isoDate(value) {
    const s = String(value || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

export function localDateIn(timeZone) {
    try {
        return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) {
        return new Date().toISOString().slice(0, 10);
    }
}

// Week 1 starts on WEEK1_START. Before that the welcome prompt shows (week 0).
// After week 52 the schedule repeats.
export function weekNumberFor(localDate, week1Start) {
    const d = isoDate(localDate);
    const s = isoDate(week1Start);
    if (!d || !s) return 0;
    const days = Math.floor((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) -
        Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))) / 86400000);
    if (days < 0) return 0;
    return (Math.floor(days / 7) % 52) + 1;
}

async function findAll(query) {
    let res = await query.limit(1000).find(OPTS);
    const items = res.items.slice();
    while (res.hasNext()) {
        res = await res.next();
        items.push(...res.items);
    }
    return items;
}

// ---------- settings ----------

export async function getSettings() {
    const items = await findAll(wixData.query(COLLECTIONS.SETTINGS));
    const map = {};
    items.forEach(i => { if (i.key) map[String(i.key).trim()] = i.value == null ? '' : String(i.value).trim(); });
    return map;
}

async function setSetting(key, value) {
    const res = await wixData.query(COLLECTIONS.SETTINGS).eq('key', key).limit(1).find(OPTS);
    if (res.items[0]) {
        await wixData.update(COLLECTIONS.SETTINGS, { ...res.items[0], value: String(value) }, OPTS);
    } else {
        await wixData.insert(COLLECTIONS.SETTINGS, { key, value: String(value) }, OPTS);
    }
}

async function nextNumber(key, start) {
    const settings = await getSettings();
    const current = parseInt(settings[key], 10);
    const n = Number.isFinite(current) && current > 0 ? current : start;
    await setSetting(key, n + 1);
    return n;
}

// ---------- families ----------

async function getMember() {
    const member = await currentMember.getMember({ fieldsets: ['FULL'] });
    if (!member) throw new PortalError('NOT_LOGGED_IN', 'Please log in to open your portal.');
    const email = String(member.loginEmail || '').trim().toLowerCase();
    const firstName = (member.contactDetails && member.contactDetails.firstName) || '';
    return { id: member._id, email, firstName };
}

async function ensureFamilyCode(family) {
    if (family.familyCode) return family;
    const n = await nextNumber(SETTING_KEYS.NEXT_FAMILY_NUMBER, 101);
    family.familyCode = 'H' + pad(n, 4);
    if (family.familyName) family.folderName = family.familyCode + '_' + dropbox.safeName(family.familyName, 30);
    return wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
}

function lineItemsSummary(order, settings) {
    let packageA = 0;
    let packageB = 0;
    let book = 0;
    (order.lineItems || []).forEach(li => {
        const id = li.catalogReference && li.catalogReference.catalogItemId;
        const name = String((li.productName && li.productName.original) || '').toLowerCase();
        const qty = li.quantity || 1;
        const is = (settingKey, nameRe) => (settings[settingKey] ? id === settings[settingKey] : nameRe.test(name));
        if (is(SETTING_KEYS.PACKAGE_A_PRODUCT_ID, /package\s*a\b/)) packageA += qty;
        else if (is(SETTING_KEYS.PACKAGE_B_PRODUCT_ID, /package\s*b\b/)) packageB += qty;
        else if (is(SETTING_KEYS.BOOK_PRODUCT_ID, /heyday book/)) book += 1;
    });
    return { packageA, packageB, book };
}

// Apply a paid order to the buyer's family (idempotent: each order is applied once).
export async function applyOrder(order) {
    if (!order || order.paymentStatus !== 'PAID') return null;
    const orderId = order._id || order.id;
    const email = String((order.buyerInfo && order.buyerInfo.email) || '').trim().toLowerCase();
    if (!orderId || !email) return null;

    // Extra copies of a child's book: a checkout we created ourselves (handled before the normal
    // book logic, because it uses the same Heyday Book product).
    if (await applyCopyOrder(order, orderId)) return null;

    const settings = await getSettings();
    const items = lineItemsSummary(order, settings);
    if (!items.packageA && !items.packageB && !items.book) return null;

    const existing = await wixData.query(COLLECTIONS.FAMILIES).eq('ownerEmail', email).limit(1).find(OPTS);
    let family = existing.items[0];
    const applied = family && Array.isArray(family.orderIds) ? family.orderIds : [];
    if (applied.includes(orderId)) return family;

    // Each package bought is one child slot of that type; it is tied to a child when the child is added.
    const newSlots = []
        .concat(Array.from({ length: items.packageA }, () => ({ package: 'A', orderId, childId: '' })))
        .concat(Array.from({ length: items.packageB }, () => ({ package: 'B', orderId, childId: '' })));
    const contact = order.billingInfo && order.billingInfo.contactDetails;

    if (!family) {
        if (!newSlots.length) return null; // a book on its own doesn't open a portal
        const n = await nextNumber(SETTING_KEYS.NEXT_FAMILY_NUMBER, 101);
        family = await wixData.insert(COLLECTIONS.FAMILIES, {
            familyCode: 'H' + pad(n, 4),
            familyName: (contact && contact.lastName) || '',
            ownerEmail: email,
            memberId: (order.buyerInfo && order.buyerInfo.memberId) || '',
            slots: newSlots,
            childSlots: newSlots.length,
            bookCredits: 0,
            orderIds: [orderId],
            emailReminders: true,
            reminderDay: 1,
            reminderTime: '09:00',
            timezone: 'Pacific/Auckland'
        }, OPTS);
        if (!items.book) return family;
    } else {
        family.slots = familySlots(family).concat(newSlots);
        family.childSlots = family.slots.length;
        family.orderIds = applied.concat(orderId);
    }
    if (items.book) await applyBookPurchase(family);
    return wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
}

// A book bought (Package B balance) goes to the child who tapped "Create My Book",
// so a credit can't drift to a sibling. A book bought without that step is kept as a spare.
async function applyBookPurchase(family) {
    const childId = family.pendingBookChildId;
    const child = childId ? await wixData.get(COLLECTIONS.CHILDREN, childId, OPTS) : null;
    if (child && child.familyId === family._id && !hasBook(child)) {
        child.bookPaid = true;
        await wixData.update(COLLECTIONS.CHILDREN, child, OPTS);
        family.pendingBookChildId = '';
    } else {
        family.bookCredits = (family.bookCredits || 0) + 1;
    }
}

// ---------- packages ----------
// Package A: portal + book paid in full. Package B: portal now, the rest of the book at "Create My Book".
export const PACKAGE_LABEL = { A: 'Package A (book included)', B: 'Package B (book paid at Create My Book)' };

function familySlots(family) {
    return Array.isArray(family.slots) ? family.slots.slice() : [];
}

export function freeSlots(family) {
    const free = { A: 0, B: 0 };
    familySlots(family).forEach(s => { if (!s.childId && free[s.package] !== undefined) free[s.package] += 1; });
    return free;
}

function hasBook(child) {
    return Boolean(child.bookPaid || child.bookCreditUsed);
}

// Safety net if the order event was missed: look for paid orders for this e-mail.
async function activateFromOrders(email) {
    try {
        const res = await elevatedSearchOrders({
            filter: { 'buyerInfo.email': { $eq: email }, paymentStatus: { $eq: 'PAID' } },
            cursorPaging: { limit: 100 }
        });
        let family = null;
        for (const order of (res && res.orders) || []) {
            family = (await applyOrder(order)) || family;
        }
        return family;
    } catch (e) {
        console.error('Heyday: order lookup failed', e);
        return null;
    }
}

// refreshOrders: also apply paid orders the event may have missed (used when the
// portal opens and before a book request, not on every call).
export async function getFamilyForCurrentMember({ refreshOrders } = {}) {
    const member = await getMember();
    let res = await wixData.query(COLLECTIONS.FAMILIES).eq('memberId', member.id).limit(1).find(OPTS);
    let family = res.items[0];
    if (!family && member.email) {
        res = await wixData.query(COLLECTIONS.FAMILIES).eq('ownerEmail', member.email).limit(1).find(OPTS);
        family = res.items[0];
        if (!family) family = await activateFromOrders(member.email);
        if (family && family.memberId !== member.id) {
            family.memberId = member.id;
            family = await wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
        }
    } else if (family && refreshOrders) {
        // Pick up any newer paid orders (e.g. a book bought by a Package A family).
        const before = (family.orderIds || []).length;
        if (member.email) await activateFromOrders(member.email);
        const fresh = await wixData.get(COLLECTIONS.FAMILIES, family._id, OPTS);
        if (fresh && (fresh.orderIds || []).length !== before) family = fresh;
    }
    if (family) family = await ensureFamilyCode(family);
    return { member, family };
}

export async function requireFamily(options) {
    const { member, family } = await getFamilyForCurrentMember(options);
    if (!family) throw new PortalError('NO_FAMILY', 'We could not find a Heyday purchase for this e-mail address.');
    return { member, family };
}

// ---------- children ----------

async function ensureChildFolder(child, family) {
    if (child.childCode && child.folderName) return child;
    if (!child.childCode) {
        const n = await nextNumber(SETTING_KEYS.NEXT_CHILD_NUMBER, 101);
        child.childCode = 'C' + pad(n, 4);
    }
    child.folderName = dropbox.safeName(child.firstName, 20) + '_' + child.childCode;
    if (!child.familyId) child.familyId = family._id;
    if (!child.status) child.status = CHILD_STATUS.COLLECTING;
    return wixData.update(COLLECTIONS.CHILDREN, child, OPTS);
}

export async function listChildren(family) {
    const items = await findAll(wixData.query(COLLECTIONS.CHILDREN).eq('familyId', family._id).ascending('_createdDate'));
    const out = [];
    for (const c of items) out.push(await ensureChildFolder(c, family));
    return out;
}

export async function requireChild(family, childId) {
    const child = childId ? await wixData.get(COLLECTIONS.CHILDREN, childId, OPTS) : null;
    if (!child || child.familyId !== family._id) {
        throw new PortalError('NOT_FOUND', 'That child profile is not part of your family.');
    }
    return ensureChildFolder(child, family);
}

function assertCollecting(child) {
    if ((child.status || CHILD_STATUS.COLLECTING) !== CHILD_STATUS.COLLECTING) {
        throw new PortalError('LOCKED', child.firstName + "'s book has been requested, so their memories are locked. Contact the Heyday team if you need to make changes.");
    }
}

export async function addChild(family, { firstName, birthday, packageType }) {
    const name = String(firstName || '').trim();
    if (!name) throw new PortalError('INVALID', "Please add your child's first name.");
    const free = freeSlots(family);
    if (!free.A && !free.B) {
        throw new PortalError('NO_SLOT', 'To add another child, please purchase another Heyday package or contact the Heyday team.');
    }
    let pkg = packageType === 'A' || packageType === 'B' ? packageType : '';
    if (pkg && !free[pkg]) throw new PortalError('INVALID', 'There is no Package ' + pkg + ' left to use. Please choose the other package.');
    if (!pkg) {
        if (free.A && free.B) throw new PortalError('CHOOSE_PACKAGE', 'Please choose which package this child is for.');
        pkg = free.A ? 'A' : 'B';
    }
    const n = await nextNumber(SETTING_KEYS.NEXT_CHILD_NUMBER, 101);
    const childCode = 'C' + pad(n, 4);
    const child = await wixData.insert(COLLECTIONS.CHILDREN, {
        familyId: family._id,
        firstName: name,
        birthday: isoDate(birthday) || '',
        childCode,
        folderName: dropbox.safeName(name, 20) + '_' + childCode,
        status: CHILD_STATUS.COLLECTING,
        package: pkg,
        bookPaid: pkg === 'A'
    }, OPTS);
    const slots = familySlots(family);
    const slot = slots.find(s => !s.childId && s.package === pkg);
    slot.childId = child._id;
    family.slots = slots;
    await wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
    return child;
}

export async function setFamilyName(family, familyName) {
    const name = String(familyName || '').trim();
    if (!name) throw new PortalError('INVALID', 'Please add your family name.');
    family.familyName = name;
    family.folderName = family.familyCode + '_' + dropbox.safeName(name, 30);
    return wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
}

// ---------- usage / trackers ----------

async function sumFiles(childId, state, sinceDate) {
    let filter = wixData.filter().eq('childId', childId).eq('state', state);
    if (sinceDate) filter = filter.ge('_createdDate', sinceDate);
    const res = await wixData.aggregate(COLLECTIONS.FILES)
        .filter(filter)
        .group('kind')
        .count()
        .sum('durationSec', 'seconds')
        .run(OPTS);
    const out = { photo: 0, video: 0, voice: 0, seconds: 0 };
    (res.items || []).forEach(row => {
        const kind = row.kind || (row._id && typeof row._id === 'object' ? row._id.kind : row._id);
        if (out[kind] !== undefined) out[kind] = row.count || 0;
        if (kind === 'video' || kind === 'voice') out.seconds += row.seconds || 0;
    });
    return out;
}

export async function childUsage(childId, { includePending } = {}) {
    const saved = await sumFiles(childId, FILE_STATE.SAVED);
    const usage = {
        photos: saved.photo,
        recordings: saved.video + saved.voice,
        recordingSeconds: Math.round(saved.seconds)
    };
    if (includePending) {
        const since = new Date(Date.now() - LIMITS.PENDING_UPLOAD_MINUTES * 60000);
        const pending = await sumFiles(childId, FILE_STATE.PENDING, since);
        usage.photos += pending.photo;
        usage.recordings += pending.video + pending.voice;
        usage.recordingSeconds += Math.round(pending.seconds);
    }
    return usage;
}

export async function childSummary(child) {
    const usage = await childUsage(child._id);
    return {
        _id: child._id,
        firstName: child.firstName,
        childCode: child.childCode,
        status: child.status || CHILD_STATUS.COLLECTING,
        package: child.package || '',
        bookPaid: hasBook(child),
        extraCopies: child.extraCopies || 0,
        requestedDate: child.requestedDate || null,
        usage
    };
}

// ---------- prompts ----------

export async function listReleasedPrompts(week) {
    const all = await findAll(wixData.query(COLLECTIONS.PROMPTS).eq('active', true).ascending('number'));
    return all
        .filter(p => p.week === undefined || p.week === null || p.week === '' || Number(p.week) <= Math.max(week, 0))
        .map(p => ({
            _id: p._id,
            number: p.number || '',
            week: p.week === undefined || p.week === null || p.week === '' ? null : Number(p.week),
            title: p.title || '',
            activity: p.activity || '',
            reminderLine: p.reminderLine || '',
            memoryType: p.memoryType || 'Any'
        }));
}

export function pickPromptOfWeek(prompts, week) {
    const exact = prompts.find(p => p.week === week);
    if (exact) return exact;
    if (week === 0) return null;
    // Nothing scheduled this week: use a spare so families always have a prompt.
    const spares = prompts.filter(p => p.week === null);
    return spares.length ? spares[(week - 1) % spares.length] : null;
}

// ---------- memories & uploads ----------

function storyText({ child, memory }) {
    const heading = memory.promptNumber
        ? 'Prompt: ' + memory.promptNumber + ' – ' + memory.promptTitle
        : 'Own memory: ' + memory.title;
    return heading + '\nDate: ' + memory.memoryDate + '\nChild: ' + child.firstName + '\n\n' + (memory.story || '') + '\n';
}

// Shown when Dropbox can't be used. Nothing has been saved when this is thrown.
const UPLOADS_PAUSED = 'Uploads are paused for a moment, so your memory hasn\'t been saved yet. Please try again in a few minutes. ' +
    'If it keeps happening, contact the Heyday team.';

async function assertDropboxReady() {
    try {
        await dropbox.ensureReady();
    } catch (e) {
        console.error('Heyday: Dropbox not ready', e);
        throw new PortalError('UPLOADS_PAUSED', UPLOADS_PAUSED);
    }
}

async function countInFolder(collection, folderPath, extra) {
    let q = wixData.query(collection).eq('folderPath', folderPath);
    if (extra) q = extra(q);
    return q.count(OPTS);
}

export async function beginMemory(family, payload) {
    const child = await requireChild(family, payload.childId);
    assertCollecting(child);
    if (!family.folderName) throw new PortalError('SETUP', 'Please finish setting up your family first.');

    const memoryDate = isoDate(payload.memoryDate) || new Date().toISOString().slice(0, 10);
    const story = String(payload.story || '').trim().slice(0, 20000);
    const files = Array.isArray(payload.files) ? payload.files : [];

    // Related prompt (required) or "My own memory" with a short title.
    let prompt = null;
    let title = '';
    if (payload.promptId) {
        prompt = await wixData.get(COLLECTIONS.PROMPTS, payload.promptId, OPTS);
        if (!prompt || prompt.active === false) throw new PortalError('INVALID', 'Please choose a prompt for this memory.');
    } else {
        title = String(payload.title || '').trim().slice(0, 60);
        if (!title) throw new PortalError('INVALID', 'Please add a short title for your own memory.');
    }
    if (!files.length && !story) throw new PortalError('INVALID', 'Add a photo, a recording or a few words first.');

    // Validate every file and the limits up front (saved + uploads in progress), even though
    // only the first batch is prepared in this call.
    const checked = cleanFileList(files);
    await assertRoom(child, checked);

    // Make sure Dropbox works before anything is created.
    await assertDropboxReady();

    // Folder: /H0142_Harrison/Emmy_C0187/P007_Title  or  .../M_2026-10-12_Summer-holiday
    const promptNumber = prompt ? String(prompt.number || '').trim() : '';
    const memoryFolder = prompt
        ? (promptNumber || 'P') + '_' + dropbox.safeName(prompt.title, 40)
        : 'M_' + memoryDate + '_' + dropbox.safeName(title, 40);
    const childBase = '/' + family.folderName + '/' + child.folderName;
    const folderPath = childBase + '/' + memoryFolder;
    const namePrefix = namePrefixFor(child, { promptId: prompt ? prompt._id : '', promptNumber, memoryDate });

    // Everything below is undone if any step fails, so no broken or empty memories are left behind.
    const created = { memoryId: null, fileIds: [], storyPath: '' };
    try {
        const memory = await wixData.insert(COLLECTIONS.MEMORIES, {
            familyId: family._id,
            childId: child._id,
            promptId: prompt ? prompt._id : '',
            promptNumber,
            promptTitle: prompt ? prompt.title : '',
            title,
            memoryDate,
            story,
            folderPath,
            folderName: memoryFolder,
            storyPath: ''
        }, OPTS);
        created.memoryId = memory._id;

        if (story) {
            const storiesBefore = await countInFolder(COLLECTIONS.MEMORIES, folderPath, q => q.ne('storyPath', '').eq('memoryDate', memoryDate));
            memory.storyPath = folderPath + '/' + namePrefix + 'story' + (storiesBefore ? '-' + (storiesBefore + 1) : '') + '.txt';
            await dropbox.uploadText(memory.storyPath, storyText({ child, memory }));
            created.storyPath = memory.storyPath;
            await wixData.update(COLLECTIONS.MEMORIES, memory, OPTS);
        }

        // Only the first batch here; the page asks for the rest with addUploads() as it goes.
        const uploads = await prepareUploads(family, child, memory, checked.cleanFiles.slice(0, LIMITS.UPLOAD_BATCH));
        return { memoryId: memory._id, uploads, total: checked.cleanFiles.length };
    } catch (e) {
        console.error('Heyday: could not start memory, rolling back', e);
        await rollbackMemory(created);
        if (e instanceof PortalError) throw e;
        throw new PortalError('UPLOADS_PAUSED', UPLOADS_PAUSED);
    }
}

// Checks file kinds, sizes and lengths. Returns the cleaned list and how much it adds.
function cleanFileList(files) {
    let newPhotos = 0;
    let newRecordings = 0;
    let newSeconds = 0;
    const cleanFiles = files.map(f => {
        const kind = ['photo', 'video', 'voice'].includes(f && f.kind) ? f.kind : null;
        if (!kind) throw new PortalError('INVALID', 'Only photos, videos and voice recordings can be uploaded.');
        const size = Number(f.size) || 0;
        if (size <= 0 || size > LIMITS.MAX_FILE_BYTES) throw new PortalError('TOO_BIG', 'Each file must be smaller than 150 MB.');
        let durationSec = 0;
        if (kind !== 'photo') {
            const d = Number(f.duration);
            durationSec = Number.isFinite(d) && d > 0 ? d : LIMITS.MAX_RECORDING_SECONDS_EACH;
            if (durationSec > LIMITS.MAX_RECORDING_SECONDS_EACH + 1) {
                throw new PortalError('TOO_LONG', 'Videos and voice notes can be up to 90 seconds each.');
            }
            newRecordings += 1;
            newSeconds += durationSec;
        } else {
            newPhotos += 1;
        }
        const ext = String(f.ext || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || (kind === 'photo' ? 'jpg' : kind === 'video' ? 'mp4' : 'm4a');
        return { kind, size, durationSec: Math.round(durationSec), ext };
    });
    return { cleanFiles, newPhotos, newRecordings, newSeconds };
}

// Throws if the new files don't fit in the child's book (saved + uploads in progress).
async function assertRoom(child, { newPhotos, newRecordings, newSeconds }) {
    const usage = await childUsage(child._id, { includePending: true });
    if (usage.photos + newPhotos > LIMITS.MAX_PHOTOS) {
        const left = Math.max(LIMITS.MAX_PHOTOS - usage.photos, 0);
        throw new PortalError('LIMIT', left ? 'There is room for ' + left + ' more photos in ' + child.firstName + "'s book." : child.firstName + "'s book is full (300 photos).");
    }
    if (usage.recordings + newRecordings > LIMITS.MAX_RECORDINGS) {
        throw new PortalError('LIMIT', child.firstName + ' can have up to ' + LIMITS.MAX_RECORDINGS + ' videos and voice notes in total.');
    }
    if (usage.recordingSeconds + newSeconds > LIMITS.MAX_RECORDING_SECONDS_TOTAL) {
        const left = Math.max(LIMITS.MAX_RECORDING_SECONDS_TOTAL - usage.recordingSeconds, 0);
        throw new PortalError('LIMIT', 'There are ' + Math.floor(left / 60) + ' minutes ' + (left % 60) + ' seconds of recording time left for ' + child.firstName + '.');
    }
}

// 2026-10-14_Emmy_P007_  or  2026-10-14_Emmy_M_
function namePrefixFor(child, memory) {
    const tag = memory.promptId ? (String(memory.promptNumber || '').trim() || 'P') : 'M';
    return memory.memoryDate + '_' + dropbox.safeName(child.firstName, 20) + '_' + tag + '_';
}

// Runs fn over items, at most `limit` at a time, keeping the order. If one fails, no new ones
// start, the running ones finish, then the first error is thrown (so nothing is left half-done).
async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    let failure = null;
    async function worker() {
        while (!failure && next < items.length) {
            const i = next;
            next += 1;
            try {
                results[i] = await fn(items[i], i);
            } catch (e) {
                if (!failure) failure = e;
            }
        }
    }
    const workers = [];
    for (let w = 0; w < Math.min(limit, items.length); w += 1) workers.push(worker());
    await Promise.all(workers);
    if (failure) throw failure;
    return results;
}

// Creates the file records and Dropbox upload links for one batch. If anything fails, the
// records made in this batch are removed again and the error is thrown.
async function prepareUploads(family, child, memory, cleanFiles) {
    if (!cleanFiles.length) return [];
    const folderPath = memory.folderPath;
    const namePrefix = namePrefixFor(child, memory);
    const seq = {};
    for (const kind of Array.from(new Set(cleanFiles.map(f => f.kind)))) {
        seq[kind] = await countInFolder(COLLECTIONS.FILES, folderPath, q => q.eq('kind', kind));
    }
    const planned = cleanFiles.map(f => {
        seq[f.kind] += 1;
        const fileName = namePrefix + f.kind + '-' + pad(seq[f.kind], 2) + '.' + f.ext;
        return { f, fileName, dropboxPath: folderPath + '/' + fileName };
    });
    const createdIds = [];
    try {
        return await mapLimit(planned, LIMITS.UPLOAD_CONCURRENCY, async ({ f, fileName, dropboxPath }) => {
            const record = await wixData.insert(COLLECTIONS.FILES, {
                familyId: family._id,
                childId: child._id,
                memoryId: memory._id,
                kind: f.kind,
                fileName,
                folderPath,
                dropboxPath,
                sizeBytes: f.size,
                durationSec: f.durationSec,
                state: FILE_STATE.PENDING,
                thumb: ''
            }, OPTS);
            createdIds.push(record._id);
            const uploadUrl = await dropbox.getTemporaryUploadLink(dropboxPath);
            return { fileId: record._id, fileName, uploadUrl };
        });
    } catch (e) {
        for (const id of createdIds) {
            try { await wixData.remove(COLLECTIONS.FILES, id, OPTS); } catch (err) { console.error('Heyday rollback: file', id, err); }
        }
        throw e;
    }
}

// Next batch of files for a memory that's being saved. Only the first UPLOAD_BATCH files of
// the list are prepared; the page calls again with the rest.
export async function addUploads(family, { memoryId, files } = {}) {
    const memory = memoryId ? await wixData.get(COLLECTIONS.MEMORIES, memoryId, OPTS) : null;
    if (!memory || memory.familyId !== family._id) throw new PortalError('NOT_FOUND', 'That memory is not part of your family.');
    const child = await requireChild(family, memory.childId);
    assertCollecting(child);
    const list = Array.isArray(files) ? files.slice(0, LIMITS.UPLOAD_BATCH) : [];
    if (!list.length) return { uploads: [] };
    const checked = cleanFileList(list);
    await assertRoom(child, checked);
    await assertDropboxReady();
    try {
        return { uploads: await prepareUploads(family, child, memory, checked.cleanFiles) };
    } catch (e) {
        console.error('Heyday: could not prepare more uploads', e);
        if (e instanceof PortalError) throw e;
        throw new PortalError('UPLOADS_PAUSED', 'We couldn\'t get the rest of your files ready. Please try them again in a few minutes.');
    }
}

// Best effort: remove what a failed beginMemory created.
async function rollbackMemory({ memoryId, fileIds, storyPath }) {
    for (const id of fileIds) {
        try { await wixData.remove(COLLECTIONS.FILES, id, OPTS); } catch (e) { console.error('Heyday rollback: file', id, e); }
    }
    if (storyPath) {
        try { await dropbox.deleteFile(storyPath); } catch (e) { console.error('Heyday rollback: story file', storyPath, e); }
    }
    if (memoryId) {
        try { await wixData.remove(COLLECTIONS.MEMORIES, memoryId, OPTS); } catch (e) { console.error('Heyday rollback: memory', memoryId, e); }
    }
}

async function requireFile(family, fileId) {
    const file = fileId ? await wixData.get(COLLECTIONS.FILES, fileId, OPTS) : null;
    if (!file || file.familyId !== family._id) throw new PortalError('NOT_FOUND', 'That file is not part of your family.');
    return file;
}

export async function completeFile(family, { fileId, ok, thumb }) {
    const file = await markFile(family, { fileId, ok, thumb });
    const child = await requireChild(family, file.childId);
    return { state: file.state, child: await childSummary(child) };
}

// Confirms a batch of uploads in one call (up to UPLOAD_BATCH). One bad entry doesn't stop the others.
export async function completeFiles(family, items) {
    const list = Array.isArray(items) ? items.slice(0, LIMITS.UPLOAD_BATCH) : [];
    let childId = null;
    const results = await mapLimit(list, LIMITS.UPLOAD_CONCURRENCY, async (it) => {
        try {
            const file = await markFile(family, it || {});
            childId = childId || file.childId;
            return { fileId: file._id, state: file.state };
        } catch (e) {
            console.error('Heyday: could not confirm file', it && it.fileId, e);
            return { fileId: it && it.fileId, state: 'error' };
        }
    });
    const child = childId ? await requireChild(family, childId) : null;
    return { results, child: child ? await childSummary(child) : null };
}

// Marks a pending file saved (if Dropbox has it) or failed. Already-finished files are left alone.
async function markFile(family, { fileId, ok, thumb }) {
    const file = await requireFile(family, fileId);
    if (file.state === FILE_STATE.PENDING) {
        let saved = false;
        if (ok) {
            try {
                const meta = await dropbox.getMetadata(file.dropboxPath);
                saved = Boolean(meta && meta['.tag'] === 'file');
                if (saved && meta.size) file.sizeBytes = meta.size;
            } catch (e) {
                console.error('Heyday: could not check uploaded file', file.dropboxPath, e);
            }
        }
        file.state = saved ? FILE_STATE.SAVED : FILE_STATE.FAILED;
        if (saved && typeof thumb === 'string' && thumb.startsWith('data:image/') && thumb.length < 80000) file.thumb = thumb;
        await wixData.update(COLLECTIONS.FILES, file, OPTS);
    }
    return file;
}

// Retry a file that didn't upload: returns a fresh upload link, or "saved" if Dropbox already has it.
export async function retryFile(family, fileId) {
    const file = await requireFile(family, fileId);
    const child = await requireChild(family, file.childId);
    assertCollecting(child);
    if (file.state === FILE_STATE.SAVED) return { state: 'saved', child: await childSummary(child) };
    await assertDropboxReady();
    let meta = null;
    try { meta = await dropbox.getMetadata(file.dropboxPath); } catch (e) { throw new PortalError('UPLOADS_PAUSED', UPLOADS_PAUSED); }
    if (meta && meta['.tag'] === 'file') {
        file.state = FILE_STATE.SAVED;
        if (meta.size) file.sizeBytes = meta.size;
        await wixData.update(COLLECTIONS.FILES, file, OPTS);
        return { state: 'saved', child: await childSummary(child) };
    }
    let uploadUrl;
    try { uploadUrl = await dropbox.getTemporaryUploadLink(file.dropboxPath); } catch (e) { throw new PortalError('UPLOADS_PAUSED', UPLOADS_PAUSED); }
    file.state = FILE_STATE.PENDING;
    await wixData.update(COLLECTIONS.FILES, file, OPTS);
    return { state: 'pending', uploadUrl };
}

// Remove a memory that ended up with nothing in it (every upload failed and no words).
// Does nothing if the memory has words or any saved file.
export async function discardMemory(family, memoryId) {
    const memory = memoryId ? await wixData.get(COLLECTIONS.MEMORIES, memoryId, OPTS) : null;
    if (!memory || memory.familyId !== family._id) throw new PortalError('NOT_FOUND', 'That memory is not part of your family.');
    if (memory.storyPath || String(memory.story || '').trim()) return { removed: false };
    const files = await findAll(wixData.query(COLLECTIONS.FILES).eq('memoryId', memory._id));
    if (files.some(f => f.state === FILE_STATE.SAVED)) return { removed: false };
    for (const f of files) await wixData.remove(COLLECTIONS.FILES, f._id, OPTS);
    await wixData.remove(COLLECTIONS.MEMORIES, memory._id, OPTS);
    return { removed: true };
}

export async function deleteFile(family, fileId) {
    const file = await requireFile(family, fileId);
    const child = await requireChild(family, file.childId);
    assertCollecting(child);
    if (file.state === FILE_STATE.SAVED) {
        const memoryFolder = file.folderPath.split('/').pop();
        const target = '/' + family.folderName + '/' + child.folderName + '/Deleted/' + memoryFolder + '/' + file.fileName;
        try {
            await dropbox.moveFile(file.dropboxPath, target);
            file.dropboxPath = target;
        } catch (e) {
            console.error('Heyday: could not move deleted file', e);
        }
    }
    file.state = FILE_STATE.DELETED;
    file.thumb = '';
    await wixData.update(COLLECTIONS.FILES, file, OPTS);

    // Remove an empty memory (no files left and no words).
    const memory = await wixData.get(COLLECTIONS.MEMORIES, file.memoryId, OPTS);
    if (memory && !memory.story) {
        const left = await wixData.query(COLLECTIONS.FILES).eq('memoryId', memory._id).eq('state', FILE_STATE.SAVED).count(OPTS);
        if (!left) await wixData.remove(COLLECTIONS.MEMORIES, memory._id, OPTS);
    }
    return { child: await childSummary(child) };
}

export async function updateStory(family, { memoryId, story }) {
    const memory = memoryId ? await wixData.get(COLLECTIONS.MEMORIES, memoryId, OPTS) : null;
    if (!memory || memory.familyId !== family._id) throw new PortalError('NOT_FOUND', 'That memory is not part of your family.');
    const child = await requireChild(family, memory.childId);
    assertCollecting(child);
    memory.story = String(story || '').trim().slice(0, 20000);
    if (!memory.storyPath && memory.story) {
        const prefix = memory.memoryDate + '_' + dropbox.safeName(child.firstName, 20) + '_' + (memory.promptNumber || 'M') + '_';
        const before = await countInFolder(COLLECTIONS.MEMORIES, memory.folderPath, q => q.ne('storyPath', '').eq('memoryDate', memory.memoryDate));
        memory.storyPath = memory.folderPath + '/' + prefix + 'story' + (before ? '-' + (before + 1) : '') + '.txt';
    }
    if (memory.storyPath) await dropbox.uploadText(memory.storyPath, storyText({ child, memory }));
    await wixData.update(COLLECTIONS.MEMORIES, memory, OPTS);
    return { memoryId: memory._id, story: memory.story };
}

export async function listMemories(family, { childId, skip }) {
    const child = await requireChild(family, childId);
    const pageSize = 20;
    const res = await wixData.query(COLLECTIONS.MEMORIES)
        .eq('childId', child._id)
        .descending('memoryDate')
        .descending('_createdDate')
        .skip(Math.max(Number(skip) || 0, 0))
        .limit(pageSize)
        .find(OPTS);
    const ids = res.items.map(m => m._id);
    const files = ids.length
        ? await findAll(wixData.query(COLLECTIONS.FILES).hasSome('memoryId', ids).eq('state', FILE_STATE.SAVED).ascending('_createdDate'))
        : [];
    const shown = res.items.filter(m => String(m.story || '').trim() || files.some(f => f.memoryId === m._id));
    const memories = shown.map(m => ({
        _id: m._id,
        memoryDate: m.memoryDate,
        promptNumber: m.promptNumber,
        promptTitle: m.promptTitle,
        title: m.title,
        story: m.story || '',
        files: files.filter(f => f.memoryId === m._id).map(f => ({
            _id: f._id,
            kind: f.kind,
            fileName: f.fileName,
            durationSec: f.durationSec || 0,
            thumb: f.thumb || ''
        }))
    }));
    const nextSkip = (Number(skip) || 0) + res.items.length;
    return { memories, hasMore: res.totalCount > nextSkip, nextSkip };
}

export async function getFileLink(family, fileId) {
    const file = await requireFile(family, fileId);
    if (file.state !== FILE_STATE.SAVED) throw new PortalError('NOT_FOUND', 'That file is no longer available.');
    return { url: await dropbox.getTemporaryLink(file.dropboxPath), kind: file.kind, fileName: file.fileName };
}

// ---------- book requests ----------

// TEAM_EMAIL may hold several addresses separated by commas, e.g. "a@x.com, b@y.com".
export function teamEmailList(value) {
    const seen = new Set();
    return String(value || '')
        .split(/[,;\s]+/)
        .map(e => e.trim().toLowerCase())
        .filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !seen.has(e) && seen.add(e));
}

async function teamContactId(email) {
    const found = await contacts.queryContacts().eq('info.emails.email', email).limit(1).find(OPTS);
    if (found.items[0]) return found.items[0]._id;
    const created = await contacts.createContact({ name: { first: 'Heyday', last: 'Team' }, emails: [{ email }] }, OPTS);
    return created._id;
}

export function dropboxFolderUrl(settings, path) {
    const app = settings[SETTING_KEYS.DROPBOX_APP_FOLDER] || 'Heyday Members Portal';
    return 'https://www.dropbox.com/home/Apps/' + encodeURIComponent(app) + path.split('/').map(encodeURIComponent).join('/');
}

export async function requestBook(family, member, childId) {
    const child = await requireChild(family, childId);
    assertCollecting(child);
    const usage = await childUsage(child._id);
    if (usage.photos < LIMITS.MIN_PHOTOS) {
        throw new PortalError('NOT_READY', child.firstName + ' needs ' + (LIMITS.MIN_PHOTOS - usage.photos) + ' more photos before the book can be requested.');
    }
    const settings = await getSettings();
    if (!hasBook(child)) {
        if (family.bookCredits > 0) {
            // A spare book bought without tapping "Create My Book" first.
            family.bookCredits -= 1;
            await wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
            child.bookPaid = true;
        } else {
            // Remember the child, so the book order is credited to them when it's paid.
            family.pendingBookChildId = child._id;
            await wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
            return { needsBook: true, bookUrl: settings[SETTING_KEYS.BOOK_PRODUCT_URL] || '' };
        }
    }
    child.status = CHILD_STATUS.REQUESTED;
    child.requestedDate = new Date();
    await wixData.update(COLLECTIONS.CHILDREN, child, OPTS);

    const childFolder = '/' + family.folderName + '/' + child.folderName;
    const folderUrl = dropboxFolderUrl(settings, childFolder);
    await wixData.insert(COLLECTIONS.BOOK_REQUESTS, {
        familyId: family._id,
        childId: child._id,
        familyName: family.familyName,
        familyCode: family.familyCode,
        childName: child.firstName,
        childCode: child.childCode,
        ownerEmail: family.ownerEmail,
        photoCount: usage.photos,
        recordingCount: usage.recordings,
        recordingMinutes: Math.round(usage.recordingSeconds / 6) / 10,
        dropboxFolder: folderUrl,
        status: CHILD_STATUS.REQUESTED
    }, OPTS);

    const variables = {
        familyName: family.familyName || '',
        familyCode: family.familyCode || '',
        parentName: member.firstName || '',
        parentEmail: family.ownerEmail || member.email || '',
        childName: child.firstName,
        childCode: child.childCode || '',
        photoCount: String(usage.photos),
        recordingCount: String(usage.recordings),
        recordingMinutes: String(Math.round(usage.recordingSeconds / 6) / 10),
        dropboxLink: folderUrl,
        package: PACKAGE_LABEL[child.package] || ''
    };
    let emailSent = false;
    const teamEmails = teamEmailList(settings[SETTING_KEYS.TEAM_EMAIL]);
    const emailId = settings[SETTING_KEYS.EMAIL_ID_BOOK_REQUEST];
    if (teamEmails.length && emailId) {
        // One e-mail per address; the request counts as sent if at least one arrives.
        for (const email of teamEmails) {
            try {
                await triggeredEmails.emailContact(emailId, await teamContactId(email), { variables });
                emailSent = true;
            } catch (e) {
                console.error('Heyday: book request e-mail failed for', email, e);
            }
        }
    } else {
        console.error('Heyday: TEAM_EMAIL or EMAIL_ID_BOOK_REQUEST is missing in HeydaySettings');
    }
    return { requested: true, emailSent, child: await childSummary(child) };
}

// ---------- extra copies of a child's book ----------
// Agreed with Heyday (30 Nov 2026): each extra copy is the book price ($85). When a family orders
// 2 or more copies in one order, 30% comes off all of them (1 = $85, 2 = $119, 3 = $178.50).
// Every order is priced on its own. Copies can be ordered any time once the child's own book is
// paid (Package A, or Package B after paying the rest), and always stay tied to that one child.

function money(n) {
    return Math.round(n * 100) / 100;
}

function copySettings(settings) {
    const num = (key, def) => {
        const v = Number(settings[key]);
        return Number.isFinite(v) && v > 0 ? v : def;
    };
    return {
        fullPrice: num(SETTING_KEYS.COPY_FULL_PRICE, COPY_DEFAULTS.FULL_PRICE),
        discount: Math.min(num(SETTING_KEYS.COPY_DISCOUNT_PERCENT, COPY_DEFAULTS.DISCOUNT_PERCENT), 90) / 100,
        max: Math.floor(num(SETTING_KEYS.COPY_MAX, COPY_DEFAULTS.MAX))
    };
}

// Price of `copies` copies in one order. Exported for tests.
export function copyPrice(cfg, copies) {
    const unit = money(copies >= 2 ? cfg.fullPrice * (1 - cfg.discount) : cfg.fullPrice);
    return { unit, total: money(unit * copies) }; // what Wix charges is unit x quantity
}

async function copyState(child, settings) {
    const paid = await findAll(wixData.query(COLLECTIONS.COPY_ORDERS).eq('childId', child._id).eq('status', 'paid'));
    return { cfg: copySettings(settings), extraCopies: paid.reduce((s, r) => s + (r.copies || 0), 0) };
}

function assertCanOrderCopies(child) {
    if (!hasBook(child)) {
        throw new PortalError('NOT_READY', 'Extra copies can be ordered once ' + child.firstName + '\'s book is paid for.');
    }
}

// Prices for 1..max extra copies, shown before the family goes to checkout.
export async function getCopyQuote(family, childId) {
    const child = await requireChild(family, childId);
    assertCanOrderCopies(child);
    const st = await copyState(child, await getSettings());
    const options = [];
    for (let n = 1; n <= st.cfg.max; n++) options.push(Object.assign({ copies: n }, copyPrice(st.cfg, n)));
    return { childId: child._id, childName: child.firstName, fullPrice: st.cfg.fullPrice, discountPercent: Math.round(st.cfg.discount * 100), extraCopies: st.extraCopies, options };
}

// Creates a Wix checkout for the extra copies at our price (worked out here, never by the browser)
// and returns its URL. The order is matched back to this child by the checkout ID when it's paid.
export async function startCopyOrder(family, member, childId, copies) {
    const child = await requireChild(family, childId);
    assertCanOrderCopies(child);
    const settings = await getSettings();
    const st = await copyState(child, settings);
    const n = Math.floor(Number(copies));
    if (!(n >= 1 && n <= st.cfg.max)) throw new PortalError('INVALID', 'Please choose between 1 and ' + st.cfg.max + ' copies.');
    const productId = settings[SETTING_KEYS.BOOK_PRODUCT_ID];
    if (!productId) throw new PortalError('NOT_READY', 'Extra copies are not available yet. Please contact the Heyday team.');
    const price = copyPrice(st.cfg, n);
    const line = (name, value) => ({ name: { original: name }, plainText: { original: value } });

    const created = await elevatedCheckout('createCheckout', {
        channelType: 'WEB',
        checkoutInfo: { buyerInfo: { email: family.ownerEmail || member.email } },
        lineItems: [{
            quantity: n,
            catalogReference: { appId: STORES_APP_ID, catalogItemId: productId },
            catalogOverrideFields: {
                productName: { original: 'Extra copies of ' + child.firstName + '\'s Heyday book' },
                price: String(price.unit),
                fullPrice: String(st.cfg.fullPrice),
                fixedQuantity: true,
                descriptionLines: [
                    line('Child', child.firstName + ' (' + (child.childCode || '') + ')'),
                    line('Family', (family.familyName || '') + ' (' + (family.familyCode || '') + ')'),
                    line('Offer', n >= 2 ? Math.round(st.cfg.discount * 100) + '% off (2 or more copies)' : 'Book price')
                ]
            }
        }]
    });
    const checkoutId = created && (created._id || created.id);
    if (!checkoutId) throw new Error('Checkout was not created');
    const urlRes = await elevatedCheckout('getCheckoutUrl', checkoutId);
    const checkoutUrl = urlRes && urlRes.checkoutUrl;
    if (!checkoutUrl) throw new Error('No checkout URL');

    // Older unpaid checkouts for this child are replaced (if one is still paid, it's recorded anyway).
    const open = await findAll(wixData.query(COLLECTIONS.COPY_ORDERS).eq('childId', child._id).eq('status', 'pending'));
    for (const row of open) {
        row.status = 'replaced';
        await wixData.update(COLLECTIONS.COPY_ORDERS, row, OPTS);
    }
    await wixData.insert(COLLECTIONS.COPY_ORDERS, {
        checkoutId,
        familyId: family._id,
        familyCode: family.familyCode || '',
        childId: child._id,
        childName: child.firstName,
        childCode: child.childCode || '',
        ownerEmail: family.ownerEmail || '',
        copies: n,
        unitPrice: price.unit,
        amount: price.total,
        status: 'pending',
        orderId: '',
        orderNumber: ''
    }, OPTS);
    return { checkoutUrl, copies: n, total: price.total };
}

// Called for every paid order. Returns true if it was an extra-copies order (recorded once).
async function applyCopyOrder(order, orderId) {
    const checkoutId = order.checkoutId;
    if (!checkoutId) return false;
    const res = await wixData.query(COLLECTIONS.COPY_ORDERS).eq('checkoutId', checkoutId).limit(1).find(OPTS);
    const row = res.items[0];
    if (!row) return false;
    if (row.status !== 'paid') {
        row.status = 'paid';
        row.orderId = orderId;
        row.orderNumber = String(order.number || '');
        row.paidDate = new Date();
        // Record what was actually charged (the order is the source of truth).
        const li = (order.lineItems || [])[0];
        const charged = li && li.price && Number(li.price.amount);
        if (Number.isFinite(charged) && charged >= 0) row.amount = money(charged * (li.quantity || row.copies));
        await wixData.update(COLLECTIONS.COPY_ORDERS, row, OPTS);
        const child = await wixData.get(COLLECTIONS.CHILDREN, row.childId, OPTS);
        if (child) {
            child.extraCopies = (child.extraCopies || 0) + (row.copies || 0);
            await wixData.update(COLLECTIONS.CHILDREN, child, OPTS);
        }
    }
    return true;
}

// ---------- reminders ----------

export async function setReminders(family, { emailReminders, reminderDay, reminderTime, timezone }) {
    family.emailReminders = Boolean(emailReminders);
    const day = Number(reminderDay);
    if (Number.isInteger(day) && day >= 0 && day <= 6) family.reminderDay = day;
    if (/^\d{2}:\d{2}$/.test(String(reminderTime || ''))) family.reminderTime = reminderTime;
    if (timezone) family.timezone = String(timezone).slice(0, 60);
    return wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
}
