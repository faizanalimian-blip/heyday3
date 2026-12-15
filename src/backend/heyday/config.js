// Heyday Members Portal – shared configuration.
// Limits agreed with Heyday (Oct 2026). Change them here if the brief changes.

export const LIMITS = {
    MIN_PHOTOS: 32,                 // "Create My Book" unlocks at 32 photos (printer minimum: 32 pages)
    MAX_PHOTOS: 300,                // photo uploads lock at 300 per child
    MAX_RECORDINGS: 52,             // videos + voice notes per child
    MAX_RECORDING_SECONDS_TOTAL: 52 * 90, // 52 recordings x 90 sec = 78 min per child
    MAX_RECORDING_SECONDS_EACH: 90,
    MAX_FILE_BYTES: 150 * 1024 * 1024, // Dropbox temporary upload links accept up to 150 MB
    PENDING_UPLOAD_MINUTES: 120,    // reserved-but-unfinished uploads stop counting after this
    UPLOAD_BATCH: 10,               // files prepared per server call (keeps each call well under Wix's ~14 s limit)
    UPLOAD_CONCURRENCY: 5           // Dropbox links fetched in parallel within a batch
};

export const COLLECTIONS = {
    FAMILIES: 'HeydayFamilies',
    CHILDREN: 'HeydayChildren',
    MEMORIES: 'HeydayMemories',
    FILES: 'HeydayFiles',
    PROMPTS: 'HeydayPrompts',
    BOOK_REQUESTS: 'HeydayBookRequests',
    COPY_ORDERS: 'HeydayCopyOrders',
    SETTINGS: 'HeydaySettings'
};

export const CHILD_STATUS = {
    COLLECTING: 'Collecting',
    REQUESTED: 'Book requested',
    IN_PRODUCTION: 'In production',
    COMPLETED: 'Completed'
};

export const FILE_STATE = {
    PENDING: 'pending',
    SAVED: 'saved',
    DELETED: 'deleted',
    FAILED: 'failed'
};

// Keys read from the HeydaySettings collection (key / value rows).
export const SETTING_KEYS = {
    WEEK1_START: 'WEEK1_START',                       // e.g. 2026-12-07 (a Monday)
    TEAM_EMAIL: 'TEAM_EMAIL',                         // where book requests are e-mailed (several allowed, comma separated)
    PORTAL_URL: 'PORTAL_URL',                         // e.g. https://www.heyday-journal.com/my-garden
    BOOK_PRODUCT_URL: 'BOOK_PRODUCT_URL',             // product page where Package B families pay the rest of the book
    PACKAGE_A_URL: 'PACKAGE_A_URL',                   // product page for Package A (to add another child)
    PACKAGE_B_URL: 'PACKAGE_B_URL',                   // product page for Package B (to add another child)
    PACKAGE_A_PRODUCT_ID: 'PACKAGE_A_PRODUCT_ID',
    PACKAGE_B_PRODUCT_ID: 'PACKAGE_B_PRODUCT_ID',
    BOOK_PRODUCT_ID: 'BOOK_PRODUCT_ID',
    EMAIL_ID_BOOK_REQUEST: 'EMAIL_ID_BOOK_REQUEST',   // Triggered Email ID (team notification)
    EMAIL_ID_WEEKLY_PROMPT: 'EMAIL_ID_WEEKLY_PROMPT', // Triggered Email ID (weekly reminder to members)
    DROPBOX_APP_FOLDER: 'DROPBOX_APP_FOLDER',         // the Dropbox app's name, e.g. "Heyday Members Portal"
    COPY_FULL_PRICE: 'COPY_FULL_PRICE',               // price of one book copy (85, the book price)
    COPY_DISCOUNT_PERCENT: 'COPY_DISCOUNT_PERCENT',   // % off all copies when 2 or more are ordered at once (30)
    COPY_MAX: 'COPY_MAX',                             // most extra copies in one order (10)
    NEXT_FAMILY_NUMBER: 'NEXT_FAMILY_NUMBER',
    NEXT_CHILD_NUMBER: 'NEXT_CHILD_NUMBER'
};

// Extra copies of a child's book (used when the matching setting is empty).
export const COPY_DEFAULTS = { FULL_PRICE: 85, DISCOUNT_PERCENT: 30, MAX: 10 };

// Wix Stores app ID (catalog of the Heyday Book product).
export const STORES_APP_ID = '215238eb-22a5-4c36-9e7b-e7c08025e04e';

// Names used in the Wix Secrets Manager.
export const SECRET_NAMES = {
    DROPBOX_APP_KEY: 'DROPBOX_APP_KEY',
    DROPBOX_APP_SECRET: 'DROPBOX_APP_SECRET',
    DROPBOX_REFRESH_TOKEN: 'DROPBOX_REFRESH_TOKEN'
};
