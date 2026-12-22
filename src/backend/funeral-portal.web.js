// Web methods for the funeral home portal (<funeral-portal>, via public/funeral/funeral-controller.js).
// Every method runs for the logged-in member, checks they are active staff who accepted the terms,
// and core.js checks that each order, file and proof belongs to their own funeral home.
import { Permissions, webMethod } from 'wix-web-module';
import * as core from 'backend/funeral/core';

// Wix needs the function passed to webMethod written inline: webMethod(perm, async (...args) => run(fn, args)).
async function run(fn, args) {
    try {
        return { ok: true, data: await fn(...args) };
    } catch (e) {
        if (e instanceof core.FuneralError || e.code) return { ok: false, code: e.code || 'ERROR', message: e.message };
        console.error('[Funeral] portal error', e);
        return { ok: false, code: 'ERROR', message: 'Something went wrong. Please try again.' };
    }
}

// Runs fn(who, ...args) for an active staff member who accepted the sign-up terms.
const asStaff = fn => async (...args) => fn(await core.requireStaff(), ...args);

export const getFuneralPortal = webMethod(Permissions.SiteMember, async (...args) => run(() => core.getPortalState(), args));
export const acceptSignupTerms = webMethod(Permissions.SiteMember, async (...args) => run(p => core.acceptSignupTerms(p), args));
export const listOrders = webMethod(Permissions.SiteMember, async (...args) => run(asStaff(who => core.listOrders(who)), args));
export const getOrder = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id) => core.getOrder(who, id)), args));
export const saveOrderDetails = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.saveOrderDetails(who, p)), args));
export const savePreferences = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.savePreferences(who, p)), args));
export const deleteDraft = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id) => core.deleteDraft(who, id)), args));
export const submitOrder = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.submitOrder(who, p)), args));
export const prepareUploads = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.prepareUploads(who, p)), args));
export const confirmUploads = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, items, visit) => core.confirmUploads(who, items, visit)), args));
export const retryUpload = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id, visit) => core.retryUpload(who, id, visit)), args));
export const removeFile = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id, visit) => core.removeFile(who, id, visit)), args));
export const setFileNote = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.setFileNote(who, p)), args));
export const getFileLink = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id) => core.getFileLink(who, id)), args));
export const addStory = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.addStory(who, p)), args));
export const removeStory = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id, visit) => core.removeStory(who, id, visit)), args));
export const addLink = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.addLink(who, p)), args));
export const removeLink = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id, visit) => core.removeLink(who, id, visit)), args));
export const getProofLink = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, id) => core.getProofLink(who, id)), args));
export const respondToProof = webMethod(Permissions.SiteMember, async (...args) => run(asStaff((who, p) => core.respondToProof(who, p)), args));
