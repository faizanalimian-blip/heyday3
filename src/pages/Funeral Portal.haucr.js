// Funeral Portal: funeral home staff portal. The custom element (#funeralPortal) draws the whole page
// and talks to the backend through public/funeral/funeral-controller. Separate from My Garden.
import { initFuneralPortal } from 'public/funeral/funeral-controller';

// The portal draws its own header, so hide the site's header and footer on this page.
function hideSiteChrome() {
    ['#section20', '#section2'].forEach(id => {
        try { $w(id).collapse(); } catch (e) { console.warn('[Funeral] could not hide', id, e && e.message); }
    });
}

$w.onReady(() => {
    hideSiteChrome();
    initFuneralPortal($w('#funeralPortal'));
});
