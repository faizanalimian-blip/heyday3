// Backend events.
import { applyOrder } from 'backend/heyday/core';

function orderFrom(event) {
    return (event && event.data && event.data.order) || (event && event.order) || (event && event.entity) || null;
}

// Heyday: a paid Package A / Package B / book order opens or updates the family's portal.
export async function wixEcom_onOrderApproved(event) {
    try {
        await applyOrder(orderFrom(event));
    } catch (e) {
        console.error('Heyday: could not apply approved order', e);
    }
}

// Covers orders that are approved first and paid later (e.g. manual payments).
export async function wixEcom_onOrderPaymentStatusUpdated(event) {
    try {
        await applyOrder(orderFrom(event));
    } catch (e) {
        console.error('Heyday: could not apply paid order', e);
    }
}
