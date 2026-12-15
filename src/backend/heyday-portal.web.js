// Web methods called by the Heyday portal custom element (via the page code).
// Every method runs for the logged-in member only, and core.js checks that each
// child, memory and file belongs to that member's family.
import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';
import * as core from 'backend/heyday/core';
import { LIMITS, COLLECTIONS, SETTING_KEYS } from 'backend/heyday/config';

// Wix needs the function passed to webMethod to be written inline, so each method is
// webMethod(perm, async (...args) => run(fn, args)), not webMethod(perm, run(fn)).
async function run(fn, args) {
    try {
        return { ok: true, data: await fn(...args) };
    } catch (e) {
        if (e instanceof core.PortalError || e.code) {
            return { ok: false, code: e.code || 'ERROR', message: e.message };
        }
        console.error('Heyday portal error', e);
        return { ok: false, code: 'ERROR', message: 'Something went wrong. Please try again.' };
    }
}

export const getPortal = webMethod(Permissions.SiteMember, async (...args) => run(async (client = {}) => {
    const { member, family } = await core.getFamilyForCurrentMember({ refreshOrders: true });
    if (!family) {
        return { state: 'no-family', member: { firstName: member.firstName, email: member.email } };
    }
    if (client.timezone && client.timezone !== family.timezone) {
        family.timezone = String(client.timezone).slice(0, 60);
        await wixData.update(COLLECTIONS.FAMILIES, family, { suppressAuth: true });
    }
    const settings = await core.getSettings();
    const localDate = client.localDate || core.localDateIn(family.timezone);
    const week = core.weekNumberFor(localDate, settings[SETTING_KEYS.WEEK1_START]);
    const prompts = await core.listReleasedPrompts(week);
    const children = await core.listChildren(family);
    const summaries = [];
    for (const c of children) summaries.push(await core.childSummary(c));

    return {
        state: !family.folderName || !children.length ? 'needs-setup' : 'ok',
        member: { firstName: member.firstName, email: member.email },
        family: {
            familyName: family.familyName || '',
            familyCode: family.familyCode,
            bookCredits: family.bookCredits || 0,
            childSlots: Array.isArray(family.slots) ? family.slots.length : 0,
            freeSlots: core.freeSlots(family),
            emailReminders: family.emailReminders !== false,
            reminderDay: family.reminderDay === undefined ? 1 : family.reminderDay,
            reminderTime: family.reminderTime || '09:00'
        },
        children: summaries,
        canAddChild: core.freeSlots(family).A + core.freeSlots(family).B > 0,
        week,
        week1Start: settings[SETTING_KEYS.WEEK1_START] || '',
        promptOfWeek: core.pickPromptOfWeek(prompts, week),
        prompts,
        limits: LIMITS,
        bookProductUrl: settings[SETTING_KEYS.BOOK_PRODUCT_URL] || '',
        packageUrls: { A: settings[SETTING_KEYS.PACKAGE_A_URL] || '', B: settings[SETTING_KEYS.PACKAGE_B_URL] || '' },
        portalUrl: settings[SETTING_KEYS.PORTAL_URL] || ''
    };
}, args));

export const setupFamily = webMethod(Permissions.SiteMember, async (...args) => run(async ({ familyName, childName, birthday, packageType } = {}) => {
    let { family } = await core.requireFamily();
    family = await core.setFamilyName(family, familyName);
    const children = await core.listChildren(family);
    if (!children.length) await core.addChild(family, { firstName: childName, birthday, packageType });
    return true;
}, args));

export const addChild = webMethod(Permissions.SiteMember, async (...args) => run(async ({ firstName, birthday, packageType } = {}) => {
    const { family } = await core.requireFamily();
    const child = await core.addChild(family, { firstName, birthday, packageType });
    return core.childSummary(child);
}, args));

export const beginMemory = webMethod(Permissions.SiteMember, async (...args) => run(async (payload = {}) => {
    const { family } = await core.requireFamily();
    return core.beginMemory(family, payload);
}, args));

export const completeFile = webMethod(Permissions.SiteMember, async (...args) => run(async (payload = {}) => {
    const { family } = await core.requireFamily();
    return core.completeFile(family, payload);
}, args));

export const completeFiles = webMethod(Permissions.SiteMember, async (...args) => run(async (items) => {
    const { family } = await core.requireFamily();
    return core.completeFiles(family, items);
}, args));

export const deleteFile = webMethod(Permissions.SiteMember, async (...args) => run(async (fileId) => {
    const { family } = await core.requireFamily();
    return core.deleteFile(family, fileId);
}, args));

export const addUploads = webMethod(Permissions.SiteMember, async (...args) => run(async (payload) => {
    const { family } = await core.requireFamily();
    return core.addUploads(family, payload);
}, args));

export const retryFile = webMethod(Permissions.SiteMember, async (...args) => run(async (fileId) => {
    const { family } = await core.requireFamily();
    return core.retryFile(family, fileId);
}, args));

export const discardMemory = webMethod(Permissions.SiteMember, async (...args) => run(async (memoryId) => {
    const { family } = await core.requireFamily();
    return core.discardMemory(family, memoryId);
}, args));

export const updateStory = webMethod(Permissions.SiteMember, async (...args) => run(async (payload = {}) => {
    const { family } = await core.requireFamily();
    return core.updateStory(family, payload);
}, args));

export const listMemories = webMethod(Permissions.SiteMember, async (...args) => run(async (payload = {}) => {
    const { family } = await core.requireFamily();
    return core.listMemories(family, payload);
}, args));

export const getFileLink = webMethod(Permissions.SiteMember, async (...args) => run(async (fileId) => {
    const { family } = await core.requireFamily();
    return core.getFileLink(family, fileId);
}, args));

export const getChild = webMethod(Permissions.SiteMember, async (...args) => run(async (childId) => {
    const { family } = await core.requireFamily();
    return core.childSummary(await core.requireChild(family, childId));
}, args));

export const requestBook = webMethod(Permissions.SiteMember, async (...args) => run(async (childId) => {
    const { family, member } = await core.requireFamily({ refreshOrders: true });
    return core.requestBook(family, member, childId);
}, args));

export const getCopyQuote = webMethod(Permissions.SiteMember, async (...args) => run(async (childId) => {
    const { family } = await core.requireFamily();
    return core.getCopyQuote(family, childId);
}, args));

export const startCopyOrder = webMethod(Permissions.SiteMember, async (...args) => run(async (childId, copies) => {
    const { family, member } = await core.requireFamily();
    return core.startCopyOrder(family, member, childId, copies);
}, args));

export const setReminders = webMethod(Permissions.SiteMember, async (...args) => run(async (prefs = {}) => {
    const { family } = await core.requireFamily();
    const f = await core.setReminders(family, prefs);
    return { emailReminders: f.emailReminders, reminderDay: f.reminderDay, reminderTime: f.reminderTime };
}, args));
