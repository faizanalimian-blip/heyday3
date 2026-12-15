// Heyday Admin: team-only page (connect Dropbox, check settings, add packages or books by hand).
// Same as the Heyday Setup page; either page can be removed later, both work on their own.
import { initPortal } from 'public/heyday/portal-controller';

// The portal draws its own header and footer, so hide the site's ones on this page.
// (Section IDs can differ per page; if they don't exist here, nothing breaks.)
function hideSiteChrome() {
    ['#section20', '#section2'].forEach(id => {
        try { $w(id).collapse(); } catch (e) { console.warn('[Heyday] could not hide', id, e && e.message); }
    });
}

$w.onReady(() => {
    hideSiteChrome();
    initPortal($w('#heydayAdmin'), { admin: true });
});
