// Heyday Funeral Home Portal – core logic.
// All Funeral* collections are admin-only. This module reads and writes them with suppressAuth, and
// every entry point used by the portal checks that the order belongs to the logged-in staff member's
// funeral home. Writes made here also use suppressHooks, so the CMS hooks in data.js only ever see
// edits made by the Heyday team in the dashboard.
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import { contacts, triggeredEmails } from 'wix-crm-backend';
import { mediaManager } from 'wix-media-backend';
import { elevate } from 'wix-auth';
import * as dropbox from 'backend/heyday/dropbox';
import {
    F_COLLECTIONS as C, STAGES, STAGE, stageTitle, F_LIMITS, KINDS, STORIES_FOLDER, PROOFS_FOLDER, ROOT_FOLDER,
    REMOVED_FOLDER, NO_COVER, FONTS, F_SETTINGS, F_EMAILS, LIMIT_DEFAULTS, BOOK_NAME, BOOK_SIZES
} from './config';

const OPTS = { suppressAuth: true, suppressHooks: true };
const SETTINGS_COLLECTION = 'HeydaySettings';
const DROPBOX_APP_FOLDER_KEY = 'DROPBOX_APP_FOLDER';

export class FuneralError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
const fail = (code, message) => { throw new FuneralError(code, message); };

// ---------- small helpers ----------

const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 500);
const lower = v => String(v || '').trim().toLowerCase();
export const refId = v => (v && typeof v === 'object' ? v._id : v) || null;
const pad = (n, len) => String(n).padStart(len, '0');
const isEmail = v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v || ''));
const nowIso = () => new Date().toISOString();
const isoOf = d => { const x = d ? new Date(d) : null; return x && !isNaN(x) ? x.toISOString() : '–'; };

// A web link pasted in the portal or typed in the CMS. Only http:// and https:// links are kept;
// "www.example.com/x" becomes "https://www.example.com/x". Returns '' when it isn't a usable link.
export function cleanLink(value) {
    let v = String(value == null ? '' : value).trim();
    if (!v || v.length > F_LIMITS.LINK_MAX_CHARS || /\s/.test(v)) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
    let u;
    try { u = new URL(v); } catch (e) { return ''; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname || !u.hostname.includes('.') || u.username || u.password) return '';
    return u.href;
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

async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    let failure = null;
    async function worker() {
        while (!failure && next < items.length) {
            const i = next;
            next += 1;
            try { results[i] = await fn(items[i], i); } catch (e) { if (!failure) failure = e; }
        }
    }
    const workers = [];
    for (let w = 0; w < Math.min(limit, items.length); w += 1) workers.push(worker());
    await Promise.all(workers);
    if (failure) throw failure;
    return results;
}

// ---------- settings (shared HeydaySettings collection) ----------

export async function getSettings() {
    const items = await findAll(wixData.query(SETTINGS_COLLECTION));
    const map = {};
    items.forEach(i => { if (i.key) map[String(i.key).trim()] = i.value == null ? '' : String(i.value).trim(); });
    return map;
}

export async function setSetting(key, value) {
    const res = await wixData.query(SETTINGS_COLLECTION).eq('key', key).limit(1).find(OPTS);
    if (res.items[0]) await wixData.update(SETTINGS_COLLECTION, { ...res.items[0], value: String(value) }, OPTS);
    else await wixData.insert(SETTINGS_COLLECTION, { key, value: String(value) }, OPTS);
}

async function nextNumber(key, start) {
    const settings = await getSettings();
    const current = parseInt(settings[key], 10);
    const n = Number.isFinite(current) && current > 0 ? current : start;
    await setSetting(key, n + 1);
    return n;
}

export function emailList(value) {
    const seen = new Set();
    return String(value || '').split(/[,;\s]+/).map(lower).filter(e => isEmail(e) && !seen.has(e) && seen.add(e));
}

function dropboxUrl(settings, path) {
    const app = settings[DROPBOX_APP_FOLDER_KEY] || 'Heyday Members Portal';
    return 'https://www.dropbox.com/home/Apps/' + encodeURIComponent(app) + path.split('/').map(encodeURIComponent).join('/');
}

// ---------- e-mails (Wix Triggered Emails) ----------

async function contactIdFor(email, name) {
    const found = await contacts.queryContacts().eq('info.emails.email', email).limit(1).find({ suppressAuth: true });
    if (found.items[0]) return found.items[0]._id;
    const parts = String(name || '').trim().split(/\s+/);
    const created = await contacts.createContact({
        name: { first: parts[0] || 'Heyday', last: parts.slice(1).join(' ') || '' },
        emails: [{ email }]
    }, { suppressAuth: true });
    return created._id;
}

// Sends one Triggered Email to each address. Returns true if at least one was sent.
// A missing e-mail ID in HeydaySettings means "not set up yet": skipped, with a log line.
async function sendEmail(settings, emailKey, to, variables) {
    const emailId = settings[emailKey];
    const list = Array.isArray(to) ? to : [to];
    if (!emailId) { console.warn('[Funeral] e-mail skipped, ' + emailKey + ' is empty in HeydaySettings'); return false; }
    let sent = false;
    for (const t of list) {
        if (!t || !isEmail(t.email)) continue;
        try {
            const vars = {};
            Object.keys(variables || {}).forEach(k => { vars[k] = String(variables[k] == null ? '' : variables[k]); });
            await triggeredEmails.emailContact(emailId, await contactIdFor(t.email, t.name), { variables: vars });
            sent = true;
        } catch (e) {
            console.error('[Funeral] e-mail ' + emailKey + ' failed for ' + t.email, e);
        }
    }
    return sent;
}

const teamTo = settings => emailList(settings[F_SETTINGS.TEAM_EMAIL] || 'support@heyday-journal.com').map(email => ({ email, name: 'Heyday Team' }));

// Marks an e-mail event on the order so it is never sent twice, even if the row is edited again.
async function onceForOrder(order, key, send) {
    const sent = Array.isArray(order.emailsSent) ? order.emailsSent : [];
    if (sent.includes(key)) return false;
    order.emailsSent = sent.concat(key);
    await wixData.update(C.ORDERS, order, OPTS);
    try { await send(); } catch (e) { console.error('[Funeral] e-mail event ' + key + ' failed', e); }
    return true;
}

// ---------- staff, homes, branches ----------

async function getMember() {
    const member = await currentMember.getMember({ fieldsets: ['FULL'] });
    if (!member) fail('NOT_LOGGED_IN', 'Please log in to open the portal.');
    return {
        id: member._id,
        email: lower(member.loginEmail),
        firstName: (member.contactDetails && member.contactDetails.firstName) || ''
    };
}

async function findStaffByEmail(email) {
    if (!email) return null;
    const res = await wixData.query(C.STAFF).eq('email', email).find(OPTS);
    // The same e-mail typed with capitals in the CMS still matches.
    if (res.items.length) return res.items.find(s => s.active !== false) || res.items[0];
    const all = await findAll(wixData.query(C.STAFF));
    const same = all.filter(s => lower(s.email) === email);
    return same.find(s => s.active !== false) || same[0] || null;
}

// Who is calling? { state } is 'ok', 'no-access' or 'terms'.
// No e-mail confirmation check: the site's Wix sign-up doesn't confirm e-mails (removed 17 Dec 2026).
export async function whoAmI() {
    const member = await getMember();
    const settings = await getSettings();
    const staff = await findStaffByEmail(member.email);
    const home = staff && refId(staff.home) ? await wixData.get(C.HOMES, refId(staff.home), OPTS) : null;
    if (!staff || staff.active === false || !home || home.active === false) return { state: 'no-access', member, settings };
    if (staff.memberId !== member.id) {
        staff.memberId = member.id;
        await wixData.update(C.STAFF, staff, OPTS);
    }
    if (!staff.termsAcceptedDate) return { state: 'terms', member, staff, home, settings };
    return { state: 'ok', member, staff, home, settings };
}

// For every action except opening the portal and accepting the terms.
export async function requireStaff() {
    const who = await whoAmI();
    if (who.state === 'no-access') fail('NO_ACCESS', 'This account doesn\'t have access to the Heyday funeral home portal.');
    if (who.state === 'terms') fail('TERMS', 'Please accept the sign-up terms first.');
    return who;
}

export async function acceptSignupTerms({ accepted, link } = {}) {
    const who = await whoAmI();
    if (who.state === 'no-access') return requireStaff();
    if (accepted !== true) fail('TERMS', 'Please tick the box to accept the sign-up terms.');
    if (!who.staff.termsAcceptedDate) {
        who.staff.termsAcceptedDate = new Date();
        who.staff.termsLink = clean(link || who.settings[F_SETTINGS.SIGNUP_TERMS_URL], 500);
        await wixData.update(C.STAFF, who.staff, OPTS);
    }
    return true;
}

export async function listBranches(homeId) {
    const items = await findAll(wixData.query(C.BRANCHES).eq('home', homeId));
    return items.sort((a, b) => String(a.title).localeCompare(String(b.title)));
}

async function ensureHomeCode(home) {
    if (home.code) return home;
    const n = await nextNumber(F_SETTINGS.NEXT_HOME_NUMBER, 101);
    home.code = 'FH' + n;
    return wixData.update(C.HOMES, home, OPTS);
}

const branchOut = b => ({ id: b._id, name: b.title || 'Branch', address: b.address || '' });
const staffOut = s => ({ id: s._id, name: s.title || s.email, email: s.email, branchId: refId(s.branch) });

// ---------- orders ----------

function orderFolder(home, order) {
    return ROOT_FOLDER + '/' + home.code + '_' + dropbox.safeName(home.title, 40) + '/' +
        order.orderNumber + '_' + dropbox.safeName(order.personName, 40);
}

async function requireOrder(who, orderId) {
    const order = orderId ? await wixData.get(C.ORDERS, orderId, OPTS) : null;
    if (!order || refId(order.home) !== who.home._id) fail('NOT_FOUND', 'Order not found.');
    return order;
}

const LOCKED_MESSAGE = 'This order has been submitted, so its content can\'t be changed. Please contact Heyday if something needs to change.';

// Order details, preferences, submitting and deleting: drafts only.
function assertDraft(order) {
    if (order.stage !== STAGE.DRAFT) fail('LOCKED', LOCKED_MESSAGE);
}

const isApproved = order => order.stage === STAGE.APPROVED || order.stage === STAGE.COMPLETED ||
    (Array.isArray(order.reachedStages) && order.reachedStages.includes(STAGE.APPROVED));

// A submitted order the Heyday team reopened with the "Unlocked" box in the CMS (client, 21 Dec 2026).
// Approved books can't be reopened.
export function isUnlocked(order) {
    return Boolean(order) && order.stage !== STAGE.DRAFT && order.unlocked === true && !isApproved(order);
}

// Files, notes, stories and links: drafts, and submitted orders the team unlocked.
function assertContentOpen(order) {
    if (order.stage !== STAGE.DRAFT && !isUnlocked(order)) fail('LOCKED', LOCKED_MESSAGE);
}

// Gives the order the next free number (HD-1001…). Two orders saved at the same moment can read the
// same counter, so after saving, the later one checks for a clash and takes another number.
async function claimOrderNumber(order) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const n = await nextNumber(F_SETTINGS.NEXT_ORDER_NUMBER, 1001);
        const number = 'HD-' + n;
        order.orderNumber = number;
        order.title = number + ' · ' + order.personName;
        await wixData.update(C.ORDERS, order, OPTS);
        const same = await wixData.query(C.ORDERS).eq('orderNumber', number).ascending('_createdDate').find(OPTS);
        if (same.items.length <= 1 || same.items[0]._id === order._id) return order;
    }
    fail('ERROR', 'Could not give the order a number. Please try again.');
}

// One dated line in the order's "Stage history (auto)" field.
function addLogLine(order, text) {
    const line = new Date().toISOString().slice(0, 16).replace('T', ' ') + '  ' + text;
    order.stageLog = (order.stageLog ? order.stageLog + '\n' : '') + line;
}

function addStageLog(order, stage, by) {
    addLogLine(order, stageTitle(stage) + (by ? '  (' + by + ')' : ''));
    const reached = Array.isArray(order.reachedStages) ? order.reachedStages : [];
    if (!reached.includes(stage)) order.reachedStages = reached.concat(stage);
}

// Moves an order to a stage on behalf of the code (submit, proof, review). Not used for CMS edits.
function setStageByCode(order, stage, by) {
    order.stage = stage;
    order.confirmedStage = stage;
    addStageLog(order, stage, by);
}

function deliveryText(order, home) {
    return order.usesRegisteredAddress !== false ? (home.address || '') : (order.deliveryAddress || '');
}

// "Remembrance Book A4, 2 copies" (or '' when the size isn't chosen yet).
function bookText(order) {
    if (!BOOK_SIZES.includes(order.bookSize)) return '';
    const n = Number(order.copies) || 1;
    return BOOK_NAME + ' ' + order.bookSize + ', ' + n + (n === 1 ? ' copy' : ' copies');
}
const fontText = order => order.font || 'Not chosen (Heyday to choose)';

// Step 1: create the draft, or update it.
export async function saveOrderDetails(who, { orderId, personName, branchId, staffId, useRegistered, deliveryAddress, bookSize, copies } = {}) {
    const name = clean(personName, 120);
    if (!name) fail('INVALID', 'Please enter the name of the person featured in the book.');
    if (!BOOK_SIZES.includes(bookSize)) fail('INVALID', 'Please choose the book size: A5 or A4.');
    const count = Number(copies);
    if (!Number.isInteger(count) || count < 1 || count > F_LIMITS.MAX_COPIES) fail('INVALID', 'Please choose between 1 and ' + F_LIMITS.MAX_COPIES + ' copies.');
    const branches = await listBranches(who.home._id);
    let branch = null;
    if (branches.length) {
        branch = branches.find(b => b._id === branchId);
        if (!branch) fail('INVALID', 'Please choose a branch.');
    }
    const staff = staffId ? await wixData.get(C.STAFF, staffId, OPTS) : who.staff;
    if (!staff || refId(staff.home) !== who.home._id || staff.active === false) fail('INVALID', 'Please choose a staff member from your funeral home.');
    const registered = useRegistered !== false;
    const address = clean(deliveryAddress, 600);
    if (!registered && !address) fail('INVALID', 'Please enter the delivery address.');

    let order;
    if (orderId) {
        order = await requireOrder(who, orderId);
        assertDraft(order);
    } else {
        await ensureHomeCode(who.home);
        order = await wixData.insert(C.ORDERS, {
            title: 'New order', stage: STAGE.DRAFT, confirmedStage: STAGE.DRAFT, reachedStages: [], emailsSent: [],
            home: who.home._id, personName: name, font: '', stageLog: ''
        }, OPTS);
    }
    order.personName = name;
    order.bookSize = bookSize;
    order.copies = count;
    order.branch = branch ? branch._id : null;
    order.staff = staff._id;
    order.usesRegisteredAddress = registered;
    order.deliveryAddress = registered ? (who.home.address || '') : address;
    if (!order.orderNumber) {
        order = await claimOrderNumber(order);
    }
    // The Dropbox folder follows the name until the first file or story is added.
    const used = await countContent(order._id);
    if (!order.dropboxPath || !used) {
        order.dropboxPath = orderFolder(who.home, order);
        order.dropboxFolder = dropboxUrl(who.settings, order.dropboxPath);
    }
    order.title = order.orderNumber + ' · ' + name;
    order = await wixData.update(C.ORDERS, order, OPTS);
    return getOrder(who, order._id);
}

async function countContent(orderId) {
    const files = await wixData.query(C.FILES).eq('order', orderId).ne('state', 'failed').count(OPTS);
    const stories = await wixData.query(C.STORIES).eq('order', orderId).count(OPTS);
    return files + stories;
}

export async function savePreferences(who, { orderId, coverFileId, noCover, wording, font, comments } = {}) {
    const order = await requireOrder(who, orderId);
    assertDraft(order);
    if (coverFileId) {
        const f = await wixData.get(C.FILES, coverFileId, OPTS);
        if (!f || refId(f.order) !== order._id || f.kind !== 'photo') fail('INVALID', 'Please choose the cover from the photos you uploaded.');
        order.coverFileId = f._id;
        order.coverPhoto = f.title;
    } else {
        order.coverFileId = '';
        order.coverPhoto = noCover === true ? NO_COVER : '';
    }
    order.coverWording = clean(wording, 300);
    order.font = FONTS.includes(font) ? font : '';
    order.comments = clean(comments, 3000);
    await wixData.update(C.ORDERS, order, OPTS);
    return getOrder(who, order._id);
}

export async function deleteDraft(who, orderId) {
    const order = await requireOrder(who, orderId);
    assertDraft(order);
    const files = await findAll(wixData.query(C.FILES).eq('order', order._id));
    const stories = await findAll(wixData.query(C.STORIES).eq('order', order._id));
    if (order.dropboxPath && (files.length || stories.length)) {
        try { await dropbox.deleteFile(order.dropboxPath); } catch (e) { console.warn('[Funeral] could not delete draft folder', order.dropboxPath, e && e.message); }
    }
    for (const f of files) await wixData.remove(C.FILES, f._id, OPTS);
    for (const s of stories) await wixData.remove(C.STORIES, s._id, OPTS);
    for (const l of await listLinks(order._id)) await wixData.remove(C.LINKS, l._id, OPTS);
    await wixData.remove(C.ORDERS, order._id, OPTS);
    return true;
}

function contentSummary(files, stories, links) {
    const n = k => files.filter(f => f.kind === k).length;
    return n('photo') + ' photos, ' + n('video') + ' videos, ' + n('audio') + ' recordings, ' + (stories.length + n('story')) + ' stories, ' + n('artefact') + ' artefacts' +
        (links && links.length ? ', ' + links.length + (links.length === 1 ? ' large file link' : ' large file links') : '');
}

// Large-file links (FuneralLinks), oldest first. [] if the collection isn't there yet.
async function listLinks(orderId) {
    try {
        return (await findAll(wixData.query(C.LINKS).eq('order', orderId))).sort((a, b) => new Date(a._createdDate) - new Date(b._createdDate));
    } catch (e) {
        console.warn('[Funeral] large file links not available', e && e.message);
        return [];
    }
}

// "https://… – note" per line (CMS field, e-mail variable).
const linksText = links => links.map(l => l.title + (l.note ? ' – ' + l.note : '')).join('\n');

// Everything saved in an order: files that finished uploading, typed stories, links.
async function orderContent(orderId) {
    return {
        files: (await findAll(wixData.query(C.FILES).eq('order', orderId).eq('state', 'saved'))).sort(byName),
        stories: (await findAll(wixData.query(C.STORIES).eq('order', orderId))).sort((a, b) => new Date(a._createdDate) - new Date(b._createdDate)),
        links: await listLinks(orderId)
    };
}

// Counts for the e-mails (team new-order e-mail etc.).
function contentCounts(content) {
    const n = k => content.files.filter(f => f.kind === k).length;
    return {
        photoCount: String(n('photo')),
        videoCount: String(n('video')),
        audioCount: String(n('audio')),
        recordingCount: String(n('video') + n('audio')),
        storyCount: String(content.stories.length + n('story')),
        artefactCount: String(n('artefact')),
        linkCount: String(content.links.length)
    };
}

function notesText(order, files) {
    const lines = ['Notes for ' + order.orderNumber + ' – ' + order.personName, ''];
    Object.keys(KINDS).forEach(k => {
        const list = files.filter(f => f.kind === k);
        if (!list.length) return;
        lines.push(KINDS[k].folder + '/');
        list.forEach(f => lines.push('  ' + f.title + '\n      ' + (f.note ? f.note : '(no note)')));
        lines.push('');
    });
    return lines.join('\n') + '\n';
}

async function writeNotes(order) {
    if (!order.dropboxPath) return;
    const files = (await findAll(wixData.query(C.FILES).eq('order', order._id).eq('state', 'saved'))).sort(byName);
    try { await dropbox.uploadText(order.dropboxPath + '/Notes.txt', notesText(order, files)); } catch (e) { console.error('[Funeral] could not write Notes.txt', e); }
}
const byName = (a, b) => String(a.title).localeCompare(String(b.title));

export async function submitOrder(who, { orderId, acceptedTerms, termsLink } = {}) {
    const order = await requireOrder(who, orderId);
    assertDraft(order);
    if (acceptedTerms !== true) fail('TERMS', 'Please tick the box to accept the order terms.');
    if (!bookText(order)) fail('INVALID', 'Please choose the book size (A5 or A4) and the number of copies in step 1.');
    const content = await orderContent(order._id);
    const { files, stories, links } = content;
    if (!files.length && !stories.length && !links.length) fail('INVALID', 'Please add at least one photo, recording, story or link before submitting.');
    const pending = await wixData.query(C.FILES).eq('order', order._id).eq('state', 'pending').count(OPTS);
    if (pending) fail('INVALID', 'Some files are still uploading. Please wait for them to finish.');

    const home = who.home;
    const staff = refId(order.staff) === who.staff._id ? who.staff : await wixData.get(C.STAFF, refId(order.staff), OPTS);
    const branch = refId(order.branch) ? await wixData.get(C.BRANCHES, refId(order.branch), OPTS) : null;
    order.termsAcceptedDate = new Date();
    order.termsLink = clean(termsLink || who.settings[F_SETTINGS.ORDER_TERMS_URL], 500);
    order.submittedBy = who.staff._id;
    order.submittedDate = new Date();
    order.contentSummary = contentSummary(files, stories, links);
    order.largeFileLinks = linksText(links);
    setStageByCode(order, STAGE.SUBMITTED, who.staff.title);
    await wixData.update(C.ORDERS, order, OPTS);

    await writeOrderDetails(order, home, content, { staff, branch, by: who.staff });
    await writeNotes(order);

    const settings = who.settings;
    const vars = await emailVars(order, settings, { home, staff, branch, content });
    await onceForOrder(order, 'received', () => sendEmail(settings, F_EMAILS.ORDER_RECEIVED, { email: staff && staff.email, name: staff && staff.title }, vars));
    await onceForOrder(order, 'team-new-order', () => sendEmail(settings, F_EMAILS.TEAM_NEW_ORDER, teamTo(settings), {
        ...vars, submittedBy: who.staff.title, submittedByEmail: who.staff.email
    }));
    return getOrder(who, order._id);
}

const rowOf = async (collection, id) => (id ? wixData.get(collection, id, OPTS).catch(() => null) : null);

// "Order details.txt" in the order's Dropbox folder. Written at submit, and again whenever content
// changes while the order is unlocked (updatedBy = who changed it).
async function writeOrderDetails(order, home, content, known = {}, updatedBy) {
    if (!order.dropboxPath) return;
    const staff = known.staff !== undefined ? known.staff : await rowOf(C.STAFF, refId(order.staff));
    const branch = known.branch !== undefined ? known.branch : await rowOf(C.BRANCHES, refId(order.branch));
    const by = known.by !== undefined ? known.by : await rowOf(C.STAFF, refId(order.submittedBy));
    const person = s => (s ? s.title + ' <' + s.email + '>' : '–');
    const lines = [
        'Order: ' + order.orderNumber,
        'Person: ' + order.personName,
        'Funeral home: ' + home.title + ' (' + home.code + ')',
        'Branch: ' + (branch ? branch.title : '–'),
        'Staff member: ' + person(staff),
        'Submitted by: ' + person(by) + ' on ' + isoOf(order.submittedDate),
        'Book: ' + bookText(order),
        'Delivery address: ' + deliveryText(order, home),
        'Content: ' + order.contentSummary,
        'Large file links:' + (content.links.length ? '' : ' –')
    ];
    content.links.forEach(l => lines.push('  ' + l.title + (l.note ? '\n      ' + l.note : '')));
    lines.push(
        'Cover photo: ' + (order.coverPhoto || '–'),
        'Cover wording: ' + (order.coverWording || '–'),
        'Font: ' + fontText(order),
        'Comments: ' + (order.comments || '–'),
        'Order terms accepted: ' + isoOf(order.termsAcceptedDate) + ' (' + (order.termsLink || '') + ')'
    );
    if (updatedBy) lines.push('', 'Content last changed while unlocked: ' + nowIso() + ' by ' + updatedBy);
    try { await dropbox.uploadText(order.dropboxPath + '/Order details.txt', lines.join('\n') + '\n'); } catch (e) { console.error('[Funeral] could not write Order details.txt', e); }
}

// After content changes on a submitted (unlocked) order: brings the CMS row and the Dropbox text
// files up to date, and e-mails the Heyday team once per portal visit (client: "once per session,
// not once per file"). `visit` is a random ID the portal makes each time it is opened.
// Drafts are skipped: everything is written when they are submitted.
async function afterContentChange(who, orderId, visit) {
    let order = await rowOf(C.ORDERS, orderId);
    if (!order || order.stage === STAGE.DRAFT) return;
    const content = await orderContent(order._id);
    try {
        order.contentSummary = contentSummary(content.files, content.stories, content.links);
        order.largeFileLinks = linksText(content.links);
        order = await wixData.update(C.ORDERS, order, OPTS);
        await writeOrderDetails(order, who.home, content, {}, (who.staff.title || '') + ' <' + who.staff.email + '>');
        await writeNotes(order);
    } catch (e) { console.error('[Funeral] could not update order records', order.orderNumber, e); }
    if (!isUnlocked(order)) return;
    const key = 'content-' + (order.unlockedDate ? new Date(order.unlockedDate).getTime() : 'open') + '-' + visitId(visit);
    if ((order.emailsSent || []).includes(key)) return;
    const settings = who.settings;
    const vars = await emailVars(order, settings, { home: who.home, content });
    await onceForOrder(order, key, () => sendEmail(settings, F_EMAILS.TEAM_CONTENT_ADDED, teamTo(settings), {
        ...vars, addedBy: who.staff.title || '', addedByEmail: who.staff.email || ''
    }));
}
const visitId = v => String(v || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40) || 'visit';

async function emailVars(order, settings, known = {}) {
    const home = known.home || (refId(order.home) ? await wixData.get(C.HOMES, refId(order.home), OPTS) : null) || {};
    const staff = known.staff !== undefined ? known.staff : (refId(order.staff) ? await wixData.get(C.STAFF, refId(order.staff), OPTS) : null);
    const branch = known.branch !== undefined ? known.branch : (refId(order.branch) ? await wixData.get(C.BRANCHES, refId(order.branch), OPTS) : null);
    const content = known.content || await orderContent(order._id);
    const portal = settings[F_SETTINGS.PORTAL_URL] || '';
    const orderUrl = portal ? portal + (portal.includes('?') ? '&' : '?') + 'order=' + encodeURIComponent(order._id) : '';
    const trackingNumber = clean(order.trackingNumber, 200);
    const trackingLink = cleanLink(order.trackingLink);
    return {
        ...contentCounts(content),
        largeFileLinks: linksText(content.links) || '–',
        trackingNumber,
        trackingLink,
        // For the dispatched e-mail, which can't hide empty parts: a line that always reads well,
        // and a button link that falls back to the order page (which shows the delivery details).
        trackingText: trackingNumber ? 'Tracking number: ' + trackingNumber : trackingLink ? 'You can track it with the button below.' : 'You can see the delivery details on the order page.',
        trackingUrl: trackingLink || orderUrl,
        personName: order.personName || '',
        orderNumber: order.orderNumber || '',
        homeName: home.title || '',
        branchName: branch ? branch.title : '–',
        staffName: staff ? staff.title : '',
        staffEmail: staff ? staff.email : '',
        deliveryAddress: deliveryText(order, home),
        bookSize: order.bookSize || '',
        copies: String(Number(order.copies) || 1),
        book: bookText(order),
        font: fontText(order),
        contentSummary: order.contentSummary || '',
        comments: order.comments || '–',
        dropboxLink: order.dropboxFolder || '',
        portalUrl: portal,
        orderUrl
    };
}

// ---------- uploads ----------

function cleanFiles(list) {
    return list.map(f => {
        const kind = KINDS[f && f.kind] ? f.kind : null;
        if (!kind) fail('INVALID', 'That type of file can\'t be added here.');
        const size = Number(f.size) || 0;
        if (size <= 0) fail('INVALID', 'That file looks empty.');
        if (size > F_LIMITS.MAX_FILE_BYTES) fail('TOO_BIG', (f.name || 'This file') + ' is larger than 150 MB. Please shorten it, or contact Heyday and we\'ll help.');
        const name = String(f.name || 'file');
        const dot = name.lastIndexOf('.');
        const rawExt = (dot > 0 ? name.slice(dot + 1) : '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
        if (KINDS[kind].exts && !KINDS[kind].exts.includes(rawExt)) fail('INVALID', (f.name || 'This file') + ': stories can be uploaded as Word (.doc, .docx) or PDF files.');
        const ext = rawExt || (kind === 'video' ? 'mp4' : kind === 'audio' ? 'm4a' : 'jpg');
        const base = dropbox.safeName(dot > 0 ? name.slice(0, dot) : name, 50);
        const d = Number(f.duration);
        return { kind, size, ext, base, originalName: clean(name, 200), durationSec: Number.isFinite(d) && d > 0 ? Math.round(d) : 0 };
    });
}

async function assertDropbox() {
    try { await dropbox.ensureReady(); } catch (e) {
        console.error('[Funeral] Dropbox not ready', e);
        fail('UPLOADS_PAUSED', 'Uploads are paused for a moment. Please try again in a few minutes, or contact Heyday if it keeps happening.');
    }
}

const positive = (v, d) => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : d; };

// The client's upload limits, from Heyday Settings (defaults: 240 photos; 20 videos and audio
// together). FUNERAL_AUDIO_COUNTS_IN_LIMIT = "no" makes the 20 count videos only.
// Artefacts and story documents are never counted.
export function fileLimits(settings = {}) {
    const audioIn = !/^(no|false|0|n)$/i.test(String(settings[F_SETTINGS.AUDIO_COUNTS_IN_LIMIT] || LIMIT_DEFAULTS.AUDIO_COUNTS_IN_LIMIT).trim());
    const rec = positive(settings[F_SETTINGS.MAX_VIDEOS_AND_AUDIO], LIMIT_DEFAULTS.MAX_VIDEOS_AND_AUDIO);
    return [
        { kinds: ['photo'], max: positive(settings[F_SETTINGS.MAX_PHOTOS], LIMIT_DEFAULTS.MAX_PHOTOS), label: 'photos' },
        audioIn ? { kinds: ['video', 'audio'], max: rec, label: 'videos and recordings' } : { kinds: ['video'], max: rec, label: 'videos' }
    ];
}

// Stops an order going over the limits. adding = { kind: number of new files }.
// Files that failed to upload don't count.
async function assertLimits(orderId, adding, settings) {
    for (const group of fileLimits(settings)) {
        const extra = group.kinds.reduce((sum, k) => sum + (adding[k] || 0), 0);
        if (!extra) continue;
        let used = 0;
        for (const k of group.kinds) used += await wixData.query(C.FILES).eq('order', orderId).eq('kind', k).ne('state', 'failed').count(OPTS);
        if (used + extra > group.max) {
            const left = Math.max(0, group.max - used);
            fail('LIMIT', 'A book can have up to ' + group.max + ' ' + group.label + '. ' +
                (left ? 'This order has ' + used + ', so you can add ' + left + ' more.' : 'This order already has ' + used + '.'));
        }
    }
}

// The highest number used so far for a kind (files are named 001_…, 002_…). Uses the numbers in the
// names rather than a count, so a removed file's number is never given to a new file.
// Typed stories and story documents share the Stories folder, so they share the numbering.
const numberIn = p => { const m = /\/(\d+)_[^/]*$/.exec(String(p || '')); return m ? parseInt(m[1], 10) : 0; };
async function lastNumber(orderId, kind) {
    let rows = await findAll(wixData.query(C.FILES).eq('order', orderId).eq('kind', kind));
    if (kind === 'story') rows = rows.concat(await findAll(wixData.query(C.STORIES).eq('order', orderId)));
    return rows.reduce((max, r) => Math.max(max, numberIn(r.dropboxPath)), 0);
}

// Prepares up to UPLOAD_BATCH files: creates their rows and one-time Dropbox upload links.
export async function prepareUploads(who, { orderId, files } = {}) {
    const order = await requireOrder(who, orderId);
    assertContentOpen(order);
    const list = Array.isArray(files) ? files.slice(0, F_LIMITS.UPLOAD_BATCH) : [];
    if (!list.length) return { uploads: [] };
    const checked = cleanFiles(list);
    const adding = {};
    checked.forEach(f => { adding[f.kind] = (adding[f.kind] || 0) + 1; });
    await assertLimits(order._id, adding, who.settings);
    await assertDropbox();
    const seq = {};
    for (const kind of Object.keys(adding)) seq[kind] = await lastNumber(order._id, kind);
    const planned = checked.map(f => {
        seq[f.kind] += 1;
        const fileName = pad(seq[f.kind], 3) + '_' + f.base + '.' + f.ext;
        return { f, fileName, path: order.dropboxPath + '/' + KINDS[f.kind].folder + '/' + fileName };
    });
    const created = [];
    try {
        return {
            uploads: await mapLimit(planned, F_LIMITS.UPLOAD_CONCURRENCY, async ({ f, fileName, path }) => {
                const row = await wixData.insert(C.FILES, {
                    title: fileName, order: order._id, kind: f.kind, note: '', dropboxPath: path, sizeBytes: f.size,
                    durationSec: f.durationSec, state: 'pending', originalName: f.originalName, thumb: ''
                }, OPTS);
                created.push(row._id);
                return { fileId: row._id, fileName, uploadUrl: await dropbox.getTemporaryUploadLink(path) };
            })
        };
    } catch (e) {
        for (const id of created) { try { await wixData.remove(C.FILES, id, OPTS); } catch (err) { /* best effort */ } }
        console.error('[Funeral] could not prepare uploads', e);
        if (e instanceof FuneralError) throw e;
        fail('UPLOADS_PAUSED', 'We couldn\'t get your files ready. Please try again in a moment.');
    }
}

async function requireFile(who, fileId) {
    const file = fileId ? await wixData.get(C.FILES, fileId, OPTS) : null;
    if (!file) fail('NOT_FOUND', 'File not found.');
    const order = await requireOrder(who, refId(file.order));
    return { file, order };
}

// The browser says which uploads finished; Dropbox is checked before a file counts as saved.
// Drafts: the first photo (in the order shown) is the cover until staff pick another one or
// untick it (NO_COVER). Runs after photos are saved and after the cover photo is removed.
async function defaultCover(orderId) {
    const order = await wixData.get(C.ORDERS, orderId, OPTS);
    if (!order || order.stage !== STAGE.DRAFT || order.coverFileId || order.coverPhoto === NO_COVER) return;
    const photos = (await findAll(wixData.query(C.FILES).eq('order', orderId).eq('kind', 'photo').eq('state', 'saved'))).sort(byName);
    if (!photos.length) return;
    order.coverFileId = photos[0]._id;
    order.coverPhoto = photos[0].title;
    await wixData.update(C.ORDERS, order, OPTS);
}

export async function confirmUploads(who, items, visit) {
    const list = Array.isArray(items) ? items.slice(0, F_LIMITS.UPLOAD_BATCH) : [];
    const changed = new Set();
    const drafts = new Set();
    const results = await mapLimit(list, F_LIMITS.UPLOAD_CONCURRENCY, async (it) => {
        try {
            const { file, order } = await requireFile(who, it && it.fileId);
            if (file.state === 'pending') {
                let saved = false;
                if (it.ok) {
                    try {
                        const meta = await dropbox.getMetadata(file.dropboxPath);
                        saved = Boolean(meta && meta['.tag'] === 'file');
                        if (saved && meta.size) file.sizeBytes = meta.size;
                    } catch (e) { console.error('[Funeral] could not check upload', file.dropboxPath, e); }
                }
                file.state = saved ? 'saved' : 'failed';
                if (saved && typeof it.thumb === 'string' && it.thumb.startsWith('data:image/') && it.thumb.length < 80000) file.thumb = it.thumb;
                await wixData.update(C.FILES, file, OPTS);
                if (saved && order.stage !== STAGE.DRAFT) changed.add(order._id);
                if (saved && order.stage === STAGE.DRAFT && file.kind === 'photo') drafts.add(order._id);
            }
            return { fileId: file._id, state: file.state };
        } catch (e) {
            return { fileId: it && it.fileId, state: 'error' };
        }
    });
    for (const id of drafts) await defaultCover(id);
    for (const id of changed) await afterContentChange(who, id, visit);
    return { results };
}

export async function retryUpload(who, fileId, visit) {
    const { file, order } = await requireFile(who, fileId);
    assertContentOpen(order);
    if (file.state === 'saved') return { state: 'saved' };
    if (file.state === 'failed') await assertLimits(order._id, { [file.kind]: 1 }, who.settings);
    await assertDropbox();
    const meta = await dropbox.getMetadata(file.dropboxPath).catch(() => null);
    if (meta && meta['.tag'] === 'file') {
        file.state = 'saved';
        await wixData.update(C.FILES, file, OPTS);
        if (order.stage !== STAGE.DRAFT) await afterContentChange(who, order._id, visit);
        else if (file.kind === 'photo') await defaultCover(order._id);
        return { state: 'saved' };
    }
    file.state = 'pending';
    await wixData.update(C.FILES, file, OPTS);
    return { state: 'pending', uploadUrl: await dropbox.getTemporaryUploadLink(file.dropboxPath) };
}

// Where a file removed from an unlocked order is kept: <order>/Removed/<same folder>/<name>.
function removedPath(order, path) {
    const p = String(path || '');
    const inside = p.startsWith(order.dropboxPath + '/') ? p.slice(order.dropboxPath.length + 1) : p.split('/').pop();
    return order.dropboxPath + '/' + REMOVED_FOLDER + '/' + inside;
}

// Draft: the file is deleted from Dropbox. Unlocked (already submitted) order: the Dropbox copy is
// kept and moved to the "Removed" folder, because the team may already be using it.
export async function removeFile(who, fileId, visit) {
    const { file, order } = await requireFile(who, fileId);
    assertContentOpen(order);
    const draft = order.stage === STAGE.DRAFT;
    if (!draft && order.coverFileId === file._id) {
        fail('INVALID', 'This photo is the chosen cover, so it can\'t be removed here. Please contact Heyday if the cover needs to change.');
    }
    if (file.state === 'saved') {
        if (draft) {
            try { await dropbox.deleteFile(file.dropboxPath); } catch (e) { console.warn('[Funeral] could not delete', file.dropboxPath, e && e.message); }
        } else {
            try { await dropbox.moveFile(file.dropboxPath, removedPath(order, file.dropboxPath)); } catch (e) { console.warn('[Funeral] could not move to Removed', file.dropboxPath, e && e.message); }
        }
    }
    await wixData.remove(C.FILES, file._id, OPTS);
    if (draft) {
        if (order.coverFileId === file._id) {
            order.coverFileId = '';
            order.coverPhoto = '';
            await wixData.update(C.ORDERS, order, OPTS);
            await defaultCover(order._id);
        }
        await writeNotes(order);
    } else if (file.state === 'saved') {
        await afterContentChange(who, order._id, visit);
    }
    return true;
}

export async function setFileNote(who, { fileId, note, visit } = {}) {
    const { file, order } = await requireFile(who, fileId);
    assertContentOpen(order);
    const text = clean(note, F_LIMITS.NOTE_MAX_CHARS);
    if (text === (file.note || '')) return { fileId: file._id, note: file.note || '' };
    file.note = text;
    await wixData.update(C.FILES, file, OPTS);
    if (order.stage === STAGE.DRAFT) await writeNotes(order);
    else await afterContentChange(who, order._id, visit);
    return { fileId: file._id, note: file.note };
}

export async function getFileLink(who, fileId) {
    const { file } = await requireFile(who, fileId);
    if (file.state !== 'saved') fail('NOT_FOUND', 'That file isn\'t available.');
    return { url: await dropbox.getTemporaryLink(file.dropboxPath), kind: file.kind, name: file.title };
}

// ---------- stories ----------

export async function addStory(who, { orderId, title, text, visit } = {}) {
    const order = await requireOrder(who, orderId);
    assertContentOpen(order);
    const t = clean(title, 150);
    const body = clean(text, F_LIMITS.STORY_MAX_CHARS);
    if (!t || !body) fail('INVALID', 'Please add a title and the story.');
    await assertDropbox();
    const n = (await lastNumber(order._id, 'story')) + 1;
    const path = order.dropboxPath + '/' + STORIES_FOLDER + '/' + pad(n, 3) + '_' + dropbox.safeName(t, 40) + '.txt';
    await dropbox.uploadText(path, t + '\n\n' + body + '\n');
    const story = await wixData.insert(C.STORIES, { title: t, order: order._id, text: body, dropboxPath: path }, OPTS);
    if (order.stage !== STAGE.DRAFT) await afterContentChange(who, order._id, visit);
    return { id: story._id, title: story.title, text: story.text };
}

export async function removeStory(who, storyId, visit) {
    const story = storyId ? await wixData.get(C.STORIES, storyId, OPTS) : null;
    if (!story) fail('NOT_FOUND', 'Story not found.');
    const order = await requireOrder(who, refId(story.order));
    assertContentOpen(order);
    if (order.stage === STAGE.DRAFT) {
        try { await dropbox.deleteFile(story.dropboxPath); } catch (e) { console.warn('[Funeral] could not delete story file', e && e.message); }
    } else {
        try { await dropbox.moveFile(story.dropboxPath, removedPath(order, story.dropboxPath)); } catch (e) { console.warn('[Funeral] could not move story to Removed', e && e.message); }
    }
    await wixData.remove(C.STORIES, story._id, OPTS);
    if (order.stage !== STAGE.DRAFT) await afterContentChange(who, order._id, visit);
    return true;
}

// ---------- large-file links (client, 21 Dec 2026) ----------
// For files too big to upload (e.g. a livestream recording): the funeral home pastes a share link.
// Links are only ever shown as clickable links, never embedded.

const linkOut = l => ({ id: l._id, url: l.title, note: l.note || '' });

export async function addLink(who, { orderId, url, note, visit } = {}) {
    const order = await requireOrder(who, orderId);
    assertContentOpen(order);
    const href = cleanLink(url);
    if (!href) fail('INVALID', 'Please paste a full link, starting with https:// or http://');
    const count = await wixData.query(C.LINKS).eq('order', order._id).count(OPTS);
    if (count >= F_LIMITS.MAX_LINKS) fail('LIMIT', 'An order can have up to ' + F_LIMITS.MAX_LINKS + ' links.');
    const row = await wixData.insert(C.LINKS, {
        title: href, order: order._id, note: clean(note, F_LIMITS.NOTE_MAX_CHARS), addedBy: who.staff.title || who.staff.email
    }, OPTS);
    if (order.stage !== STAGE.DRAFT) await afterContentChange(who, order._id, visit);
    return linkOut(row);
}

export async function removeLink(who, linkId, visit) {
    const link = linkId ? await wixData.get(C.LINKS, linkId, OPTS).catch(() => null) : null;
    if (!link) fail('NOT_FOUND', 'Link not found.');
    const order = await requireOrder(who, refId(link.order));
    assertContentOpen(order);
    await wixData.remove(C.LINKS, link._id, OPTS);
    if (order.stage !== STAGE.DRAFT) await afterContentChange(who, order._id, visit);
    return true;
}

// ---------- reading orders ----------

const fileOut = f => ({ id: f._id, kind: f.kind, name: f.title, originalName: f.originalName || '', note: f.note || '', size: f.sizeBytes || 0, duration: f.durationSec || 0, state: f.state, thumb: f.thumb || '' });

function orderSummary(o, staffById, branchById) {
    const s = staffById[refId(o.staff)];
    const b = branchById[refId(o.branch)];
    return {
        id: o._id, number: o.orderNumber || '', personName: o.personName || '', stage: o.stage, stageTitle: stageTitle(o.stage),
        branchId: refId(o.branch), branchName: b ? b.title : '', staffName: s ? s.title : '',
        submittedDate: o.submittedDate || null, createdDate: o._createdDate || null, unlocked: isUnlocked(o)
    };
}

export async function listOrders(who) {
    const orders = await findAll(wixData.query(C.ORDERS).eq('home', who.home._id));
    const staff = await findAll(wixData.query(C.STAFF).eq('home', who.home._id));
    const branches = await listBranches(who.home._id);
    const staffById = {};
    staff.forEach(s => { staffById[s._id] = s; });
    const branchById = {};
    branches.forEach(b => { branchById[b._id] = b; });
    return orders.map(o => orderSummary(o, staffById, branchById))
        .sort((a, b) => new Date(b.submittedDate || b.createdDate || 0) - new Date(a.submittedDate || a.createdDate || 0));
}

export async function getOrder(who, orderId) {
    let order = await requireOrder(who, orderId);
    order = await syncOrder(order, who.settings);
    const files = (await findAll(wixData.query(C.FILES).eq('order', order._id).ne('state', 'failed'))).sort(byName);
    const stories = (await findAll(wixData.query(C.STORIES).eq('order', order._id))).sort((a, b) => new Date(a._createdDate) - new Date(b._createdDate));
    const links = await listLinks(order._id);
    const proofs = (await findAll(wixData.query(C.PROOFS).eq('order', order._id).eq('processed', true))).sort((a, b) => a.version - b.version);
    const feedback = (await findAll(wixData.query(C.FEEDBACK).eq('order', order._id))).sort((a, b) => new Date(a.date) - new Date(b.date));
    const staff = refId(order.staff) ? await wixData.get(C.STAFF, refId(order.staff), OPTS) : null;
    const by = refId(order.submittedBy) ? await wixData.get(C.STAFF, refId(order.submittedBy), OPTS) : null;
    const branch = refId(order.branch) ? await wixData.get(C.BRANCHES, refId(order.branch), OPTS) : null;
    const staffNames = {};
    for (const f of feedback) {
        const id = refId(f.staff);
        if (id && !staffNames[id]) { const s = await wixData.get(C.STAFF, id, OPTS); staffNames[id] = s ? s.title : ''; }
    }
    const latest = proofs[proofs.length - 1];
    return {
        id: order._id,
        number: order.orderNumber,
        personName: order.personName,
        stage: order.stage,
        stageTitle: stageTitle(order.stage),
        reachedStages: order.reachedStages || [],
        editable: order.stage === STAGE.DRAFT,
        unlocked: isUnlocked(order),
        branchId: refId(order.branch), branchName: branch ? branch.title : '',
        staffId: refId(order.staff), staffName: staff ? staff.title : '',
        submittedBy: by ? by.title : '', submittedDate: order.submittedDate || null,
        useRegistered: order.usesRegisteredAddress !== false,
        deliveryAddress: order.usesRegisteredAddress !== false ? '' : (order.deliveryAddress || ''),
        deliveryText: deliveryText(order, who.home),
        bookSize: order.bookSize || '', copies: Number(order.copies) || 1,
        coverFileId: order.coverFileId || '', coverNone: !order.coverFileId && order.coverPhoto === NO_COVER, coverWording: order.coverWording || '', font: order.font || '', comments: order.comments || '',
        termsAcceptedDate: order.termsAcceptedDate || null,
        files: files.map(fileOut),
        stories: stories.map(s => ({ id: s._id, title: s.title, text: s.text })),
        links: links.map(linkOut),
        trackingNumber: clean(order.trackingNumber, 200), trackingLink: cleanLink(order.trackingLink),
        proofs: proofs.map(p => ({ id: p._id, version: p.version, date: p.uploadedDate || p._createdDate })),
        latestProofId: latest ? latest._id : null,
        canReview: Boolean(latest) && order.stage === STAGE.READY,
        feedback: feedback.map(f => ({ version: f.version, action: f.action, notes: f.notes || '', date: f.date, staffName: staffNames[refId(f.staff)] || '' }))
    };
}

// ---------- proofs ----------

// A link the portal can show a proof PDF from. Prefers the Dropbox copy; falls back to the Wix file.
export async function getProofLink(who, proofId) {
    const proof = proofId ? await wixData.get(C.PROOFS, proofId, OPTS) : null;
    if (!proof || !proof.processed) fail('NOT_FOUND', 'Proof not found.');
    const order = await requireOrder(who, refId(proof.order));
    let url = '';
    if (proof.dropboxPath) {
        try {
            const meta = await dropbox.getMetadata(proof.dropboxPath);
            if (meta && meta['.tag'] === 'file') url = await dropbox.getTemporaryLink(proof.dropboxPath);
        } catch (e) { console.warn('[Funeral] Dropbox proof copy not available', e && e.message); }
    }
    const wixUrl = await wixDownloadUrl(proof.pdf).catch(() => '');
    return {
        url: url || wixUrl, fallbackUrl: wixUrl, version: proof.version,
        fileName: order.orderNumber + '_' + dropbox.safeName(order.personName, 40) + '_v' + proof.version + '.pdf'
    };
}

async function wixDownloadUrl(fileUrl) {
    if (!fileUrl) return '';
    const fn = mediaManager && mediaManager.getDownloadUrl;
    if (typeof fn !== 'function') return '';
    return elevate(fn)(String(fileUrl));
}

export async function respondToProof(who, { proofId, action, notes } = {}) {
    const proof = proofId ? await wixData.get(C.PROOFS, proofId, OPTS) : null;
    if (!proof || !proof.processed) fail('NOT_FOUND', 'Proof not found.');
    const order = await requireOrder(who, refId(proof.order));
    const latest = (await findAll(wixData.query(C.PROOFS).eq('order', order._id).eq('processed', true))).sort((a, b) => b.version - a.version)[0];
    if (!latest || latest._id !== proof._id) fail('OLD_VERSION', 'Only the latest version (v' + (latest ? latest.version : '?') + ') can be approved or changed.');
    if (order.stage !== STAGE.READY) fail('NOT_READY', 'This version has already been reviewed.');
    const text = clean(notes, 5000);
    if (action !== 'approve' && action !== 'changes') fail('INVALID', 'Unknown action.');
    if (action === 'changes' && !text) fail('INVALID', 'Please type what you\'d like changed.');

    await wixData.insert(C.FEEDBACK, {
        title: order.orderNumber + ' v' + proof.version + (action === 'approve' ? ' approved' : ' changes requested'),
        order: order._id, proof: proof._id, version: proof.version, staff: who.staff._id,
        action: action === 'approve' ? 'Approved' : 'Changes requested', notes: text, date: new Date()
    }, OPTS);
    setStageByCode(order, action === 'approve' ? STAGE.APPROVED : STAGE.CHANGES, who.staff.title);
    if (action === 'approve' && (order.unlocked || order.unlockedDate)) {
        order.unlocked = false;
        order.unlockedDate = null;
        addLogLine(order, 'Locked again (book approved)');
    }
    await wixData.update(C.ORDERS, order, OPTS);

    const settings = who.settings;
    const vars = await emailVars(order, settings, { home: who.home });
    const creator = { email: vars.staffEmail, name: vars.staffName };
    const reviewer = { reviewerName: who.staff.title, version: String(proof.version), notes: text };
    if (action === 'changes') {
        await onceForOrder(order, 'changes-v' + proof.version, () => sendEmail(settings, F_EMAILS.CHANGES_RECEIVED, creator, { ...vars, ...reviewer }));
        await onceForOrder(order, 'team-changes-v' + proof.version, () => sendEmail(settings, F_EMAILS.TEAM_CHANGES, teamTo(settings), { ...vars, ...reviewer }));
    } else {
        await onceForOrder(order, 'approved', () => sendEmail(settings, F_EMAILS.APPROVED, creator, { ...vars, ...reviewer }));
        await onceForOrder(order, 'team-approved', () => sendEmail(settings, F_EMAILS.TEAM_APPROVED, teamTo(settings), { ...vars, ...reviewer }));
    }
    return getOrder(who, order._id);
}

// A proof row added by the team: give it a version, keep a copy in Dropbox, move the order to
// Ready for Review and e-mail the funeral home. Safe to call again (does nothing once processed).
export async function processProof(proof, settingsIn) {
    if (!proof || proof.processed) return proof;
    const orderId = refId(proof.order);
    if (!orderId || !proof.pdf) return proof; // not finished yet (the team is still filling in the row)
    const settings = settingsIn || await getSettings();
    const order = await wixData.get(C.ORDERS, orderId, OPTS);
    if (!order) return proof;
    if (!isPdfFile(proof.pdf)) {
        // Not processed, so swapping in a PDF on the same row sends it.
        if (proof.status === NOT_PDF) return proof;
        proof.status = NOT_PDF;
        proof.title = (order.orderNumber || '') + ' – not sent (not a PDF)';
        return wixData.update(C.PROOFS, proof, OPTS);
    }
    const problem = proofProblem(order);
    if (problem) {
        proof.processed = true;
        proof.status = 'Not sent: ' + problem;
        proof.title = (order.orderNumber || '') + ' – not sent';
        return wixData.update(C.PROOFS, proof, OPTS);
    }
    const done = await wixData.query(C.PROOFS).eq('order', order._id).eq('processed', true).isNotEmpty('version').count(OPTS);
    proof.version = done + 1;
    proof.uploadedDate = new Date();
    proof.processed = true;
    proof.title = order.orderNumber + ' v' + proof.version;
    proof.status = 'Sent to the funeral home';
    proof.dropboxPath = order.dropboxPath ? order.dropboxPath + '/' + PROOFS_FOLDER + '/' + order.orderNumber + '_v' + proof.version + '.pdf' : '';
    proof = await wixData.update(C.PROOFS, proof, OPTS);
    if (proof.dropboxPath) {
        try {
            const url = await wixDownloadUrl(proof.pdf);
            if (url) await dropbox.saveUrl(proof.dropboxPath, url);
        } catch (e) { console.error('[Funeral] could not copy proof to Dropbox', e); }
    }
    setStageByCode(order, STAGE.READY, 'Heyday team, proof v' + proof.version);
    await wixData.update(C.ORDERS, order, OPTS);
    const vars = await emailVars(order, settings);
    await onceForOrder(order, 'proof-v' + proof.version, () =>
        sendEmail(settings, F_EMAILS.PROOF_READY, { email: vars.staffEmail, name: vars.staffName }, { ...vars, version: String(proof.version) }));
    return proof;
}

export async function getOrderRow(orderId) {
    return orderId ? wixData.get(C.ORDERS, orderId, OPTS).catch(() => null) : null;
}

const NOT_PDF = 'Not sent: please upload a PDF file';

// Is this Wix file a PDF? (wix:document://v1/ugd/<id>.pdf/<name>.pdf)
export function isPdfFile(fileUrl) {
    const parts = String(fileUrl || '').split(/[?#]/)[0].split('/');
    return parts.some(p => /\.pdf$/i.test(p));
}

// Why a proof can't be added to this order right now ('' = fine).
export function proofProblem(order) {
    if (!order) return 'the order was not found';
    if (order.stage === STAGE.DRAFT) return 'this order hasn\'t been submitted yet';
    if (order.stage === STAGE.APPROVED || order.stage === STAGE.COMPLETED) return 'this book is already approved';
    return '';
}

// ---------- stage changes made by the team in the CMS ----------

const TEAM_STAGES = [STAGE.CONTENT_RECEIVED, STAGE.IN_PRODUCTION, STAGE.COMPLETED];

// Checks a stage the team picked in the CMS. Changes `order` in place:
// a valid change is logged; an invalid one is put back to the last checked stage.
// Returns { changed, reverted, reason }.
export function checkTeamStage(order) {
    const before = order.confirmedStage || STAGE.DRAFT;
    const wanted = refId(order.stage) || before;
    order.stage = wanted;
    if (wanted === before) return { changed: false };
    const reached = Array.isArray(order.reachedStages) ? order.reachedStages : [];
    let reason = '';
    if (!TEAM_STAGES.includes(wanted)) reason = stageTitle(wanted) + ' is set automatically';
    else if (before === STAGE.DRAFT) reason = 'the order hasn\'t been submitted yet';
    else if (wanted === STAGE.COMPLETED && !reached.includes(STAGE.APPROVED)) reason = 'the book hasn\'t been approved yet';
    else if (wanted !== STAGE.COMPLETED && (reached.includes(STAGE.APPROVED) || before === STAGE.COMPLETED)) reason = 'the book is already approved';
    if (reason) {
        order.stage = before;
        console.warn('[Funeral] stage change undone on ' + order.orderNumber + ': ' + reason);
        return { changed: false, reverted: true, reason };
    }
    order.confirmedStage = wanted;
    addStageLog(order, wanted, 'Heyday team');
    return { changed: true, stage: wanted };
}

// E-mails that follow a stage the team set (only "dispatched" has one).
// The tracking number / link are included if the team filled them in before setting the stage.
export async function afterTeamStage(order, settingsIn) {
    if (order.stage !== STAGE.COMPLETED || (order.emailsSent || []).includes('dispatched')) return;
    const settings = settingsIn || await getSettings();
    const vars = await emailVars(order, settings);
    await onceForOrder(order, 'dispatched', () => sendEmail(settings, F_EMAILS.DISPATCHED, { email: vars.staffEmail, name: vars.staffName }, vars));
}

// ---------- "Unlocked" tick box (client, 21 Dec 2026) ----------

// Checks the "Unlocked" box the team ticks in the CMS so the funeral home can add or remove
// content on a submitted order. Changes `order` in place. Drafts don't need it and approved books
// can't be reopened, so the box is unticked again in those cases. The stage never changes.
export function checkUnlock(order) {
    const on = order.unlocked === true;
    if (on && (order.stage === STAGE.DRAFT || isApproved(order))) {
        const why = order.stage === STAGE.DRAFT ? 'the order hasn\'t been submitted yet' : 'the book is already approved';
        order.unlocked = false;
        order.unlockedDate = null;
        addLogLine(order, 'Unlock undone: ' + why);
        console.warn('[Funeral] unlock undone on ' + order.orderNumber + ': ' + why);
        return { changed: true, refused: why };
    }
    if (on && !order.unlockedDate) {
        order.unlockedDate = new Date();
        addLogLine(order, 'Unlocked for more content  (Heyday team)');
        return { changed: true, opened: true };
    }
    if (!on && order.unlockedDate) {
        order.unlockedDate = null;
        addLogLine(order, 'Locked again  (Heyday team)');
        return { changed: true, closed: true };
    }
    return { changed: false };
}

// E-mail 12 to the staff member on the order, once each time the order is unlocked.
export async function afterUnlock(order, settingsIn) {
    if (!isUnlocked(order) || !order.unlockedDate) return;
    const key = 'unlocked-' + new Date(order.unlockedDate).getTime();
    if ((order.emailsSent || []).includes(key)) return;
    const settings = settingsIn || await getSettings();
    const vars = await emailVars(order, settings);
    await onceForOrder(order, key, () => sendEmail(settings, F_EMAILS.ORDER_UNLOCKED, { email: vars.staffEmail, name: vars.staffName }, vars));
}

// Brings one order up to date in case a CMS hook didn't run: checks a stage the team changed and
// the "Unlocked" box, sends missed dispatch / unlocked e-mails and processes proofs added more than
// a couple of minutes ago.
export async function syncOrder(order, settings) {
    const check = checkTeamStage(order);
    const lock = checkUnlock(order);
    if (check.changed || check.reverted || lock.changed) order = await wixData.update(C.ORDERS, order, OPTS);
    if (order.stage === STAGE.COMPLETED) await afterTeamStage(order, settings);
    await afterUnlock(order, settings);
    if (order.stage !== STAGE.DRAFT) {
        const cutoff = new Date(Date.now() - F_LIMITS.PROOF_SYNC_DELAY_MS);
        const waiting = await findAll(wixData.query(C.PROOFS).eq('order', order._id).ne('processed', true).lt('_createdDate', cutoff));
        for (const p of waiting.sort((a, b) => new Date(a._createdDate) - new Date(b._createdDate))) await processProof(p, settings);
        if (waiting.length) order = await wixData.get(C.ORDERS, order._id, OPTS);
    }
    return order;
}

// Welcome e-mail for a new staff member (once).
export async function welcomeStaff(staff, settingsIn) {
    if (!staff || staff.welcomeSentDate || staff.active === false || !isEmail(lower(staff.email))) return staff;
    const settings = settingsIn || await getSettings();
    const home = refId(staff.home) ? await wixData.get(C.HOMES, refId(staff.home), OPTS) : null;
    if (!home) return staff;
    staff.welcomeSentDate = new Date();
    staff = await wixData.update(C.STAFF, staff, OPTS);
    await sendEmail(settings, F_EMAILS.WELCOME, { email: lower(staff.email), name: staff.title }, {
        staffName: staff.title || '', homeName: home.title || '', portalUrl: settings[F_SETTINGS.PORTAL_URL] || ''
    });
    return staff;
}

// Tidies a staff row typed in the CMS (e-mail in lower case, active by default).
export function tidyStaff(staff) {
    staff.email = lower(staff.email);
    if (staff.active === undefined || staff.active === null) staff.active = true;
    return staff;
}
export function tidyHome(home) {
    if (home.active === undefined || home.active === null) home.active = true;
    return home;
}

// Hourly safety net (jobs.config) in case CMS hooks didn't run.
export async function syncAll() {
    const settings = await getSettings();
    const homes = await findAll(wixData.query(C.HOMES));
    for (const h of homes) { if (!h.code) { try { await ensureHomeCode(h); } catch (e) { console.error('[Funeral] home code', e); } } }
    const staff = await findAll(wixData.query(C.STAFF).isEmpty('welcomeSentDate'));
    for (const s of staff) { try { await welcomeStaff(tidyStaff(s), settings); } catch (e) { console.error('[Funeral] welcome', e); } }
    const orders = await findAll(wixData.query(C.ORDERS).ne('stage', STAGE.DRAFT));
    for (const o of orders) { try { await syncOrder(o, settings); } catch (e) { console.error('[Funeral] sync order', o.orderNumber, e); } }
    return { homes: homes.length, staff: staff.length, orders: orders.length };
}

// ---------- the portal's first call ----------

export async function getPortalState() {
    const who = await whoAmI();
    const settings = who.settings;
    const base = {
        state: who.state,
        supportEmail: settings[F_SETTINGS.SUPPORT_EMAIL] || 'support@heyday-journal.com',
        signupTermsUrl: settings[F_SETTINGS.SIGNUP_TERMS_URL] || '',
        orderTermsUrl: settings[F_SETTINGS.ORDER_TERMS_URL] || '',
        member: { email: who.member.email }
    };
    if (who.state === 'no-access') return base;
    const branches = await listBranches(who.home._id);
    const staff = (await findAll(wixData.query(C.STAFF).eq('home', who.home._id))).filter(s => s.active !== false);
    return {
        ...base,
        me: { id: who.staff._id, name: who.staff.title || who.staff.email, email: who.staff.email, branchId: refId(who.staff.branch) },
        home: { id: who.home._id, name: who.home.title || '', address: who.home.address || '' },
        branches: branches.map(branchOut),
        staff: staff.map(staffOut).sort((a, b) => a.name.localeCompare(b.name)),
        fonts: FONTS,
        stages: STAGES.filter(s => s.key !== STAGE.DRAFT).map(s => ({ key: s.key, title: s.title })),
        bookName: BOOK_NAME,
        bookSizes: BOOK_SIZES,
        limits: { maxFileBytes: F_LIMITS.MAX_FILE_BYTES, uploadBatch: F_LIMITS.UPLOAD_BATCH, maxCopies: F_LIMITS.MAX_COPIES, maxLinks: F_LIMITS.MAX_LINKS, files: fileLimits(settings) },
        orders: who.state === 'ok' ? await listOrders(who) : []
    };
}
