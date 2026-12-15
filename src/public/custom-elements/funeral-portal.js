/* Heyday Funeral Home Portal – <funeral-portal> custom element.
 *
 * Add it in Wix Studio with: Add > Embed Code > Custom Element > Source: Velo file >
 * public/custom-elements/funeral-portal.js, tag name: funeral-portal, element ID: funeralPortal.
 * Separate from the kids' portal (<heyday-portal>); nothing here is shared with it.
 *
 * STARTER FILE: shows a loading screen only. The portal itself is built next.
 */
(function () {
    if (customElements.get('funeral-portal')) return;

    class FuneralPortal extends HTMLElement {
        connectedCallback() {
            if (this.shadowRoot) return;
            const root = this.attachShadow({ mode: 'open' });
            root.innerHTML =
                '<style>' +
                ':host{display:block;width:100%;min-height:100vh;background:#f6f5f0;font-family:system-ui,sans-serif;color:#2c2c2c}' +
                '.wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px}' +
                '.logo{font-family:Georgia,serif;font-size:40px}' +
                '.sub{font-size:13px;letter-spacing:.2em;text-transform:uppercase;color:#535d45}' +
                '</style>' +
                '<div class="wrap"><div class="logo">heyday</div><div class="sub">Funeral home portal · coming soon</div></div>';
        }
    }

    customElements.define('funeral-portal', FuneralPortal);
})();
