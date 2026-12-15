// Dropbox client for the Heyday portal.
// The Dropbox app uses "App folder" access, so every path here is relative to
// Dropbox/Apps/<app name>/ and the portal can never reach the rest of the account.
import { fetch } from 'wix-fetch';
import { readSecret, writeSecret } from './secrets';
import { SECRET_NAMES } from './config';

const API = 'https://api.dropboxapi.com';
const CONTENT = 'https://content.dropboxapi.com';

let cachedToken = null;
let cachedTokenExpiry = 0;

async function appCredentials() {
    const key = await readSecret(SECRET_NAMES.DROPBOX_APP_KEY);
    const secret = await readSecret(SECRET_NAMES.DROPBOX_APP_SECRET);
    if (!key || !secret) {
        throw new Error('Dropbox is not set up yet: add DROPBOX_APP_KEY and DROPBOX_APP_SECRET in the Secrets Manager.');
    }
    return { key, secret };
}

function formBody(params) {
    return Object.keys(params)
        .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
        .join('&');
}

export async function getAuthorizeUrl() {
    const { key } = await appCredentials();
    return 'https://www.dropbox.com/oauth2/authorize?client_id=' + encodeURIComponent(key) +
        '&response_type=code&token_access_type=offline';
}

// Swap the one-time code the admin pastes in for a long-lived refresh token.
export async function connectWithCode(code) {
    const { key, secret } = await appCredentials();
    const res = await fetch(API + '/oauth2/token', {
        method: 'post',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({ code: String(code).trim(), grant_type: 'authorization_code', client_id: key, client_secret: secret })
    });
    const data = await res.json();
    if (!res.ok || !data.refresh_token) {
        throw new Error('Dropbox did not accept that code (' + (data.error_description || data.error || res.status) + '). Get a new code and try again.');
    }
    await writeSecret(SECRET_NAMES.DROPBOX_REFRESH_TOKEN, data.refresh_token, 'Heyday portal Dropbox connection');
    cachedToken = data.access_token;
    cachedTokenExpiry = Date.now() + ((data.expires_in || 14400) - 300) * 1000;
    return true;
}

async function accessToken() {
    if (cachedToken && Date.now() < cachedTokenExpiry) return cachedToken;
    const { key, secret } = await appCredentials();
    const refresh = await readSecret(SECRET_NAMES.DROPBOX_REFRESH_TOKEN);
    if (!refresh) throw new Error('Dropbox is not connected yet. Open the Heyday admin page and connect Dropbox.');
    const res = await fetch(API + '/oauth2/token', {
        method: 'post',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({ grant_type: 'refresh_token', refresh_token: refresh, client_id: key, client_secret: secret })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new Error('Could not refresh the Dropbox connection (' + (data.error_description || data.error || res.status) + ').');
    }
    cachedToken = data.access_token;
    cachedTokenExpiry = Date.now() + ((data.expires_in || 14400) - 300) * 1000;
    return cachedToken;
}

// Throws if Dropbox can't be used right now (not connected, login expired, Dropbox down).
// Cheap when a token is cached; otherwise one token refresh call.
export async function ensureReady() {
    await accessToken();
    return true;
}

export async function isConnected() {
    return Boolean(await readSecret(SECRET_NAMES.DROPBOX_REFRESH_TOKEN));
}

async function rpc(endpoint, body) {
    const token = await accessToken();
    const res = await fetch(API + endpoint, {
        method: 'post',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = { error_summary: text }; }
    if (!res.ok) {
        const err = new Error('Dropbox ' + endpoint + ' failed: ' + ((data && data.error_summary) || res.status));
        err.dropbox = data;
        throw err;
    }
    return data;
}

// Dropbox-API-Arg must be ASCII, so escape anything outside it.
function headerSafeJson(obj) {
    return JSON.stringify(obj).replace(/[\u007f-￿]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
}

// A one-time link the browser uploads the file to directly (valid 4 hours, max 150 MB).
export async function getTemporaryUploadLink(path) {
    const data = await rpc('/2/files/get_temporary_upload_link', {
        commit_info: { path, mode: 'add', autorename: false, mute: true },
        duration: 14400
    });
    return data.link;
}

export async function getMetadata(path) {
    try {
        return await rpc('/2/files/get_metadata', { path });
    } catch (e) {
        if (e.dropbox && /not_found/.test(e.dropbox.error_summary || '')) return null;
        throw e;
    }
}

export async function uploadText(path, text) {
    const token = await accessToken();
    const res = await fetch(CONTENT + '/2/files/upload', {
        method: 'post',
        headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': headerSafeJson({ path, mode: 'overwrite', mute: true })
        },
        body: text
    });
    if (!res.ok) throw new Error('Could not save ' + path + ' to Dropbox (' + res.status + ').');
    return res.json();
}

export async function moveFile(fromPath, toPath) {
    return rpc('/2/files/move_v2', { from_path: fromPath, to_path: toPath, autorename: true });
}

export async function deleteFile(path) {
    return rpc('/2/files/delete_v2', { path });
}

// A short-lived (4 hour) link for viewing a file in the portal.
export async function getTemporaryLink(path) {
    const data = await rpc('/2/files/get_temporary_link', { path });
    return data.link;
}

// Dropbox downloads a file from a URL into the given path by itself (nothing passes through Wix).
// Used by the funeral portal to keep a copy of each PDF proof. Returns Dropbox's async job id.
export async function saveUrl(path, url) {
    const data = await rpc('/2/files/save_url', { path, url });
    return data && data.async_job_id;
}

// Safe file/folder name part: letters, numbers and hyphens only.
export function safeName(value, maxLength) {
    const clean = String(value || '')
        .normalize('NFKD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return (clean || 'Untitled').slice(0, maxLength || 40).replace(/-+$/, '');
}
