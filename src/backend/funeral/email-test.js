// TEST ONLY: sends the funeral triggered e-mails with sample values to one address,
// so the wording, layout and subject variables can be checked.
// Use the Run (play) button next to a function in the Wix code editor.
// Not callable from the website (plain backend file, no web methods). Delete before launch.
import { contacts, triggeredEmails } from 'wix-crm-backend';

const TEST_TO = 'faizanalimian@gmail.com';

const EMAIL_IDS = [
    'funeral_approved',
    'funeral_changes_received',
    'funeral_dispatched',
    'funeral_order_received',
    'funeral_order_unlocked',
    'funeral_proof_ready',
    'funeral_team_approved',
    'funeral_team_changes',
    'funeral_team_content_added',
    'funeral_team_new_order',
    'funeral_welcome'
];

const SAMPLE = {
    staffName: 'Jessica Lee',
    staffEmail: 'jessica@example.com',
    homeName: 'Harbour Funeral Services',
    branchName: 'Auckland Central',
    personName: 'Margaret Smith',
    orderNumber: 'HD-TEST',
    deliveryAddress: '18 Harbour Road, Auckland 1010',
    book: 'Remembrance Book A4, 2 copies',
    bookSize: 'A4',
    copies: '2',
    font: 'Playfair',
    contentSummary: '8 photos, 1 video, 1 recording, 2 stories, 1 artefact, 2 large file links',
    comments: 'Please include the garden photographs.',
    photoCount: '8',
    videoCount: '1',
    audioCount: '1',
    recordingCount: '2',
    storyCount: '2',
    artefactCount: '1',
    linkCount: '2',
    largeFileLinks: 'https://drive.google.com/file/d/example – Livestream of the service\nhttps://we.tl/t-example',
    trackingNumber: 'NZ00123456789',
    trackingLink: 'https://www.nzpost.co.nz/tools/tracking',
    trackingText: 'Tracking number: NZ00123456789',
    trackingUrl: 'https://www.nzpost.co.nz/tools/tracking',
    version: '2',
    reviewerName: 'Jessica Lee',
    notes: 'Please make the photo on page 4 larger.',
    submittedBy: 'Jessica Lee',
    submittedByEmail: 'jessica@example.com',
    addedBy: 'Jessica Lee',
    addedByEmail: 'jessica@example.com',
    dropboxLink: 'https://www.dropbox.com',
    portalUrl: 'https://www.heyday-journal.com',
    orderUrl: 'https://www.heyday-journal.com'
};

async function testContactId() {
    const found = await contacts.queryContacts().eq('info.emails.email', TEST_TO).limit(1).find({ suppressAuth: true });
    if (found.items[0]) return found.items[0]._id;
    const created = await contacts.createContact({ name: { first: 'Heyday', last: 'Test' }, emails: [{ email: TEST_TO }] }, { suppressAuth: true });
    return created._id;
}

// One button each, no typing needed.
export async function testApproved() {
    return sendTestEmail('funeral_approved');
}

export async function testChangesReceived() {
    return sendTestEmail('funeral_changes_received');
}

// Sends one e-mail. Change the ID to test a different one.
// The Run button passes null when the box is left empty, so fall back to the first e-mail.
export async function sendTestEmail(emailId) {
    emailId = (typeof emailId === 'string' && emailId.trim()) ? emailId.trim() : 'funeral_approved';
    try {
        await triggeredEmails.emailContact(emailId, await testContactId(), { variables: SAMPLE });
        return 'Sent ' + emailId + ' to ' + TEST_TO;
    } catch (e) {
        return 'FAILED ' + emailId + ': ' + (e && e.message ? e.message : String(e));
    }
}

// Sends every funeral e-mail (11). Ones not created in Wix yet show as FAILED.
export async function sendAllTestEmails() {
    const results = [];
    for (const id of EMAIL_IDS) results.push(await sendTestEmail(id));
    return results;
}
