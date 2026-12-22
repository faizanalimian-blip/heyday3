// Heyday Funeral Home Portal – shared configuration.
// Separate from the kids' portal (backend/heyday/). Only HeydaySettings and the Dropbox
// connection are shared.

export const F_COLLECTIONS = {
    STAGES: 'FuneralStages',
    HOMES: 'FuneralHomes',
    BRANCHES: 'FuneralBranches',
    STAFF: 'FuneralStaff',
    ORDERS: 'FuneralOrders',
    FILES: 'FuneralFiles',
    STORIES: 'FuneralStories',
    PROOFS: 'FuneralProofs',
    FEEDBACK: 'FuneralFeedback',
    LINKS: 'FuneralLinks'
};

// The seven stages + Draft. The key is the row _id in FuneralStages, so the team picks the
// stage from a dropdown in the CMS (a reference field) and the code reads a fixed key.
export const STAGES = [
    { key: 'draft', title: 'Draft (not submitted yet)', position: 0 },
    { key: 'submitted', title: 'Order Submitted', position: 1 },
    { key: 'content-received', title: 'Content Received', position: 2 },
    { key: 'in-production', title: 'In Production', position: 3 },
    { key: 'ready-for-review', title: 'Ready for Review', position: 4 },
    { key: 'changes-requested', title: 'Changes Requested', position: 5 },
    { key: 'final-approval', title: 'Final Approval', position: 6 },
    { key: 'completed', title: 'Completed / Dispatched', position: 7 }
];
export const STAGE = {
    DRAFT: 'draft',
    SUBMITTED: 'submitted',
    CONTENT_RECEIVED: 'content-received',
    IN_PRODUCTION: 'in-production',
    READY: 'ready-for-review',
    CHANGES: 'changes-requested',
    APPROVED: 'final-approval',
    COMPLETED: 'completed'
};
export const stageTitle = key => (STAGES.find(s => s.key === key) || {}).title || key || '';

export const F_LIMITS = {
    MAX_FILE_BYTES: 150 * 1024 * 1024, // Dropbox temporary upload links accept up to 150 MB
    UPLOAD_BATCH: 10,                  // files prepared per server call (keeps calls under Wix's time limit)
    UPLOAD_CONCURRENCY: 5,
    STORY_MAX_CHARS: 50000,
    NOTE_MAX_CHARS: 1000,
    MAX_COPIES: 20,
    MAX_LINKS: 50,                     // large-file links per order
    LINK_MAX_CHARS: 2000,
    PROOF_SYNC_DELAY_MS: 2 * 60 * 1000 // the hourly job / portal only process proofs the CMS hook missed
};

// Most files one order can have (client, 16 and 21 Dec 2026). The team can change these in
// Heyday Settings (FUNERAL_MAX_PHOTOS, FUNERAL_MAX_VIDEOS_AND_AUDIO, FUNERAL_AUDIO_COUNTS_IN_LIMIT);
// these are the values used when a setting is missing or not a number above 0.
export const LIMIT_DEFAULTS = { MAX_PHOTOS: 240, MAX_VIDEOS_AND_AUDIO: 20, AUDIO_COUNTS_IN_LIMIT: 'yes' };

// File kinds and their Dropbox folders. Stories can be typed (FuneralStories) or uploaded as
// Word / PDF documents (kind "story", only these extensions).
export const KINDS = {
    photo: { folder: 'Photos', label: 'Photos' },
    video: { folder: 'Videos', label: 'Videos' },
    audio: { folder: 'Audio', label: 'Voice recordings & audio' },
    story: { folder: 'Stories', label: 'Story documents', exts: ['doc', 'docx', 'pdf'] },
    artefact: { folder: 'Artefacts', label: 'Artefacts & memorabilia' }
};
export const STORIES_FOLDER = 'Stories';
export const PROOFS_FOLDER = 'Proofs';
// Files removed from an unlocked (already submitted) order are moved here, not deleted.
export const REMOVED_FOLDER = 'Removed';

// Written in the order's 'Cover photo' field when staff untick the cover on purpose, so the
// first photo is not picked again for them.
export const NO_COVER = 'No cover photo (chosen by the funeral home)';
export const ROOT_FOLDER = '/Funeral Homes';

// The client's font list (16 Dec 2026). Optional: empty means Heyday chooses.
export const FONTS = ['Glory', 'Josefin Slab', 'Noto Serif Display', 'Nunito', 'Petit Formal Script', 'Playfair', 'Poppins', 'Quicksand', 'Sulphur Point'];

// One package, the "Remembrance Book", in two sizes.
export const BOOK_NAME = 'Remembrance Book';
export const BOOK_SIZES = ['A5', 'A4'];

// Keys in the existing HeydaySettings collection (key / value rows). Defaults are added by the
// "Set up funeral portal" button on the Heyday admin page when a key is missing.
export const F_SETTINGS = {
    TEAM_EMAIL: 'FUNERAL_TEAM_EMAIL',
    PORTAL_URL: 'FUNERAL_PORTAL_URL',
    SIGNUP_TERMS_URL: 'FUNERAL_SIGNUP_TERMS_URL',
    ORDER_TERMS_URL: 'FUNERAL_ORDER_TERMS_URL',
    SUPPORT_EMAIL: 'FUNERAL_SUPPORT_EMAIL',
    NEXT_ORDER_NUMBER: 'NEXT_FUNERAL_ORDER_NUMBER',
    NEXT_HOME_NUMBER: 'NEXT_FUNERAL_HOME_NUMBER',
    MAX_PHOTOS: 'FUNERAL_MAX_PHOTOS',
    MAX_VIDEOS_AND_AUDIO: 'FUNERAL_MAX_VIDEOS_AND_AUDIO',
    AUDIO_COUNTS_IN_LIMIT: 'FUNERAL_AUDIO_COUNTS_IN_LIMIT'
};

// Triggered E-mail IDs (Developer Tools > Triggered Emails). Empty = that e-mail is skipped.
export const F_EMAILS = {
    WELCOME: 'FUNERAL_EMAIL_WELCOME',
    ORDER_RECEIVED: 'FUNERAL_EMAIL_ORDER_RECEIVED',
    PROOF_READY: 'FUNERAL_EMAIL_PROOF_READY',
    CHANGES_RECEIVED: 'FUNERAL_EMAIL_CHANGES_RECEIVED',
    APPROVED: 'FUNERAL_EMAIL_APPROVED',
    DISPATCHED: 'FUNERAL_EMAIL_DISPATCHED',
    TEAM_NEW_ORDER: 'FUNERAL_EMAIL_TEAM_NEW_ORDER',
    TEAM_CHANGES: 'FUNERAL_EMAIL_TEAM_CHANGES',
    TEAM_APPROVED: 'FUNERAL_EMAIL_TEAM_APPROVED',
    TEAM_CONTENT_ADDED: 'FUNERAL_EMAIL_TEAM_CONTENT_ADDED',
    ORDER_UNLOCKED: 'FUNERAL_EMAIL_ORDER_UNLOCKED'
};

export const F_SETTING_DEFAULTS = {
    FUNERAL_TEAM_EMAIL: 'support@heyday-journal.com',
    FUNERAL_PORTAL_URL: 'https://www.heyday-journal.com/funeral-portal',
    FUNERAL_SIGNUP_TERMS_URL: 'https://www.heyday-journal.com/terms-and-conditions',
    FUNERAL_ORDER_TERMS_URL: 'https://www.heyday-journal.com/terms-and-conditions',
    FUNERAL_SUPPORT_EMAIL: 'support@heyday-journal.com',
    NEXT_FUNERAL_ORDER_NUMBER: '1001',
    NEXT_FUNERAL_HOME_NUMBER: '101',
    FUNERAL_MAX_PHOTOS: '240',
    FUNERAL_MAX_VIDEOS_AND_AUDIO: '20',
    FUNERAL_AUDIO_COUNTS_IN_LIMIT: 'yes',
    FUNERAL_EMAIL_WELCOME: '',
    FUNERAL_EMAIL_ORDER_RECEIVED: '',
    FUNERAL_EMAIL_PROOF_READY: '',
    FUNERAL_EMAIL_CHANGES_RECEIVED: '',
    FUNERAL_EMAIL_APPROVED: '',
    FUNERAL_EMAIL_DISPATCHED: '',
    FUNERAL_EMAIL_TEAM_NEW_ORDER: '',
    FUNERAL_EMAIL_TEAM_CHANGES: '',
    FUNERAL_EMAIL_TEAM_APPROVED: '',
    FUNERAL_EMAIL_TEAM_CONTENT_ADDED: '',
    FUNERAL_EMAIL_ORDER_UNLOCKED: ''
};

// CMS collections created by the setup button. All admin-only: the portal reads and writes them
// through the backend. "title" is each collection's main field (shown in reference dropdowns).
// Fields marked "(auto)" are filled in by the code.
const T = (key, displayName) => ({ key, displayName, type: 'TEXT' });
const N = (key, displayName) => ({ key, displayName, type: 'NUMBER' });
const B = (key, displayName) => ({ key, displayName, type: 'BOOLEAN' });
const D = (key, displayName) => ({ key, displayName, type: 'DATETIME' });
const A = (key, displayName) => ({ key, displayName, type: 'ARRAY_STRING' });
const R = (key, displayName, to) => ({ key, displayName, type: 'REFERENCE', typeMetadata: { reference: { referencedCollectionId: to } } });

export const SCHEMAS = [
    { id: F_COLLECTIONS.STAGES, name: 'Funeral Stages', fields: [T('title', 'Stage'), N('position', 'Position')] },
    { id: F_COLLECTIONS.HOMES, name: 'Funeral Homes', fields: [
        T('title', 'Funeral home name'), T('address', 'Registered address'), T('contactEmail', 'Contact e-mail'), B('active', 'Active'),
        T('code', 'Code (auto)')
    ] },
    { id: F_COLLECTIONS.BRANCHES, name: 'Funeral Branches', fields: [
        T('title', 'Branch name'), R('home', 'Funeral home', F_COLLECTIONS.HOMES), T('address', 'Address')
    ] },
    { id: F_COLLECTIONS.STAFF, name: 'Funeral Staff', fields: [
        T('title', 'Name'), T('email', 'Login e-mail'), R('home', 'Funeral home', F_COLLECTIONS.HOMES),
        R('branch', 'Branch (optional)', F_COLLECTIONS.BRANCHES), B('active', 'Active'),
        D('termsAcceptedDate', 'Sign-up terms accepted (auto)'), T('termsLink', 'Sign-up terms link seen (auto)'),
        T('memberId', 'Wix member ID (auto)'), D('welcomeSentDate', 'Welcome e-mail sent (auto)')
    ] },
    { id: F_COLLECTIONS.ORDERS, name: 'Funeral Orders', fields: [
        T('title', 'Order (auto)'), R('stage', 'Stage', F_COLLECTIONS.STAGES), T('personName', 'Person in the book'),
        R('home', 'Funeral home', F_COLLECTIONS.HOMES), R('branch', 'Branch', F_COLLECTIONS.BRANCHES),
        R('staff', 'Staff member', F_COLLECTIONS.STAFF), T('bookSize', 'Book size (A5 / A4)'), N('copies', 'Number of copies'),
        T('deliveryAddress', 'Delivery address'),
        T('dropboxFolder', 'Dropbox folder'), T('contentSummary', 'Content'), T('coverPhoto', 'Cover photo'),
        T('coverWording', 'Cover wording'), T('font', 'Font'), T('comments', 'Comments'),
        D('submittedDate', 'Submitted'), T('orderNumber', 'Order number (auto)'),
        R('submittedBy', 'Submitted by (auto)', F_COLLECTIONS.STAFF), D('termsAcceptedDate', 'Order terms accepted (auto)'),
        T('termsLink', 'Order terms link seen (auto)'), B('usesRegisteredAddress', 'Registered address (auto)'),
        T('coverFileId', 'Cover file ID (auto)'), T('dropboxPath', 'Dropbox path (auto)'),
        T('confirmedStage', 'Last checked stage (auto)'), A('reachedStages', 'Stages reached (auto)'),
        T('stageLog', 'Stage history (auto)'), A('emailsSent', 'E-mails sent (auto)'),
        B('unlocked', 'Unlocked (funeral home can add content)'), D('unlockedDate', 'Unlocked since (auto)'),
        T('largeFileLinks', 'Large file links (auto)'), T('trackingNumber', 'Tracking number'), T('trackingLink', 'Tracking link')
    ] },
    { id: F_COLLECTIONS.FILES, name: 'Funeral Files', fields: [
        T('title', 'File name'), R('order', 'Order', F_COLLECTIONS.ORDERS), T('kind', 'Type'), T('note', 'Note'),
        T('dropboxPath', 'Dropbox path'), N('sizeBytes', 'Size (bytes)'), N('durationSec', 'Length (seconds)'),
        T('state', 'Upload state'), T('originalName', 'Original name'), T('thumb', 'Thumbnail (auto)')
    ] },
    { id: F_COLLECTIONS.STORIES, name: 'Funeral Stories', fields: [
        T('title', 'Title'), R('order', 'Order', F_COLLECTIONS.ORDERS), T('text', 'Story'), T('dropboxPath', 'Dropbox path')
    ] },
    { id: F_COLLECTIONS.PROOFS, name: 'Funeral Proofs', fields: [
        R('order', 'Order', F_COLLECTIONS.ORDERS), { key: 'pdf', displayName: 'PDF proof', type: 'DOCUMENT' },
        T('title', 'Proof (auto)'), N('version', 'Version (auto)'), D('uploadedDate', 'Sent to funeral home (auto)'),
        T('status', 'Status (auto)'), B('processed', 'Processed (auto)'), T('dropboxPath', 'Dropbox copy (auto)')
    ] },
    { id: F_COLLECTIONS.FEEDBACK, name: 'Funeral Feedback', fields: [
        T('title', 'Feedback'), R('order', 'Order', F_COLLECTIONS.ORDERS), R('proof', 'Proof', F_COLLECTIONS.PROOFS),
        N('version', 'Version'), R('staff', 'Staff member', F_COLLECTIONS.STAFF), T('action', 'Action'),
        T('notes', 'Change notes'), D('date', 'Date')
    ] },
    { id: F_COLLECTIONS.LINKS, name: 'Funeral Links', fields: [
        T('title', 'Link'), R('order', 'Order', F_COLLECTIONS.ORDERS), T('note', 'Note'), T('addedBy', 'Added by (auto)')
    ] }
];
