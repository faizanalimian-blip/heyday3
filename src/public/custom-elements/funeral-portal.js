/* Heyday Funeral Home Portal – <funeral-portal> custom element.
 *
 * Add it in Wix Studio with: Add > Embed Code > Custom Element > Source: Velo file >
 * public/custom-elements/funeral-portal.js, tag name: funeral-portal, element ID: funeralPortal.
 * The page code (public/funeral/funeral-controller.js) connects it to the backend:
 *   - the element fires "rpc" events  { id, method, args }
 *   - the page answers through the "rpc-result" attribute  { id, reply }
 *   - the page sets "session" to "member" or "visitor", and "open-order" from ?order=<id>.
 * Uploads go straight from the browser to Dropbox using one-time links from the backend.
 * Separate from the kids' portal (<heyday-portal>); nothing here is shared with it.
 */
(function () {
    if (customElements.get('funeral-portal')) return;

    const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap';
    const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const UPLOAD_PARALLEL = 3;
    const UPLOAD_TRIES = 3;
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const KINDS = [
        { k: 'photo', label: 'Photos', icon: '📷', accept: 'image/*,.heic,.heif,.HEIC,.HEIF', hint: 'JPG, PNG or iPhone photos' },
        { k: 'video', label: 'Videos', icon: '🎬', accept: 'video/*', hint: 'Up to 150 MB each' },
        { k: 'audio', label: 'Voice recordings & audio', icon: '🎙️', accept: 'audio/*,.m4a,.mp3,.wav,.aac', hint: 'Speeches, songs, voice messages' },
        { k: 'story', label: 'Stories', icon: '📝', hint: 'Life story, memories, eulogy' },
        { k: 'artefact', label: 'Artefacts & memorabilia', icon: '🗝️', accept: 'image/*,application/pdf,.pdf,.heic,.heif', hint: 'Scans or photos of keepsakes' }
    ];
    const STAGE_CLASS = {
        'draft': 'st-draft', 'submitted': 'st-sub', 'content-received': 'st-sub', 'in-production': 'st-prod',
        'ready-for-review': 'st-review', 'changes-requested': 'st-changes', 'final-approval': 'st-appr', 'completed': 'st-done'
    };
    const NOTE_HINT = 'Optional note, e.g. John, the deceased\'s son, giving his speech';

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDate = d => { if (!d) return '–'; const x = new Date(d); return isNaN(x) ? '–' : x.getDate() + ' ' + MONTHS[x.getMonth()] + ' ' + x.getFullYear(); };
    const fmtTime = d => { if (!d) return ''; const x = new Date(d); if (isNaN(x)) return ''; const h = x.getHours(), m = ('0' + x.getMinutes()).slice(-2); return fmtDate(x) + ', ' + ((h % 12) || 12) + ':' + m + (h < 12 ? ' am' : ' pm'); };
    const initials = s => String(s || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const mb = b => (b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
    const mins = s => { s = Math.round(s || 0); return s ? Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2) : ''; };
    const pill = (key, title) => '<span class="pill ' + (STAGE_CLASS[key] || '') + '">' + esc(title) + '</span>';

    function mediaDuration(file, kind) {
        return new Promise(resolve => {
            const el = document.createElement(kind === 'video' ? 'video' : 'audio');
            const url = URL.createObjectURL(file);
            let done = false;
            const finish = v => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(v); };
            el.preload = 'metadata';
            el.muted = true;
            el.onloadedmetadata = () => finish(Number.isFinite(el.duration) ? el.duration : null);
            el.onerror = () => finish(null);
            setTimeout(() => finish(null), 8000);
            el.src = url;
        });
    }
    function drawThumb(source, w, h) {
        const scale = Math.min(1, 240 / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.7);
    }
    function photoThumb(file) {
        return new Promise(resolve => {
            if (!/^image\//.test(file.type || '') || /heic|heif/i.test(file.type + file.name)) return resolve('');
            const img = new Image();
            const url = URL.createObjectURL(file);
            let done = false;
            const finish = v => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(v); };
            img.onload = () => { let out = ''; try { out = drawThumb(img, img.naturalWidth, img.naturalHeight); } catch (e) { out = ''; } finish(out); };
            img.onerror = () => finish('');
            setTimeout(() => finish(''), 6000);
            img.src = url;
        });
    }
    function videoThumb(file) {
        return new Promise(resolve => {
            const v = document.createElement('video');
            const url = URL.createObjectURL(file);
            let done = false;
            const finish = val => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(val); };
            v.muted = true; v.playsInline = true; v.preload = 'auto';
            v.onloadeddata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); } catch (e) { finish(''); } };
            v.onseeked = () => { try { finish(drawThumb(v, v.videoWidth, v.videoHeight)); } catch (e) { finish(''); } };
            v.onerror = () => finish('');
            setTimeout(() => finish(''), 8000);
            v.src = url;
        });
    }
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const found = document.querySelector('script[data-src="' + src + '"]');
            if (found && found.dataset.loaded) return resolve();
            const s = found || document.createElement('script');
            s.addEventListener('load', () => { s.dataset.loaded = '1'; resolve(); });
            s.addEventListener('error', () => reject(new Error('Could not load ' + src)));
            if (!found) { s.src = src; s.dataset.src = src; document.head.appendChild(s); }
        });
    }

    const CSS = `
:host{display:block;width:100%;min-height:100vh;--bg:#f6f5f0;--side:#f9f8f4;--card:#fffefa;--btn:#535d45;--btn2:#424a37;--active:#eaece1;--green:#edf0e5;--head:#2c2c2c;--ink:#3a3a36;--muted:#7c796f;--line:#e5e2d7;--warm:#f7f1e3;--warmline:#ecdfc2;--warn:#9a6a12;--warnsoft:#fbf2dd;--danger:#a83a32;--dangersoft:#f8e6e3;--info:#3d5e7a;--infosoft:#e7eef4;--shadow:0 1px 2px rgba(44,44,44,.04),0 6px 20px rgba(44,44,44,.05)}
*{box-sizing:border-box}
.root{font-family:"DM Sans",system-ui,sans-serif;background:var(--bg);color:var(--ink);font-size:14.5px;line-height:1.5;min-height:100vh;-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:"Cormorant Garamond",Georgia,serif;color:var(--head);font-weight:600;margin:0;line-height:1.15}
button{font-family:inherit;cursor:pointer}
input,select,textarea{font-family:inherit;font-size:15px;color:var(--ink)}
a{color:var(--btn)}
[hidden]{display:none!important}
.app{display:grid;grid-template-columns:250px minmax(0,1fr);min-height:100vh}
.side{background:var(--side);border-right:1px solid var(--line);padding:24px 16px;display:flex;flex-direction:column;gap:16px;position:sticky;top:0;height:100vh}
.logo{font-family:"Cormorant Garamond",serif;font-size:40px;font-weight:600;color:var(--head);line-height:1}
.logo small{display:block;font-family:"DM Sans";font-size:10px;letter-spacing:.3em;text-transform:uppercase;color:var(--btn);margin-top:6px}
.home{display:flex;gap:10px;align-items:center;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:12px 0}
.home .ini{width:36px;height:36px;border-radius:8px;background:var(--active);display:grid;place-items:center;font-family:"Cormorant Garamond";font-size:20px;font-weight:700;flex:0 0 36px}
.home b{display:block;font-size:13px;color:var(--head)}
.home span{font-size:11.5px;color:var(--muted)}
.nav{display:flex;flex-direction:column;gap:4px}
.nav button,.nav a{display:flex;gap:10px;align-items:center;border:0;background:transparent;text-align:left;padding:10px 12px;border-radius:10px;font-size:14px;color:var(--ink);text-decoration:none}
.nav button:hover,.nav a:hover{background:#f0efe8}
.nav .on{background:var(--active);font-weight:600;color:var(--head)}
.me{margin-top:auto;border-top:1px solid var(--line);padding-top:12px;display:flex;align-items:center;gap:10px;font-size:13px}
.me b{display:block;color:var(--head)}
.me span{font-size:11.5px;color:var(--muted)}
.av{width:34px;height:34px;border-radius:50%;background:var(--active);display:grid;place-items:center;font-size:12px;font-weight:700;color:var(--btn);flex:0 0 34px}
.main{padding:30px 36px 90px;max-width:1140px;width:100%}
.crumb{font-size:13px;color:var(--muted);margin-bottom:16px}
.eyebrow{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--muted);font-weight:600}
.title{font-size:44px;margin:4px 0}
.sub{color:var(--muted);margin:0 0 20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;box-shadow:var(--shadow);margin-bottom:18px}
.card h2{font-size:27px;margin-bottom:12px}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:18px;align-items:start}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.between{justify-content:space-between}
.btn{border:0;background:var(--btn);color:#fff;border-radius:10px;padding:11px 18px;font-weight:600;font-size:14px;display:inline-flex;gap:8px;align-items:center;justify-content:center}
.btn:hover{background:var(--btn2)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn.ghost{background:transparent;color:var(--btn);border:1px solid #cfd3c2}
.btn.ghost:hover{background:var(--green)}
.btn.sm{padding:7px 12px;font-size:13px;border-radius:8px}
.btn.danger{background:var(--danger)}
.link{border:0;background:none;color:var(--btn);font-weight:600;padding:0;text-decoration:underline;font-size:inherit}
.link.red{color:var(--danger)}
.tbl{width:100%;border-collapse:collapse;font-size:13.5px}
.tbl th{text-align:left;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:600;padding:10px 12px;border-bottom:1px solid var(--line)}
.tbl td{padding:13px 12px;border-bottom:1px solid var(--line);vertical-align:middle}
.tbl tr.click{cursor:pointer}
.tbl tr.click:hover td{background:#faf9f4}
.mono{font-family:ui-monospace,Consolas,monospace;font-size:12.5px}
.pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.st-draft{background:#f0efe8;color:#77746a}.st-sub{background:var(--infosoft);color:var(--info)}.st-prod{background:var(--green);color:var(--btn)}
.st-review{background:var(--warnsoft);color:var(--warn)}.st-changes{background:var(--dangersoft);color:var(--danger)}.st-appr{background:#e2ecd9;color:#3f6b2e}.st-done{background:#2f3329;color:#ecebe3}
.filter{display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap}
.filter select{border:1px solid var(--line);background:#fff;border-radius:999px;padding:7px 12px;font-size:13px}
.field{display:flex;flex-direction:column;gap:6px;margin-bottom:16px}
.field label,.lbl{font-size:13px;font-weight:600;color:var(--head)}
.field .hint{font-size:12px;color:var(--muted)}
.field input,.field select,.field textarea{border:1px solid var(--line);background:#fff;border-radius:10px;padding:11px 12px;width:100%}
.field textarea{resize:vertical}
.radio{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:10px;padding:11px 12px;margin-bottom:8px;background:#fff;cursor:pointer}
.radio.on{border-color:var(--btn);background:var(--green)}
.radio input{accent-color:var(--btn);margin-top:3px}
.check{display:flex;gap:10px;align-items:flex-start;background:var(--green);border-radius:10px;padding:13px 14px;cursor:pointer}
.check input{margin-top:3px;accent-color:var(--btn);width:17px;height:17px;flex:0 0 17px}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:6px 0 22px;padding:0;list-style:none}
.steps li{display:flex;gap:8px;align-items:center;padding:10px;border-radius:10px;font-size:13px;font-weight:600;color:var(--muted);border:1px solid transparent}
.steps .n{flex:0 0 26px;height:26px;border-radius:50%;display:grid;place-items:center;background:var(--active);font-size:12px}
.steps li.done{color:var(--btn);cursor:pointer}.steps li.done .n{background:var(--btn);color:#fff}
.steps li.cur{background:var(--card);border-color:var(--line);color:var(--head);box-shadow:var(--shadow)}.steps li.cur .n{background:#c9a75c;color:#fff}
.trk{display:flex;align-items:flex-start;margin:12px 0 6px;overflow-x:auto;padding-bottom:4px}
.trk .s{flex:1;min-width:86px;text-align:center;position:relative;font-size:11.5px;color:var(--muted)}
.trk .s::before{content:"";position:absolute;top:15px;left:-50%;right:50%;height:1px;background:var(--line)}
.trk .s:first-child::before{display:none}
.trk .s.done::before,.trk .s.cur::before{background:#b9c2a5}
.trk .dot{position:relative;z-index:1;width:30px;height:30px;border-radius:50%;margin:0 auto 6px;display:grid;place-items:center;background:var(--card);border:1px solid var(--line);font-size:12px}
.trk .s.done .dot{background:var(--green);border-color:#c7cfb3;color:var(--btn)}
.trk .s.cur .dot{background:var(--btn);border-color:var(--btn);color:#fff;box-shadow:0 0 0 5px var(--active)}
.trk .s.cur{color:var(--head);font-weight:600}
.counts{display:grid;grid-template-columns:repeat(5,1fr);background:var(--green);border-radius:12px;padding:14px;gap:6px;margin:14px 0}
.counts div{text-align:center;font-size:12px;color:var(--muted)}
.counts b{display:block;font-family:"Cormorant Garamond";font-size:28px;color:var(--head);line-height:1}
.sect{border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px;background:var(--side)}
.sect-h{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.sect-h h3{font-size:21px}
.sect-h .hint{font-size:12px;color:var(--muted)}
.files{display:grid;gap:10px;margin-top:12px}
.file{display:grid;grid-template-columns:58px minmax(0,1fr);gap:12px;align-items:start;border:1px solid var(--line);border-radius:12px;padding:10px;background:#fff}
.th{width:58px;height:58px;border-radius:8px;display:grid;place-items:center;font-size:24px;background:var(--active) center/cover no-repeat;overflow:hidden;color:var(--btn);font-size:11px;font-weight:700}
.th.big{font-size:24px}
.fname{font-size:13px;font-weight:600;color:var(--head);word-break:break-all}
.fmeta{font-size:11.5px;color:var(--muted)}
.note{margin-top:6px;background:var(--warm);border:1px solid var(--warmline);border-radius:8px;padding:6px 9px;font-size:12.5px;white-space:pre-wrap}
.note b{color:var(--warn);font-weight:600}
.note.empty{background:transparent;border-style:dashed;color:var(--muted)}
.notein{width:100%;margin-top:6px;border:1px solid var(--warmline);background:var(--warm);border-radius:8px;padding:8px 9px;font-size:13px;font-family:inherit}
.bar{height:5px;background:var(--active);border-radius:3px;overflow:hidden;margin-top:6px}
.bar i{display:block;height:100%;background:var(--btn);width:0;transition:width .2s}
.err{background:var(--dangersoft);color:var(--danger);border-radius:8px;padding:9px 11px;font-size:13px;margin-top:10px}
.err:empty{display:none}
.ok{background:var(--green);color:var(--btn);border-radius:10px;padding:12px 14px;font-size:13.5px}
.info{background:var(--infosoft);color:var(--info);border-radius:10px;padding:11px 13px;font-size:13px;margin-bottom:14px}
.covers{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px}
.cover{border:2px solid transparent;border-radius:10px;padding:0;background:#fff;overflow:hidden;text-align:left}
.cover.on{border-color:var(--btn);box-shadow:0 0 0 3px var(--active)}
.cover .ph{height:84px;background:var(--active) center/cover no-repeat;display:grid;place-items:center;font-size:11px;color:var(--btn);font-weight:700}
.cover small{display:block;font-size:10.5px;padding:4px 6px;color:var(--muted);word-break:break-all}
.proofcta{display:flex;gap:14px;align-items:center;justify-content:space-between;background:var(--warm);border:1px solid var(--warmline);border-radius:12px;padding:18px;flex-wrap:wrap}
.proofcta h3{font-size:27px}
.dl{margin:0}
.dl dt{font-size:12px;color:var(--muted);margin-top:12px}
.dl dt:first-child{margin-top:0}
.dl dd{margin:2px 0 0;color:var(--head);white-space:pre-wrap}
.hist{list-style:none;margin:0;padding:0}
.hist li{border-left:2px solid var(--line);padding:0 0 14px 14px;position:relative;font-size:13px}
.hist li::before{content:"";position:absolute;left:-6px;top:4px;width:10px;height:10px;border-radius:50%;background:#c7cfb3}
.hist li small{color:var(--muted);display:block}
.quote{background:var(--side);border-radius:8px;padding:8px 10px;margin-top:4px;white-space:pre-wrap}
.center{min-height:100vh;display:grid;place-items:center;padding:20px}
.center .card{max-width:540px;width:100%}
.spin{width:28px;height:28px;border-radius:50%;border:3px solid var(--active);border-top-color:var(--btn);animation:spin 1s linear infinite;margin:0 auto 12px}
@keyframes spin{to{transform:rotate(360deg)}}
.layer{position:fixed;inset:0;background:rgba(30,32,26,.55);z-index:50;display:grid;place-items:center;padding:12px}
.modal{background:var(--card);border-radius:16px;max-width:470px;width:100%;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.25)}
.modal h2{font-size:28px;margin-bottom:6px}
.viewer{background:var(--card);border-radius:16px;width:min(1000px,100%);height:min(94vh,960px);display:flex;flex-direction:column;overflow:hidden}
.vhead{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.vhead h3{font-size:22px;margin-right:auto}
.vbody{flex:1;overflow:auto;background:#e9e7df;padding:16px;text-align:center}
.vbody canvas{display:block;margin:0 auto 14px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.12);max-width:none}
.vbody .pn{font-size:11.5px;color:var(--muted);margin:-8px 0 14px}
.vfoot{padding:12px 16px;border-top:1px solid var(--line)}
.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%) translateY(20px);background:#2f3329;color:#ecebe3;border-radius:10px;padding:10px 16px;font-size:13.5px;opacity:0;pointer-events:none;transition:.25s;z-index:60;max-width:92vw}
.toast.show{opacity:1;transform:translateX(-50%)}
.empty{padding:26px;text-align:center;color:var(--muted)}
@media (max-width:900px){
 .app{grid-template-columns:1fr}
 .side{position:static;height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;padding:12px 14px;gap:10px;border-right:0;border-bottom:1px solid var(--line)}
 .logo{font-size:30px}.logo small{display:none}
 .home{border:0;padding:0}
 .nav{flex-direction:row;width:100%;overflow-x:auto;order:5}
 .nav button,.nav a{white-space:nowrap;padding:8px 10px;font-size:13px}
 .me{margin:0 0 0 auto;border:0;padding:0}.me .who{display:none}
 .main{padding:18px 14px 90px}
 .title{font-size:34px}
 .grid2{grid-template-columns:1fr}
 .steps li .t{display:none}
 .counts{grid-template-columns:repeat(3,1fr)}
 .tbl thead{display:none}
 .tbl tr{display:block;border:1px solid var(--line);border-radius:12px;margin-bottom:10px;background:#fff}
 .tbl td{display:flex;justify-content:space-between;gap:10px;border:0;padding:6px 12px}
 .tbl td::before{content:attr(data-l);font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
 .viewer{height:100vh;border-radius:0}
 .layer{padding:0}
}`;

    class FuneralPortal extends HTMLElement {
        static get observedAttributes() { return ['session', 'rpc-result', 'open-order']; }

        constructor() {
            super();
            this.root = this.attachShadow({ mode: 'open' });
            this.pending = new Map();
            this.seq = 0;
            this.d = null;          // portal data
            this.view = 'list';     // list | wizard | order
            this.order = null;      // open order (detail)
            this.step = 1;
            this.branch = 'all';
            this.uploads = [];      // files being uploaded in the wizard
            this.noteTimers = {};
            this.viewer = null;
        }

        connectedCallback() {
            if (!document.querySelector('link[data-funeral-fonts]')) {
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = FONT_HREF;
                link.setAttribute('data-funeral-fonts', '');
                document.head.appendChild(link);
            }
            if (this.$app) return;
            this.root.innerHTML = '<style>' + CSS + '</style><div class="root"><div id="app"></div><div id="layer"></div><div class="toast" id="toast" role="status" aria-live="polite"></div></div>';
            this.$app = this.root.getElementById('app');
            this.$layer = this.root.getElementById('layer');
            this.$toast = this.root.getElementById('toast');
            this.root.addEventListener('click', e => this.onClick(e));
            this.root.addEventListener('change', e => this.onChange(e));
            this.root.addEventListener('input', e => this.onInput(e));
            this.root.addEventListener('focusout', e => { const t = e.target; if (t && t.dataset && t.dataset.act === 'note') this.saveNote(t.dataset.f, t.value, true); });
            this.root.addEventListener('keydown', e => { if (e.key === 'Escape' && this.$layer.innerHTML) this.closeLayer(); });
            this.loading('Opening the portal…');
            const s = this.getAttribute('session');
            if (s) this.onSession(s);
        }

        attributeChangedCallback(name, oldValue, value) {
            if (name === 'rpc-result' && value) {
                let msg = null;
                try { msg = JSON.parse(value); } catch (e) { return; }
                const w = msg && this.pending.get(msg.id);
                if (w) { this.pending.delete(msg.id); clearTimeout(w.timer); w.resolve(msg.reply || { ok: false, message: 'No answer from the server.' }); }
            }
            if (name === 'session' && value && this.$app) this.onSession(value);
            if (name === 'open-order' && value) this.openOrderId = value;
        }

        call(method, ...args) {
            return new Promise(resolve => {
                const id = (++this.seq) + '-' + Date.now();
                const timer = setTimeout(() => { this.pending.delete(id); resolve({ ok: false, code: 'TIMEOUT', message: 'This is taking longer than expected. Please check your connection and try again.' }); }, 90000);
                this.pending.set(id, { resolve, timer });
                this.dispatchEvent(new CustomEvent('rpc', { detail: { id, method, args } }));
            });
        }

        toast(text) {
            this.$toast.textContent = text;
            this.$toast.classList.add('show');
            clearTimeout(this.toastTimer);
            this.toastTimer = setTimeout(() => this.$toast.classList.remove('show'), 3500);
        }

        loading(text) {
            this.$app.innerHTML = '<div class="center"><div style="text-align:center;color:var(--muted)"><div class="spin"></div>' + esc(text) + '</div></div>';
        }

        centerCard(html) {
            this.$app.innerHTML = '<div class="center"><div class="card"><div class="logo" style="margin-bottom:16px">heyday<small>Funeral home portal</small></div>' + html + '</div></div>';
        }

        onSession(value) {
            if (value === 'visitor') {
                return this.centerCard('<h2>Please log in</h2><p class="sub">Log in with the e-mail address Heyday set up for you.</p><button class="btn" data-act="login">Log in</button>');
            }
            return this.load();
        }

        async load(keepView) {
            if (!keepView) this.loading('Opening the portal…');
            const r = await this.call('getFuneralPortal');
            if (!r.ok) {
                if (r.code === 'NOT_LOGGED_IN') return this.onSession('visitor');
                return this.centerCard('<h2>Something went wrong</h2><p class="sub">' + esc(r.message) + '</p><button class="btn" data-act="reload">Try again</button>');
            }
            this.d = r.data;
            const d = this.d;
            const support = '<a href="mailto:' + esc(d.supportEmail) + '">' + esc(d.supportEmail) + '</a>';
            if (d.state === 'no-access') {
                return this.centerCard('<h2>No access</h2><p class="sub">This account (' + esc(d.member.email) + ') isn\'t set up for the Heyday funeral home portal. ' +
                    'Please log in with the e-mail Heyday added for you, or contact ' + support + '.</p><button class="btn ghost" data-act="logout">Log out</button>');
            }
            if (d.state === 'verify') {
                return this.centerCard('<h2>Please confirm your e-mail</h2><p class="sub">Before you can use the portal, please confirm your e-mail address (' + esc(d.member.email) + ') using the link or code Wix sent you, then log in again. ' +
                    'Can\'t find it? Contact ' + support + '.</p><div class="row"><button class="btn" data-act="reload">I\'ve confirmed it</button><button class="btn ghost" data-act="logout">Log out</button></div>');
            }
            if (d.state === 'terms') return this.renderTerms();
            if (this.openOrderId) {
                const id = this.openOrderId;
                this.openOrderId = null;
                return this.openOrder(id);
            }
            if (!keepView) this.view = 'list';
            this.render();
        }

        renderTerms() {
            const d = this.d;
            this.centerCard('<h2>Welcome, ' + esc(String(d.me.name).split(' ')[0]) + '</h2><p class="sub">Before you start, please read and accept the Heyday sign-up terms. You only do this once.</p>' +
                '<label class="check"><input type="checkbox" id="su"><span>I have read and accept the ' + (d.signupTermsUrl ? '<a href="' + esc(d.signupTermsUrl) + '" target="_blank" rel="noopener">Heyday sign-up terms</a>' : 'Heyday sign-up terms') + '.</span></label>' +
                '<p class="err" id="suerr"></p><div class="row" style="margin-top:16px"><button class="btn" id="sugo" data-act="acceptTerms" disabled>Continue</button><button class="btn ghost" data-act="logout">Log out</button></div>');
        }

        // ---------- shell ----------

        render() {
            const d = this.d;
            let page = '';
            if (this.view === 'wizard') page = this.wizardHtml();
            else if (this.view === 'order') page = this.orderHtml();
            else page = this.listHtml();
            const myBranch = d.branches.find(b => b.id === d.me.branchId);
            this.$app.innerHTML = '<div class="app"><aside class="side">' +
                '<div class="logo">heyday<small>Funeral home portal</small></div>' +
                '<div class="home"><div class="ini">' + esc((d.home.name || 'H')[0]) + '</div><div><b>' + esc(d.home.name) + '</b><span>' + (d.branches.length ? d.branches.length + ' branches' : 'Funeral home') + '</span></div></div>' +
                '<nav class="nav">' +
                '<button class="' + (this.view !== 'wizard' ? 'on' : '') + '" data-act="list">📋 Book Orders</button>' +
                '<button class="' + (this.view === 'wizard' && !this.order ? 'on' : '') + '" data-act="new">＋ Create New Order</button>' +
                '<a href="mailto:' + esc(d.supportEmail) + '">？ Support</a></nav>' +
                '<div class="me"><div class="av">' + esc(initials(d.me.name)) + '</div><div class="who"><b>' + esc(d.me.name) + '</b><span>' + esc(myBranch ? myBranch.name : d.home.name) + '</span></div>' +
                '<button class="link" data-act="logout" style="margin-left:auto">Log out</button></div>' +
                '</aside><main class="main">' + page + '</main></div>';
            this.afterRender();
        }

        afterRender() {
            if (this.view === 'wizard' && this.step === 2) this.renderUploads();
        }

        // ---------- orders list ----------

        listHtml() {
            const d = this.d;
            const hasBranches = d.branches.length > 0;
            let list = d.orders.slice();
            if (hasBranches && this.branch !== 'all') list = list.filter(o => o.branchId === this.branch);
            const rows = list.map(o => '<tr class="click" data-act="open" data-o="' + esc(o.id) + '">' +
                '<td data-l="Name"><b style="color:var(--head)">' + esc(o.personName || '(no name yet)') + '</b></td>' +
                '<td data-l="Order" class="mono">' + esc(o.number) + '</td>' +
                (hasBranches ? '<td data-l="Branch">' + esc(o.branchName || '–') + '</td>' : '') +
                '<td data-l="Created by">' + esc(o.staffName || '–') + '</td>' +
                '<td data-l="Date">' + fmtDate(o.submittedDate || o.createdDate) + '</td>' +
                '<td data-l="Stage">' + pill(o.stage, o.stage === 'draft' ? 'Draft' : o.stageTitle) + '</td></tr>').join('');
            return '<div class="row between"><div><div class="eyebrow">' + esc(d.home.name) + '</div><h1 class="title">Book Orders</h1>' +
                '<p class="sub">Every memorial book order from your funeral home' + (hasBranches ? ', across all branches' : '') + '.</p></div>' +
                '<button class="btn" data-act="new">＋ Create New Order</button></div><div class="card">' +
                (hasBranches ? '<div class="filter"><span style="font-size:13px;color:var(--muted)">Branch</span><select data-act="branch"><option value="all">All branches</option>' +
                    d.branches.map(b => '<option value="' + esc(b.id) + '"' + (this.branch === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') +
                    '</select><span style="margin-left:auto;font-size:12.5px;color:var(--muted)">' + list.length + ' order' + (list.length === 1 ? '' : 's') + '</span></div>' : '') +
                (list.length ? '<table class="tbl"><thead><tr><th>Name</th><th>Order</th>' + (hasBranches ? '<th>Branch</th>' : '') + '<th>Created by</th><th>Date</th><th>Stage</th></tr></thead><tbody>' + rows + '</tbody></table>'
                    : '<div class="empty">No orders yet. Create your first memorial book.</div>') + '</div>';
        }

        // ---------- open an order ----------

        async openOrder(id) {
            this.loading('Opening the order…');
            const r = await this.call('getOrder', id);
            if (!r.ok) {
                this.view = 'list';
                this.render();
                return this.toast(r.message || 'Order not found.');
            }
            this.order = r.data;
            if (this.order.editable) { this.view = 'wizard'; this.step = 1; } else this.view = 'order';
            this.render();
            this.scrollTop();
        }

        scrollTop() { try { window.scrollTo(0, 0); this.$app.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } }

        // ---------- wizard ----------

        wizardHtml() {
            const o = this.order;
            const names = ['Order details', 'Upload content', 'Book preferences', 'Review & submit'];
            const steps = '<ol class="steps">' + names.map((n, i) => {
                const s = i + 1;
                const cls = s < this.step ? 'done' : s === this.step ? 'cur' : '';
                const can = o && s !== this.step;
                return '<li class="' + cls + '"' + (can ? ' data-act="step" data-s="' + s + '" style="cursor:pointer"' : '') + '><span class="n">' + (s < this.step ? '✓' : s) + '</span><span class="t">' + n + '</span></li>';
            }).join('') + '</ol>';
            let body = '';
            if (this.step === 1) body = this.step1Html();
            if (this.step === 2) body = this.step2Html();
            if (this.step === 3) body = this.step3Html();
            if (this.step === 4) body = this.step4Html();
            return '<div class="crumb"><button class="link" data-act="list">Book Orders</button> › ' + (o ? esc(o.number) : 'New order') + '</div>' +
                '<div class="eyebrow">' + (o ? esc(o.number) + ' · Draft' : 'New order') + '</div><h1 class="title">Create a memorial book</h1>' +
                '<p class="sub">Four short steps. Your draft is saved as you go, so you can come back to it later.</p>' + steps + body;
        }

        step1Html() {
            const d = this.d, o = this.order;
            const v = o || { personName: '', branchId: d.me.branchId, staffId: d.me.id, useRegistered: true, deliveryAddress: '' };
            const branchSel = v.branchId || (d.branches[0] && d.branches[0].id);
            return '<div class="card"><h2>Order details</h2>' +
                '<div class="field"><label for="w_person">Name of the person featured in the book</label><input id="w_person" maxlength="120" value="' + esc(v.personName) + '" placeholder="e.g. Margaret Smith"></div>' +
                (d.branches.length ? '<div class="field"><label for="w_branch">Branch</label><select id="w_branch">' + d.branches.map(b => '<option value="' + esc(b.id) + '"' + (branchSel === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '</select></div>' : '') +
                '<div class="field"><label for="w_staff">Staff member creating the order</label><select id="w_staff">' + d.staff.map(s => '<option value="' + esc(s.id) + '"' + (v.staffId === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select>' +
                '<span class="hint">Order updates are e-mailed to this person.</span></div>' +
                '<div class="field"><span class="lbl">Delivery address</span>' +
                '<label class="radio ' + (v.useRegistered ? 'on' : '') + '"><input type="radio" name="w_del" value="reg" data-act="delType"' + (v.useRegistered ? ' checked' : '') + '><span><b>Our registered address</b><br><span style="font-size:12.5px;color:var(--muted)">' + esc(d.home.address || '(not set yet – please contact Heyday)') + '</span></span></label>' +
                '<label class="radio ' + (!v.useRegistered ? 'on' : '') + '"><input type="radio" name="w_del" value="other" data-act="delType"' + (!v.useRegistered ? ' checked' : '') + '><span><b>A different address</b></span></label>' +
                '<textarea id="w_addr" rows="3" placeholder="Full delivery address"' + (v.useRegistered ? ' hidden' : '') + ' style="border:1px solid var(--line);border-radius:10px;padding:11px 12px;width:100%">' + esc(v.deliveryAddress || '') + '</textarea></div>' +
                '<p class="err" id="w1err"></p>' +
                '<div class="row between" style="margin-top:8px"><button class="btn ghost" data-act="list">Cancel</button><button class="btn" data-act="save1">Save and continue →</button></div>' +
                (o ? '<p style="margin-top:16px;font-size:12.5px"><button class="link red" data-act="deleteDraft">Delete this draft</button></p>' : '') + '</div>';
        }

        readStep1() {
            const $ = s => this.root.querySelector(s);
            const reg = this.root.querySelector('input[name="w_del"]:checked');
            return {
                orderId: this.order ? this.order.id : null,
                personName: $('#w_person').value.trim(),
                branchId: $('#w_branch') ? $('#w_branch').value : null,
                staffId: $('#w_staff').value,
                useRegistered: !reg || reg.value === 'reg',
                deliveryAddress: $('#w_addr').value.trim()
            };
        }

        async saveStep1(btn) {
            const p = this.readStep1();
            const err = this.root.querySelector('#w1err');
            err.textContent = '';
            if (!p.personName) { err.textContent = 'Please enter the name of the person featured in the book.'; return false; }
            if (!p.useRegistered && !p.deliveryAddress) { err.textContent = 'Please enter the delivery address.'; return false; }
            if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
            const r = await this.call('saveOrderDetails', p);
            if (btn) { btn.disabled = false; btn.textContent = 'Save and continue →'; }
            if (!r.ok) { err.textContent = r.message; return false; }
            const isNew = !this.order;
            this.order = r.data;
            if (isNew) this.toast('Draft ' + r.data.number + ' saved');
            return true;
        }

        step2Html() {
            const o = this.order;
            return '<div class="card"><h2>Upload content</h2><p class="sub">Add a short note to anything that needs context: who is in the photo, who is speaking and how they\'re related. ' +
                'Notes are optional, but they help us match photos with the right recordings.</p>' +
                KINDS.map(k => k.k === 'story' ? this.storySectHtml() :
                    '<div class="sect"><div class="sect-h"><div><h3>' + k.icon + ' ' + esc(k.label) + '</h3><span class="hint">' + esc(k.hint) + '</span></div>' +
                    '<label class="btn sm ghost">＋ Add ' + esc(k.label.split(' ')[0].toLowerCase()) + '<input type="file" multiple hidden accept="' + esc(k.accept) + '" data-act="pick" data-kind="' + k.k + '"></label></div>' +
                    '<div class="files" id="up-' + k.k + '"></div><div class="files" id="files-' + k.k + '">' + o.files.filter(f => f.kind === k.k).map(f => this.fileRowHtml(f, true)).join('') + '</div></div>').join('') +
                '<p class="err" id="w2err"></p><div class="row between" style="margin-top:8px"><button class="btn ghost" data-act="step" data-s="1">← Back</button><button class="btn" data-act="step" data-s="3" id="w2next">Continue →</button></div></div>';
        }

        storySectHtml() {
            const o = this.order;
            return '<div class="sect"><div class="sect-h"><div><h3>📝 Stories</h3><span class="hint">Type or paste a life story, memories or a eulogy.</span></div></div>' +
                '<div class="files">' + o.stories.map(s => '<div class="file"><div class="th big">📝</div><div><div class="fname">' + esc(s.title) + '</div><div class="fmeta" style="white-space:pre-wrap">' + esc(s.text.length > 220 ? s.text.slice(0, 220) + '…' : s.text) + '</div>' +
                    '<button class="link red" style="font-size:12px" data-act="delStory" data-id="' + esc(s.id) + '">Remove</button></div></div>').join('') + '</div>' +
                '<div class="field" style="margin-top:12px"><input id="st_title" maxlength="150" placeholder="Story title"></div><div class="field"><textarea id="st_text" rows="4" placeholder="Type or paste the story here"></textarea></div>' +
                '<button class="btn sm ghost" data-act="addStory">Add story</button><p class="err" id="sterr"></p></div>';
        }

        thumbHtml(f) {
            const heic = /\.(heic|heif)$/i.test(f.name || f.originalName || '');
            const pdf = /\.pdf$/i.test(f.name || '');
            if (f.thumb) return '<div class="th" style="background-image:url(' + f.thumb + ')"></div>';
            const k = KINDS.find(x => x.k === f.kind) || {};
            return '<div class="th' + (heic || pdf ? '' : ' big') + '">' + (heic ? 'HEIC' : pdf ? 'PDF' : k.icon || '📄') + '</div>';
        }

        fileRowHtml(f, editable) {
            const meta = [mb(f.size || 0), mins(f.duration)].filter(Boolean).join(' · ');
            const heic = /\.(heic|heif)$/i.test(f.name || '');
            return '<div class="file" data-file="' + esc(f.id) + '">' + this.thumbHtml(f) + '<div><div class="fname">' + esc(f.name) + '</div>' +
                '<div class="fmeta">' + meta + (heic && !f.thumb ? ' · no preview in this browser, the file is fine' : '') +
                (editable ? ' · ✓ saved <button class="link red" style="font-size:11.5px" data-act="delFile" data-f="' + esc(f.id) + '">Remove</button>' : ' · <button class="link" style="font-size:11.5px" data-act="openFile" data-f="' + esc(f.id) + '">Open</button>') + '</div>' +
                (editable ? '<input class="notein" data-act="note" data-f="' + esc(f.id) + '" maxlength="1000" value="' + esc(f.note) + '" placeholder="' + esc(NOTE_HINT) + '">'
                    : (f.note ? '<div class="note"><b>Note:</b> ' + esc(f.note) + '</div>' : '<div class="note empty">No note</div>')) + '</div></div>';
        }

        // Files still uploading (shown above the saved ones in each section).
        renderUploads() {
            KINDS.forEach(k => {
                const box = this.root.querySelector('#up-' + k.k);
                if (!box) return;
                const items = this.uploads.filter(u => u.kind === k.k && u.status !== 'done');
                box.innerHTML = items.map(u => '<div class="file">' + (u.thumb ? '<div class="th" style="background-image:url(' + u.thumb + ')"></div>' : '<div class="th big">' + k.icon + '</div>') +
                    '<div><div class="fname">' + esc(u.name) + '</div><div class="fmeta">' + mb(u.size) + ' · ' +
                    (u.status === 'error' ? '<span style="color:var(--danger)">' + esc(u.error) + '</span> <button class="link" style="font-size:11.5px" data-act="dismiss" data-u="' + u.id + '">Dismiss</button>'
                        : u.status === 'failed' ? '<span style="color:var(--danger)">Didn\'t upload.</span> <button class="link" style="font-size:11.5px" data-act="retryUp" data-u="' + u.id + '">Try again</button> <button class="link" style="font-size:11.5px" data-act="dismiss" data-u="' + u.id + '">Dismiss</button>'
                            : u.status === 'uploading' ? 'Uploading… ' + Math.round(u.progress * 100) + '%' : u.status === 'saving' ? 'Saving…' : 'Waiting…') +
                    '</div>' + (u.status === 'uploading' || u.status === 'waiting' || u.status === 'saving' ? '<div class="bar"><i style="width:' + Math.round((u.progress || 0) * 100) + '%"></i></div>' : '') + '</div></div>').join('');
            });
            const busy = this.uploads.some(u => ['waiting', 'uploading', 'saving'].includes(u.status));
            const next = this.root.querySelector('#w2next');
            if (next) { next.disabled = busy; next.textContent = busy ? 'Uploading…' : 'Continue →'; }
        }

        setBusy(on) {
            if (on && !this.onBeforeUnload) {
                this.onBeforeUnload = e => { e.preventDefault(); e.returnValue = 'Uploads are still in progress.'; return e.returnValue; };
                window.addEventListener('beforeunload', this.onBeforeUnload);
            } else if (!on && this.onBeforeUnload) {
                window.removeEventListener('beforeunload', this.onBeforeUnload);
                this.onBeforeUnload = null;
            }
        }

        async addFiles(kind, fileList) {
            const max = this.d.limits.maxFileBytes;
            const items = [];
            for (const file of Array.from(fileList)) {
                const u = { id: Math.random().toString(36).slice(2), kind, file, name: file.name, size: file.size, status: 'waiting', progress: 0, thumb: '', duration: 0, error: '' };
                if (file.size > max) { u.status = 'error'; u.error = 'This file is larger than 150 MB. Please shorten it, or contact Heyday and we\'ll help.'; }
                else if (!file.size) { u.status = 'error'; u.error = 'This file is empty.'; }
                this.uploads.push(u);
                if (u.status !== 'error') items.push(u);
            }
            this.renderUploads();
            if (!items.length) return;
            this.setBusy(true);
            // Previews are made in the background (2 at a time) while the files upload.
            items.forEach(u => { u.thumbP = this.queueThumb(u); });
            if (kind === 'video' || kind === 'audio') {
                for (const u of items) u.duration = (await mediaDuration(u.file, kind)) || 0;
            }
            const batch = this.d.limits.uploadBatch || 10;
            for (let i = 0; i < items.length; i += batch) await this.uploadBatch(items.slice(i, i + batch));
            await this.refreshOrder();
            this.setBusy(this.uploads.some(u => ['waiting', 'uploading', 'saving'].includes(u.status)));
        }

        queueThumb(u) {
            if (u.kind === 'audio') return Promise.resolve('');
            this.thumbChain = this.thumbChain || [Promise.resolve(), Promise.resolve()];
            const lane = (this.thumbLane = ((this.thumbLane || 0) + 1) % 2);
            const p = this.thumbChain[lane].then(() => (u.kind === 'video' ? videoThumb(u.file) : photoThumb(u.file))).catch(() => '')
                .then(t => { u.thumb = t || ''; if (t) this.renderUploads(); return u.thumb; });
            this.thumbChain[lane] = p;
            return p;
        }

        async uploadBatch(items) {
            const r = await this.call('prepareUploads', { orderId: this.order.id, files: items.map(u => ({ kind: u.kind, name: u.name, size: u.size, duration: u.duration })) });
            if (!r.ok) {
                items.forEach(u => { u.status = 'error'; u.error = r.message; });
                return this.renderUploads();
            }
            r.data.uploads.forEach((x, i) => { items[i].fileId = x.fileId; items[i].url = x.uploadUrl; });
            const oks = new Array(items.length);
            let next = 0;
            const worker = async () => {
                while (next < items.length) {
                    const i = next++;
                    oks[i] = await this.sendFile(items[i]);
                }
            };
            await Promise.all(Array.from({ length: Math.min(UPLOAD_PARALLEL, items.length) }, worker));
            items.forEach(u => { if (u.status !== 'failed') u.status = 'saving'; });
            this.renderUploads();
            await Promise.all(items.map(u => u.thumbP || ''));
            const c = await this.call('confirmUploads', items.map((u, i) => ({ fileId: u.fileId, ok: Boolean(oks[i]), thumb: oks[i] ? u.thumb : '' })));
            items.forEach(u => {
                const res = c.ok ? (c.data.results || []).find(x => x.fileId === u.fileId) : null;
                u.status = res && res.state === 'saved' ? 'done' : 'failed';
            });
            this.renderUploads();
        }

        post(url, file, onProgress) {
            return new Promise(resolve => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', url);
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
                xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
                xhr.onerror = () => resolve({ ok: false, status: 0 });
                xhr.ontimeout = () => resolve({ ok: false, status: 0 });
                xhr.send(file);
            });
        }

        // Sends one file to Dropbox, retrying short hiccups with a fresh link.
        async sendFile(u) {
            let url = u.url;
            for (let attempt = 1; ; attempt += 1) {
                u.status = 'uploading';
                u.progress = 0;
                this.renderUploads();
                let last = 0;
                const res = await this.post(url, u.file, p => { u.progress = p; if (p - last > 0.05 || p === 1) { last = p; this.renderUploads(); } });
                if (res.ok) { u.progress = 1; return true; }
                const retryable = res.status === 0 || res.status === 408 || res.status === 429 || res.status >= 500;
                if (!retryable || attempt >= UPLOAD_TRIES) { u.status = 'failed'; return false; }
                await sleep(1500 * attempt);
                const r = await this.call('retryUpload', u.fileId);
                if (!r.ok) { u.status = 'failed'; return false; }
                if (r.data.state === 'saved') return true;
                url = r.data.uploadUrl;
            }
        }

        async retryOne(u) {
            u.status = 'waiting';
            this.renderUploads();
            this.setBusy(true);
            if (!u.fileId) { await this.uploadBatch([u]); }
            else {
                const r = await this.call('retryUpload', u.fileId);
                let ok = false;
                if (r.ok && r.data.state === 'saved') ok = true;
                else if (r.ok) { u.url = r.data.uploadUrl; ok = await this.sendFile(u); }
                if (ok) {
                    u.status = 'saving';
                    this.renderUploads();
                    const c = await this.call('confirmUploads', [{ fileId: u.fileId, ok: true, thumb: u.thumb }]);
                    const res = c.ok ? (c.data.results || [])[0] : null;
                    u.status = res && res.state === 'saved' ? 'done' : 'failed';
                } else u.status = 'failed';
            }
            await this.refreshOrder();
            this.setBusy(this.uploads.some(x => ['waiting', 'uploading', 'saving'].includes(x.status)));
        }

        // Reloads the open order and redraws the saved files (keeps what's being typed in notes).
        async refreshOrder() {
            if (!this.order) return;
            const r = await this.call('getOrder', this.order.id);
            if (!r.ok) return;
            this.order = r.data;
            if (this.view === 'wizard' && this.step === 2) {
                KINDS.forEach(k => {
                    const box = this.root.querySelector('#files-' + k.k);
                    if (!box) return;
                    const focused = this.root.activeElement;
                    const keepId = focused && focused.dataset && focused.dataset.act === 'note' ? focused.dataset.f : null;
                    const keepVal = keepId ? focused.value : null;
                    box.innerHTML = this.order.files.filter(f => f.kind === k.k).map(f => this.fileRowHtml(f, true)).join('');
                    if (keepId) {
                        const el = box.querySelector('[data-act="note"][data-f="' + keepId + '"]');
                        if (el) { el.value = keepVal; el.focus(); }
                    }
                });
                this.renderUploads();
            }
        }

        saveNote(fileId, value, now) {
            clearTimeout(this.noteTimers[fileId]);
            const run = async () => {
                const f = this.order && this.order.files.find(x => x.id === fileId);
                if (!f || f.note === value) return;
                f.note = value;
                const r = await this.call('setFileNote', { fileId, note: value });
                if (!r.ok) this.toast(r.message || 'Could not save the note.');
            };
            if (now) run(); else this.noteTimers[fileId] = setTimeout(run, 900);
        }

        async flushNotes() {
            const inputs = Array.from(this.root.querySelectorAll('[data-act="note"]'));
            for (const el of inputs) {
                clearTimeout(this.noteTimers[el.dataset.f]);
                const f = this.order.files.find(x => x.id === el.dataset.f);
                if (f && f.note !== el.value) {
                    f.note = el.value;
                    await this.call('setFileNote', { fileId: f.id, note: el.value });
                }
            }
        }

        step3Html() {
            const o = this.order, d = this.d;
            const photos = o.files.filter(f => f.kind === 'photo');
            return '<div class="card"><h2>Book preferences</h2>' +
                '<div class="field"><span class="lbl">Cover photo</span><span class="hint">Choose one of the photos you uploaded.</span>' +
                (photos.length ? '<div class="covers">' + photos.map(p => '<button class="cover ' + (o.coverFileId === p.id ? 'on' : '') + '" data-act="cover" data-f="' + esc(p.id) + '"><div class="ph" style="' + (p.thumb ? 'background-image:url(' + p.thumb + ')' : '') + '">' + (p.thumb ? '' : /\.(heic|heif)$/i.test(p.name) ? 'HEIC' : '📷') + '</div><small>' + esc(p.name) + '</small></button>').join('') + '</div>'
                    : '<div class="info">No photos yet. Go back to step 2 to add some.</div>') + '</div>' +
                '<div class="field"><label for="w_wording">Cover wording</label><input id="w_wording" maxlength="300" value="' + esc(o.coverWording) + '" placeholder="e.g. Margaret Smith · 1940 – 2026"></div>' +
                '<div class="field"><label for="w_font">Font</label><select id="w_font">' + d.fonts.map(f => '<option' + (o.font === f ? ' selected' : '') + '>' + esc(f) + '</option>').join('') + '</select></div>' +
                '<div class="field"><label for="w_comments">Comments or special instructions</label><textarea id="w_comments" rows="4" maxlength="3000">' + esc(o.comments) + '</textarea></div>' +
                '<p class="err" id="w3err"></p><div class="row between"><button class="btn ghost" data-act="step" data-s="2">← Back</button><button class="btn" data-act="step" data-s="4">Continue →</button></div></div>';
        }

        async saveStep3() {
            const $ = s => this.root.querySelector(s);
            if (!$('#w_wording')) return true;
            const r = await this.call('savePreferences', {
                orderId: this.order.id, coverFileId: this.order.coverFileId || '', wording: $('#w_wording').value, font: $('#w_font').value, comments: $('#w_comments').value
            });
            if (!r.ok) { const e = $('#w3err'); if (e) e.textContent = r.message; return false; }
            this.order = r.data;
            return true;
        }

        step4Html() {
            const o = this.order, d = this.d;
            const n = k => o.files.filter(f => f.kind === k).length;
            const cover = o.files.find(f => f.id === o.coverFileId);
            const staff = d.staff.find(s => s.id === o.staffId);
            const empty = !o.files.length && !o.stories.length;
            return '<div class="card"><h2>Review & submit</h2><dl class="dl">' +
                '<dt>Person</dt><dd>' + esc(o.personName) + '</dd>' +
                (d.branches.length ? '<dt>Branch</dt><dd>' + esc(o.branchName || '–') + '</dd>' : '') +
                '<dt>Staff member</dt><dd>' + esc(staff ? staff.name : o.staffName) + '</dd>' +
                '<dt>Delivery address</dt><dd>' + esc(o.deliveryText || '–') + '</dd>' +
                '<dt>Content <button class="link" style="font-size:12px" data-act="step" data-s="2">Edit</button></dt><dd>' + n('photo') + ' photos · ' + n('video') + ' videos · ' + n('audio') + ' recordings · ' + o.stories.length + ' stories · ' + n('artefact') + ' artefacts</dd>' +
                '<dt>Cover photo <button class="link" style="font-size:12px" data-act="step" data-s="3">Edit</button></dt><dd>' + (cover ? esc(cover.name) : '<span style="color:var(--muted)">None chosen</span>') + '</dd>' +
                '<dt>Cover wording</dt><dd>' + esc(o.coverWording || '–') + '</dd><dt>Font</dt><dd>' + esc(o.font) + '</dd><dt>Comments</dt><dd>' + esc(o.comments || '–') + '</dd></dl>' +
                (empty ? '<div class="err">Please add at least one photo, recording or story before submitting.</div>' : '') +
                '<label class="check" style="margin-top:18px"><input type="checkbox" id="ot"><span>I accept the ' + (d.orderTermsUrl ? '<a href="' + esc(d.orderTermsUrl) + '" target="_blank" rel="noopener">Heyday order terms</a>' : 'Heyday order terms') + '.</span></label>' +
                '<div class="info" style="margin-top:12px">After you submit, the content is locked. If anything needs to change, contact Heyday. Heyday will invoice you separately.</div>' +
                '<p class="err" id="w4err"></p><div class="row between"><button class="btn ghost" data-act="step" data-s="3">← Back</button><button class="btn" id="subgo" data-act="submit" disabled>Submit order</button></div></div>';
        }

        async goStep(s) {
            if (s === this.step) return;
            if (this.step === 1) {
                const btn = this.root.querySelector('[data-act="save1"]');
                if (!(await this.saveStep1(btn))) return;
            }
            if (this.step === 2) {
                if (this.uploads.some(u => ['waiting', 'uploading', 'saving'].includes(u.status))) return this.toast('Please wait for the uploads to finish.');
                await this.flushNotes();
            }
            if (this.step === 3 && !(await this.saveStep3())) return;
            this.uploads = this.uploads.filter(u => u.status !== 'done');
            this.step = s;
            this.render();
            this.scrollTop();
        }

        // ---------- order page ----------

        trackerHtml(o) {
            const stages = this.d.stages;
            const reached = o.reachedStages || [];
            const hadChanges = reached.includes('changes-requested') || o.stage === 'changes-requested';
            const shown = stages.filter(s => s.key !== 'changes-requested' || hadChanges);
            const cur = shown.findIndex(s => s.key === o.stage);
            return '<div class="trk">' + shown.map((s, i) => {
                let cls = i < cur ? 'done' : i === cur ? 'cur' : '';
                if (s.key === 'changes-requested' && hadChanges && i > cur) cls = 'done';
                return '<div class="s ' + cls + '"><div class="dot">' + (cls === 'done' ? '✓' : i + 1) + '</div>' + esc(s.title) + '</div>';
            }).join('') + '</div>';
        }

        orderHtml() {
            const o = this.order, d = this.d;
            const n = k => o.files.filter(f => f.kind === k).length;
            const latest = o.proofs[o.proofs.length - 1];
            let cta;
            if (o.canReview && latest) cta = '<div class="proofcta"><div><h3>Your PDF proof is ready</h3><div style="font-size:13px;color:var(--muted)">Version ' + latest.version + '. Look through each page, then approve it or tell us what you\'d like changed.</div></div><button class="btn" data-act="proof" data-p="' + esc(latest.id) + '">Review the book →</button></div>';
            else if (o.stage === 'changes-requested') cta = '<div class="info">Thank you for your notes. We\'ll send you an updated version to review soon.</div>';
            else if (o.stage === 'final-approval') cta = '<div class="ok">You approved version ' + (latest ? latest.version : '') + '. We\'re getting the book ready to print.</div>';
            else if (o.stage === 'completed') cta = '<div class="ok">The book has been dispatched to ' + esc(o.deliveryText) + '.</div>';
            else cta = '<div class="info">We\'ll e-mail you when the book is ready to review.</div>';
            const content = KINDS.map(k => {
                if (k.k === 'story') {
                    return o.stories.length ? '<h3 style="font-size:20px;margin:16px 0 8px">📝 Stories</h3><div class="files">' + o.stories.map(s => '<div class="file"><div class="th big">📝</div><div><div class="fname">' + esc(s.title) + '</div><div class="fmeta" style="white-space:pre-wrap">' + esc(s.text) + '</div></div></div>').join('') + '</div>' : '';
                }
                const list = o.files.filter(f => f.kind === k.k);
                return list.length ? '<h3 style="font-size:20px;margin:16px 0 8px">' + k.icon + ' ' + esc(k.label) + '</h3><div class="files">' + list.map(f => this.fileRowHtml(f, false)).join('') + '</div>' : '';
            }).join('');
            const cover = o.files.find(f => f.id === o.coverFileId);
            const hist = [{ at: o.submittedDate, t: 'Order submitted', by: o.submittedBy }];
            o.proofs.forEach(p => hist.push({ at: p.date, t: 'Proof version ' + p.version + ' ready', by: 'Heyday', p }));
            o.feedback.forEach(f => hist.push({ at: f.date, t: f.action === 'Approved' ? 'Version ' + f.version + ' approved' : 'Changes requested on version ' + f.version, by: f.staffName, notes: f.notes }));
            hist.sort((a, b) => new Date(a.at) - new Date(b.at));
            return '<div class="crumb"><button class="link" data-act="list">Book Orders</button> › ' + esc(o.personName) + '</div>' +
                '<div class="row between"><div><div class="eyebrow">' + esc(o.number) + ' · ' + esc(d.home.name) + '</div><h1 class="title">' + esc(o.personName) + '</h1>' +
                '<p class="sub">Submitted ' + fmtDate(o.submittedDate) + (o.submittedBy ? ' by ' + esc(o.submittedBy) : '') + '</p></div>' + pill(o.stage, o.stageTitle) + '</div>' +
                '<div class="grid2"><div>' +
                '<div class="card"><div class="eyebrow">Thoughtfully taken care of</div><h2>A keepsake in the making.</h2>' + this.trackerHtml(o) +
                '<div class="counts"><div><b>' + n('photo') + '</b>Photos</div><div><b>' + n('video') + '</b>Videos</div><div><b>' + n('audio') + '</b>Recordings</div><div><b>' + o.stories.length + '</b>Stories</div><div><b>' + n('artefact') + '</b>Artefacts</div></div>' + cta + '</div>' +
                '<div class="card"><h2>Content</h2>' + (content || '<p class="sub">Nothing uploaded.</p>') + '<div class="info" style="margin:14px 0 0">The content is locked now that the order is submitted. If something needs to change, please contact Heyday.</div></div>' +
                '<div class="card"><h2>Book preferences</h2><dl class="dl"><dt>Cover photo</dt><dd>' + (cover ? (cover.thumb ? '<span style="display:inline-block;width:44px;height:44px;border-radius:6px;background:url(' + cover.thumb + ') center/cover;vertical-align:middle;margin-right:8px"></span>' : '') + esc(cover.name) : '–') + '</dd>' +
                '<dt>Cover wording</dt><dd>' + esc(o.coverWording || '–') + '</dd><dt>Font</dt><dd>' + esc(o.font) + '</dd><dt>Comments</dt><dd>' + esc(o.comments || '–') + '</dd></dl></div>' +
                '</div><div>' +
                '<div class="card"><h2>Order details</h2><dl class="dl"><dt>Funeral home</dt><dd>' + esc(d.home.name) + '</dd>' + (d.branches.length ? '<dt>Branch</dt><dd>' + esc(o.branchName || '–') + '</dd>' : '') +
                '<dt>Staff member</dt><dd>' + esc(o.staffName || '–') + '</dd><dt>Delivery address</dt><dd>' + esc(o.deliveryText || '–') + '</dd><dt>Order terms</dt><dd>Accepted ' + fmtTime(o.termsAcceptedDate) + '</dd></dl></div>' +
                '<div class="card"><h2>History</h2><ul class="hist">' + hist.map(h => '<li>' + esc(h.t) + (h.p ? ' <button class="link" style="font-size:12px" data-act="proof" data-p="' + esc(h.p.id) + '">Open</button>' : '') +
                    '<small>' + esc(h.by || '') + (h.by ? ' · ' : '') + fmtTime(h.at) + '</small>' + (h.notes ? '<div class="quote">' + esc(h.notes) + '</div>' : '') + '</li>').join('') + '</ul></div>' +
                '</div></div>';
        }

        // ---------- proof viewer ----------

        closeLayer() {
            this.$layer.innerHTML = '';
            this.viewer = null;
        }

        async openProof(proofId) {
            const o = this.order;
            const p = o.proofs.find(x => x.id === proofId);
            if (!p) return;
            const latest = o.proofs[o.proofs.length - 1];
            this.viewer = { proofId, version: p.version, zoom: 1, mode: '', isLatest: latest.id === p.id, doc: null };
            this.renderViewer();
            const r = await this.call('getProofLink', proofId);
            if (!this.viewer || this.viewer.proofId !== proofId) return;
            if (!r.ok) return this.viewerMessage(r.message);
            this.viewer.url = r.data.url;
            this.viewer.fallbackUrl = r.data.fallbackUrl;
            this.renderViewer();
            try {
                await loadScript(PDFJS);
                const lib = window.pdfjsLib;
                lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
                let doc = null;
                try { doc = await lib.getDocument({ url: r.data.url }).promise; } catch (e) {
                    if (r.data.fallbackUrl && r.data.fallbackUrl !== r.data.url) doc = await lib.getDocument({ url: r.data.fallbackUrl }).promise;
                    else throw e;
                }
                if (!this.viewer || this.viewer.proofId !== proofId) return;
                this.viewer.doc = doc;
                await this.drawPages();
            } catch (e) {
                console.warn('[Funeral] PDF viewer could not load the proof', e);
                this.viewerMessage('The proof can\'t be shown here on this device. Use “Open PDF” to view it in a new tab.');
            }
        }

        viewerMessage(text) {
            const body = this.$layer.querySelector('.vbody');
            if (body) body.innerHTML = '<div class="card" style="max-width:460px;margin:30px auto;text-align:left">' + esc(text) +
                (this.viewer && this.viewer.url ? '<div style="margin-top:12px"><a class="btn" href="' + esc(this.viewer.url) + '" target="_blank" rel="noopener">Open PDF</a></div>' : '') + '</div>';
        }

        async drawPages() {
            const v = this.viewer;
            const body = this.$layer.querySelector('.vbody');
            if (!v || !v.doc || !body) return;
            const token = (v.drawToken = (v.drawToken || 0) + 1);
            body.innerHTML = '';
            const width = Math.max(260, Math.min(body.clientWidth - 32, 900));
            for (let i = 1; i <= v.doc.numPages; i += 1) {
                if (!this.viewer || v.drawToken !== token) return;
                const page = await v.doc.getPage(i);
                const base = page.getViewport({ scale: 1 });
                const scale = (width / base.width) * v.zoom;
                const vp = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
                const canvas = document.createElement('canvas');
                canvas.width = vp.width;
                canvas.height = vp.height;
                canvas.style.width = Math.round(vp.width / (window.devicePixelRatio || 1)) + 'px';
                body.appendChild(canvas);
                const label = document.createElement('div');
                label.className = 'pn';
                label.textContent = 'Page ' + i + ' of ' + v.doc.numPages;
                body.appendChild(label);
                await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
            }
        }

        renderViewer() {
            const v = this.viewer, o = this.order;
            if (!v) return;
            const latest = o.proofs[o.proofs.length - 1];
            const canAct = o.canReview && v.isLatest;
            let foot;
            if (v.mode === 'changes') {
                foot = '<div class="field" style="margin-bottom:10px"><label for="chg">What would you like changed?</label><textarea id="chg" rows="4" maxlength="5000" placeholder="e.g. Page 4: swap the photo for the one at the beach.&#10;Page 6: the name should be Harold."></textarea><span class="hint">Please type the page numbers yourself.</span></div>' +
                    '<p class="err" id="chgerr"></p><div class="row"><button class="btn" data-act="sendChanges">Send changes</button><button class="btn ghost" data-act="vmode" data-m="">Cancel</button></div>';
            } else if (v.mode === 'confirm') {
                foot = '<div class="row between"><span><b>Approve version ' + v.version + '?</b> Approving sends the book to print. It can\'t be changed after this.</span><div class="row"><button class="btn" data-act="approve">Yes, approve and print</button><button class="btn ghost" data-act="vmode" data-m="">Go back</button></div></div><p class="err" id="aperr"></p>';
            } else if (canAct) {
                foot = '<div class="row between"><span style="font-size:12.5px;color:var(--muted)">Look through every page. Approving sends the book to print.</span><div class="row"><button class="btn ghost" data-act="vmode" data-m="changes">Request changes</button><button class="btn" data-act="vmode" data-m="confirm">Approve book</button></div></div>';
            } else {
                foot = '<span style="font-size:13px;color:var(--muted)">' + (!v.isLatest ? 'This is an older version. Only the latest version (v' + latest.version + ') can be approved.'
                    : o.stage === 'final-approval' || o.stage === 'completed' ? 'This version has been approved.' : 'You already sent changes for this version.') + '</span>';
            }
            const keepBody = this.$layer.querySelector('.vbody');
            if (keepBody && this.$layer.querySelector('.viewer')) {
                this.$layer.querySelector('.vhead').innerHTML = this.viewerHead();
                this.$layer.querySelector('.vfoot').innerHTML = foot;
                return;
            }
            this.$layer.innerHTML = '<div class="layer"><div class="viewer" role="dialog" aria-label="Proof viewer"><div class="vhead">' + this.viewerHead() + '</div>' +
                '<div class="vbody"><div style="padding:40px;color:var(--muted)"><div class="spin"></div>Loading the proof…</div></div><div class="vfoot">' + foot + '</div></div></div>';
        }

        viewerHead() {
            const v = this.viewer, o = this.order;
            return '<h3>' + esc(o.personName) + ' · Version ' + v.version + ' of ' + o.proofs.length + '</h3>' +
                '<button class="btn sm ghost" data-act="zoom" data-z="-1" aria-label="Zoom out">−</button><span style="font-size:13px;min-width:44px;text-align:center">' + Math.round(v.zoom * 100) + '%</span>' +
                '<button class="btn sm ghost" data-act="zoom" data-z="1" aria-label="Zoom in">＋</button>' +
                (v.url ? '<a class="btn sm ghost" href="' + esc(v.url) + '" target="_blank" rel="noopener" download>⬇ Download</a>' : '') +
                '<button class="btn sm ghost" data-act="closeLayer" aria-label="Close">✕</button>';
        }

        async respond(action) {
            const v = this.viewer;
            const notes = action === 'changes' ? (this.root.querySelector('#chg') || {}).value || '' : '';
            const errEl = this.root.querySelector(action === 'changes' ? '#chgerr' : '#aperr');
            if (action === 'changes' && !notes.trim()) { errEl.textContent = 'Please type what you\'d like changed.'; return; }
            this.$layer.querySelectorAll('.vfoot button').forEach(b => { b.disabled = true; });
            const r = await this.call('respondToProof', { proofId: v.proofId, action, notes });
            if (!r.ok) {
                this.$layer.querySelectorAll('.vfoot button').forEach(b => { b.disabled = false; });
                if (errEl) errEl.textContent = r.message;
                return;
            }
            this.order = r.data;
            this.closeLayer();
            this.render();
            this.toast(action === 'approve' ? 'Thank you. The book is approved.' : 'Thank you. Your changes have been sent.');
            this.refreshList();
        }

        async refreshList() {
            const r = await this.call('listOrders');
            if (r.ok) this.d.orders = r.data;
        }

        // ---------- events ----------

        async onClick(e) {
            const el = e.target.closest('[data-act]');
            if (!el) return;
            const a = el.dataset.act;
            if (['pick', 'note', 'branch', 'delType'].includes(a)) return;
            switch (a) {
                case 'login': this.dispatchEvent(new CustomEvent('login')); break;
                case 'logout': this.dispatchEvent(new CustomEvent('logout')); break;
                case 'reload': this.load(); break;
                case 'acceptTerms': {
                    const box = this.root.querySelector('#su');
                    if (!box || !box.checked) return;
                    el.disabled = true;
                    const r = await this.call('acceptSignupTerms', { accepted: true, link: this.d.signupTermsUrl });
                    if (!r.ok) { el.disabled = false; this.root.querySelector('#suerr').textContent = r.message; return; }
                    this.load();
                    break;
                }
                case 'list':
                    if (this.uploads.some(u => ['waiting', 'uploading', 'saving'].includes(u.status)) && !window.confirm('Uploads are still in progress. Leave this page?')) return;
                    if (this.view === 'wizard' && this.step === 2) await this.flushNotes();
                    this.view = 'list'; this.order = null; this.uploads = [];
                    this.render();
                    this.refreshList().then(() => { if (this.view === 'list') this.render(); });
                    this.scrollTop();
                    break;
                case 'new':
                    if (this.uploads.some(u => ['waiting', 'uploading', 'saving'].includes(u.status))) return this.toast('Please wait for the uploads to finish.');
                    this.view = 'wizard'; this.order = null; this.step = 1; this.uploads = [];
                    this.render(); this.scrollTop();
                    break;
                case 'open': this.openOrder(el.dataset.o); break;
                case 'save1': if (await this.saveStep1(el)) { this.step = 2; this.render(); this.scrollTop(); } break;
                case 'step': this.goStep(Number(el.dataset.s)); break;
                case 'deleteDraft': {
                    if (!window.confirm('Delete this draft and everything uploaded to it? This can\'t be undone.')) return;
                    const r = await this.call('deleteDraft', this.order.id);
                    if (!r.ok) return this.toast(r.message);
                    this.toast('Draft deleted');
                    this.view = 'list'; this.order = null;
                    await this.refreshList();
                    this.render();
                    break;
                }
                case 'delFile': {
                    if (!window.confirm('Remove this file?')) return;
                    el.disabled = true;
                    const r = await this.call('removeFile', el.dataset.f);
                    if (!r.ok) { el.disabled = false; return this.toast(r.message); }
                    await this.refreshOrder();
                    break;
                }
                case 'dismiss': this.uploads = this.uploads.filter(u => u.id !== el.dataset.u); this.renderUploads(); break;
                case 'retryUp': { const u = this.uploads.find(x => x.id === el.dataset.u); if (u) this.retryOne(u); break; }
                case 'addStory': {
                    const t = this.root.querySelector('#st_title'), x = this.root.querySelector('#st_text'), err = this.root.querySelector('#sterr');
                    err.textContent = '';
                    if (!t.value.trim() || !x.value.trim()) { err.textContent = 'Please add a title and the story.'; return; }
                    el.disabled = true;
                    const r = await this.call('addStory', { orderId: this.order.id, title: t.value, text: x.value });
                    el.disabled = false;
                    if (!r.ok) { err.textContent = r.message; return; }
                    await this.flushNotes();
                    this.order.stories.push(r.data);
                    this.render();
                    this.toast('Story added');
                    break;
                }
                case 'delStory': {
                    if (!window.confirm('Remove this story?')) return;
                    const r = await this.call('removeStory', el.dataset.id);
                    if (!r.ok) return this.toast(r.message);
                    await this.flushNotes();
                    this.order.stories = this.order.stories.filter(s => s.id !== el.dataset.id);
                    this.render();
                    break;
                }
                case 'cover': {
                    this.order.coverFileId = this.order.coverFileId === el.dataset.f ? '' : el.dataset.f;
                    this.root.querySelectorAll('.cover').forEach(c => c.classList.toggle('on', c.dataset.f === this.order.coverFileId));
                    break;
                }
                case 'submit': {
                    const box = this.root.querySelector('#ot'), err = this.root.querySelector('#w4err');
                    if (!box || !box.checked) { err.textContent = 'Please tick the box to accept the order terms.'; return; }
                    el.disabled = true; el.textContent = 'Submitting…';
                    const r = await this.call('submitOrder', { orderId: this.order.id, acceptedTerms: true, termsLink: this.d.orderTermsUrl });
                    if (!r.ok) { el.disabled = false; el.textContent = 'Submit order'; err.textContent = r.message; return; }
                    this.order = r.data;
                    this.view = 'order';
                    this.render(); this.scrollTop();
                    this.toast('Thank you. Your order has been sent to Heyday.');
                    this.refreshList();
                    break;
                }
                case 'openFile': {
                    const w = window.open('', '_blank');
                    const r = await this.call('getFileLink', el.dataset.f);
                    if (!r.ok) { if (w) w.close(); return this.toast(r.message); }
                    if (w) w.location.href = r.data.url; else window.location.href = r.data.url;
                    break;
                }
                case 'proof': this.openProof(el.dataset.p); break;
                case 'closeLayer': this.closeLayer(); break;
                case 'zoom': {
                    const v = this.viewer;
                    if (!v) return;
                    v.zoom = Math.min(3, Math.max(0.5, Math.round((v.zoom + Number(el.dataset.z) * 0.25) * 100) / 100));
                    this.renderViewer();
                    this.drawPages();
                    break;
                }
                case 'vmode': this.viewer.mode = el.dataset.m; this.renderViewer(); { const t = this.root.querySelector('#chg'); if (t) t.focus(); } break;
                case 'sendChanges': this.respond('changes'); break;
                case 'approve': this.respond('approve'); break;
                default: break;
            }
        }

        onChange(e) {
            const el = e.target;
            const a = el.dataset && el.dataset.act;
            if (el.id === 'su') { const b = this.root.querySelector('#sugo'); if (b) b.disabled = !el.checked; }
            if (el.id === 'ot') { const b = this.root.querySelector('#subgo'); if (b) b.disabled = !el.checked; }
            if (a === 'branch') { this.branch = el.value; this.render(); }
            if (a === 'delType') {
                const addr = this.root.querySelector('#w_addr');
                addr.hidden = el.value !== 'other';
                this.root.querySelectorAll('.radio').forEach(r => r.classList.toggle('on', r.contains(el)));
                if (!addr.hidden) addr.focus();
            }
            if (a === 'pick' && el.files && el.files.length) {
                const files = Array.from(el.files);
                el.value = '';
                this.addFiles(el.dataset.kind, files);
            }
        }

        onInput(e) {
            const el = e.target;
            if (el.dataset && el.dataset.act === 'note') this.saveNote(el.dataset.f, el.value, false);
        }
    }

    customElements.define('funeral-portal', FuneralPortal);
})();
