// Funeral Portal: funeral home staff portal. The custom element (#funeralPortal) draws the whole page.
// Separate from the kids' portal (My Garden).
import { HEYDAY_BUILD } from 'public/heyday/build';

// The portal draws its own header and footer, so hide the site's ones on this page.
function hideSiteChrome() {
    ['#section20', '#section2'].forEach(id => {
        try { $w(id).collapse(); } catch (e) { console.warn('[Funeral] could not hide', id, e && e.message); }
    });
}

$w.onReady(() => {
    console.log('[Funeral] frontend build', HEYDAY_BUILD);
    hideSiteChrome();
    try { $w('#funeralPortal'); } catch (e) { console.warn('[Funeral] custom element #funeralPortal not found on the page'); }
});
