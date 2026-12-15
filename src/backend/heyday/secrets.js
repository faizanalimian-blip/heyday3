// Read and write values in the Wix Secrets Manager (Dashboard > Developer Tools > Secrets Manager).
import { secrets } from 'wix-secrets-backend.v2';
import { elevate } from 'wix-auth';

// Elevate at call time, not at load time: if a Wix API is missing we get a clear error
// instead of the whole backend module failing to load.
function elevated(name) {
    return (...args) => {
        const fn = secrets && secrets[name];
        if (typeof fn !== 'function') throw new Error('Wix secrets API not available: ' + name);
        return elevate(fn)(...args);
    };
}

const elevatedGetSecretValue = elevated('getSecretValue');
const elevatedListSecretInfo = elevated('listSecretInfo');
const elevatedCreateSecret = elevated('createSecret');
const elevatedUpdateSecret = elevated('updateSecret');

export async function readSecret(name) {
    try {
        const res = await elevatedGetSecretValue(name);
        return (res && res.value) || null;
    } catch (e) {
        console.warn('Heyday readSecret failed:', name, e && e.message ? e.message : e);
        return null;
    }
}

export async function writeSecret(name, value, description) {
    const list = await elevatedListSecretInfo();
    const existing = ((list && list.secrets) || []).find(s => s.name === name);
    if (existing) {
        await elevatedUpdateSecret(existing._id, { name, value, description });
    } else {
        await elevatedCreateSecret({ name, value, description });
    }
}
