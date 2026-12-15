// My Garden: members portal. The custom element (#heydayPortal) talks to the backend through portal-controller.
import { initPortal } from 'public/heyday/portal-controller';

// The portal draws its own header and footer, so hide the site's ones on this page.
function hideSiteChrome() {
    ['#section20', '#section2'].forEach(id => {
        try { $w(id).collapse(); } catch (e) { console.warn('[Heyday] could not hide', id, e && e.message); }
    });
}

$w.onReady(() => {
    hideSiteChrome();
    initPortal($w('#heydayPortal'));
});
