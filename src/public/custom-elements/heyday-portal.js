/* Heyday Members Portal – <heyday-portal> custom element.
 *
 * Add it in Wix Studio with: Add > Embed Code > Custom Element > Source: Velo file >
 * public/custom-elements/heyday-portal.js, tag name: heyday-portal.
 * The page code (public/heyday/portal-controller.js) connects it to the backend:
 *   - the element fires "rpc" events  { id, method, args }
 *   - the page answers through the "rpc-result" attribute  { id, reply }
 *   - the page sets "session" to "member" or "visitor", and "mode" to "admin" on the setup page.
 * Uploads go straight from the browser to Dropbox using one-time links from the backend.
 */
(function () {
    if (customElements.get('heyday-portal')) return;

    const FONT_HREF = 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&family=DM+Serif+Display&display=swap';
    const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const STATUS = { COLLECTING: 'Collecting' };
    // Uploads: 3 files at a time is quick without tripping Dropbox's "too many writes" limit.
    const UPLOAD_PARALLEL = 3;
    const UPLOAD_TRIES = 3;              // first try + 2 automatic retries for short hiccups
    const CONFIRM_MAX_FILES = 10;        // files confirmed per server call
    const CONFIRM_MAX_CHARS = 350000;    // keep each confirm call small (thumbnails are sent with it)
    // Why a file didn't upload, in plain words.
    const REASONS = {
        offline: 'No internet connection',
        busy: 'Dropbox was busy',
        link: 'Couldn\'t get it ready to upload',
        check: 'Uploaded, but we couldn\'t confirm it',
        failed: 'The upload didn\'t finish'
    };
    const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    // Runs async tasks, at most `limit` at a time; results keep their order. Tasks must not throw.
    async function runLimited(tasks, limit) {
        const results = new Array(tasks.length);
        let next = 0;
        async function worker() {
            while (next < tasks.length) {
                const i = next;
                next += 1;
                try { results[i] = await tasks[i](); } catch (e) { results[i] = false; }
            }
        }
        const workers = [];
        for (let w = 0; w < Math.min(limit, tasks.length); w += 1) workers.push(worker());
        await Promise.all(workers);
        return results;
    }

    const ICON = {
        sprout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9"/><path d="M12 12c0-4 3-7 8-7 0 5-3 8-8 7z"/><path d="M12 14c0-3-2.5-5.5-7-5.5 0 4 2.5 6.5 7 5.5z"/></svg>',
        image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
        mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>',
        doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/></svg>',
        grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>',
        bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
        video: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
        alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
        chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
        clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
        back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
        lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
        dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/></svg>',
        user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20.5c1.4-4 4.4-6 8-6s6.6 2 8 6"/></svg>',
        signout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4.5H7A1.5 1.5 0 0 0 5.5 6v12A1.5 1.5 0 0 0 7 19.5h7M10.5 12h10M17 8.5l3.5 3.5-3.5 3.5"/></svg>',
        home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/></svg>',
        help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 16.5v.01"/></svg>',
        family: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3"/><circle cx="17" cy="10" r="2.3"/><path d="M2.8 19.5c.8-3.4 2.8-5.2 5.2-5.2s4.4 1.8 5.2 5.2M13.6 19.5c.5-2.4 1.8-3.8 3.4-3.8s2.9 1.4 3.4 3.8"/></svg>',
        plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
        trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
        book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/></svg>'
    };

    const CSS = `
:host { display:block; height:100%; min-height:560px; --navy:#1f2a44; --ink:#4a5672; --muted:#6b7590; --coral:#e8705a; --track:#d3dbe3;
  --cream:#f7f1e3; --card:#fbf7ee; --sage:#dde6d6; --sage-ink:#4f7a63; --line:#e3dccb; --danger:#b4493a;
  --serif:'DM Serif Display', Georgia, 'Times New Roman', serif; --sans:'DM Sans', Arial, Helvetica, sans-serif;
  font-family:var(--sans); color:var(--navy); }
*, *::before, *::after { box-sizing:border-box; }
[hidden] { display:none !important; }
.shell { position:relative; height:100%; min-height:max(560px, 85vh); overflow:hidden; border-radius:inherit;
  background:linear-gradient(180deg,#bfe0f6 0%,#dcedf6 28%,#eef0d4 62%,#e4ecd8 82%,#f7f1e3 100%); }
.app { height:100%; overflow-y:auto; -webkit-overflow-scrolling:touch; }
.wrap { max-width:1080px; margin:0 auto; padding:20px 16px 48px; }
button { font:inherit; color:inherit; cursor:pointer; }
button:disabled { cursor:not-allowed; }
:focus-visible { outline:2px solid var(--navy); outline-offset:2px; }
svg { width:22px; height:22px; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
h1,h2,h3 { font-family:var(--serif); font-weight:400; margin:0; letter-spacing:-0.01em; }
p { margin:0; }
.eyebrow { font-size:11px; letter-spacing:.3em; text-transform:uppercase; color:var(--ink); }
.muted { color:var(--muted); }
.small { font-size:13px; }
.topbar { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:22px; }
/* own header + footer (the site's header/footer are hidden on these pages) */
.app { display:flex; flex-direction:column; }
.app > .wrap { flex:1 0 auto; width:100%; }
.hbar { position:relative; z-index:5; display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:12px; margin-bottom:22px; }
.hbar > :last-child { justify-self:end; }
.hbar .wordmark { justify-self:center; }
.hbar.left { grid-template-columns:auto 1fr; }
.hbar.left .wordmark { justify-self:start; display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.hbar.inner { grid-template-columns:auto 1fr auto; }
.hbar .end { display:flex; gap:8px; align-items:center; justify-self:end; }
.team-badge { font-family:var(--sans); font-size:11px; letter-spacing:.16em; text-transform:uppercase; padding:5px 10px; border-radius:999px; background:rgba(255,255,255,.6); color:var(--ink); }
.back-link { justify-self:start; display:inline-flex; align-items:center; gap:6px; min-height:44px; padding:0 16px 0 10px; border-radius:999px; border:0;
  background:rgba(255,255,255,.55); font-size:15px; }
.back-link:hover { background:rgba(255,255,255,.8); }
.pill.slim { min-height:40px; padding:0 16px; font-size:14px; }
.pop { position:absolute; right:0; top:calc(100% + 10px); width:min(300px, calc(100vw - 32px)); z-index:6; text-align:left;
  background:rgba(251,247,238,.97); border:1px solid var(--line); border-radius:22px; padding:18px 20px 12px; box-shadow:0 30px 60px -30px rgba(31,42,68,.5); }
.pop .p-name { font-family:var(--serif); font-size:22px; }
.pop .p-mail { color:var(--muted); font-size:14px; margin-top:2px; word-break:break-all; }
.pop .p-plan { font-size:13px; margin-top:10px; padding:6px 10px; border-radius:12px; background:var(--sage); color:var(--sage-ink); display:inline-block; }
.pop .p-acts { display:flex; justify-content:space-between; margin-top:8px; border-top:1px solid var(--line); padding-top:4px; }
.menu-layer { position:absolute; inset:0; z-index:30; display:none; }
.menu-layer.open { display:block; }
.drawer { position:absolute; left:0; width:min(340px, 88%); background:rgba(247,241,227,.98); border-radius:0 28px 28px 0; padding:16px 14px 20px;
  display:flex; flex-direction:column; gap:2px; overflow-y:auto; box-shadow:30px 0 80px -40px rgba(31,42,68,.5); animation:slideIn .3s ease both; }
@keyframes slideIn { from { transform:translateX(-24px); opacity:0; } to { transform:none; opacity:1; } }
@media (prefers-reduced-motion: reduce) { .drawer { animation:none; } }
.drawer-head { display:flex; align-items:center; justify-content:space-between; padding:2px 4px 14px; }
.d-item { display:flex; align-items:center; gap:14px; min-height:52px; padding:0 14px; border:0; border-radius:16px; background:transparent;
  font-size:16px; text-align:left; color:var(--navy); text-decoration:none; width:100%; }
.d-item:hover, .d-item[aria-current="page"] { background:#ece2cd; }
.d-item svg { color:var(--ink); flex:none; }
.drawer hr { border:0; border-top:1px solid var(--line); margin:10px 8px; }
.foot { max-width:1080px; width:100%; margin:0 auto; padding:26px 16px 30px; text-align:center; font-size:13px; color:var(--muted); }
.foot .f-lock { display:inline-flex; align-items:center; gap:8px; }
.foot .f-lock svg { width:16px; height:16px; }
.foot nav { display:flex; flex-wrap:wrap; justify-content:center; gap:4px 18px; margin:12px 0 8px; }
.foot a { color:var(--navy); text-decoration:none; min-height:32px; display:inline-flex; align-items:center; }
.foot a:hover { text-decoration:underline; text-underline-offset:3px; }
.foot .f-brand { font-family:var(--serif); font-size:18px; color:var(--navy); }
.wordmark { font-family:var(--serif); font-size:24px; }
.top-actions { display:flex; gap:8px; }
.round { width:44px; height:44px; border-radius:50%; border:0; display:grid; place-items:center;
  background:rgba(255,255,255,.55); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); }
.round:hover { background:rgba(255,255,255,.8); }
.hero { text-align:center; margin:4px 0 18px; }
.hero h1 { font-size:clamp(34px,7vw,56px); line-height:1.02; margin:10px 0 8px; }
.hero p { color:var(--ink); font-size:16px; }
.chips { display:flex; flex-wrap:wrap; gap:8px; justify-content:center; margin:16px 0 4px; }
.chip { min-height:44px; display:inline-flex; align-items:center; gap:8px; padding:6px 16px 6px 6px; border-radius:999px;
  border:1px solid rgba(31,42,68,.08); background:rgba(255,255,255,.55); font-size:15px; }
.chip .av { width:32px; height:32px; border-radius:50%; display:grid; place-items:center; font-family:var(--serif); font-size:16px; background:#f2cf3c; }
.chip:nth-child(3n+2) .av { background:#c9c3f2; } .chip:nth-child(3n+3) .av { background:#f3b9a8; }
.chip[aria-pressed="true"] { background:#fff; border-color:rgba(31,42,68,.25); box-shadow:0 4px 14px rgba(31,42,68,.08); }
.chip.add { padding:6px 16px; border-style:dashed; background:transparent; }
.badge { display:inline-flex; align-items:center; gap:6px; font-size:12px; padding:4px 10px; border-radius:999px; background:var(--sage); color:var(--sage-ink); }
.badge.locked { background:#f3e1d8; color:#8a4a36; }
.grid { display:grid; gap:16px; grid-template-columns:1fr; margin-top:18px; }
@media (min-width:880px) { .grid { grid-template-columns:1.2fr 1fr; align-items:start; } }
.card { background:rgba(255,255,255,.6); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px);
  border:1px solid rgba(255,255,255,.7); border-radius:24px; padding:22px; }
.card.cream { background:linear-gradient(160deg,#e6eee0 0%,#f6f0e2 100%); border-color:rgba(31,42,68,.06); }
.prompt h2 { font-size:clamp(28px,4.5vw,38px); line-height:1.05; margin:10px 0 12px; }
.prompt .activity { color:var(--ink); line-height:1.55; white-space:pre-line; }
.row { display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin-top:18px; }
.pill { min-height:48px; padding:0 22px; border-radius:999px; border:0; background:var(--navy); color:#fff; font-weight:500; font-size:15px;
  display:inline-flex; align-items:center; justify-content:center; gap:10px; }
.pill { transition:background-color .15s, color .15s, border-color .15s; }
/* hover goes dark navy, so text (and icons) turn white on every light pill too */
.pill:hover:not(:disabled) { background:#2b3a5e; color:#fff; border-color:transparent; }
.pill.coral:hover:not(:disabled) { background:#d65d47; }
.pill.danger:hover:not(:disabled) { background:#963a2e; }
.pill.light { background:rgba(255,255,255,.75); color:var(--navy); border:1px solid rgba(31,42,68,.12); }
.pill.sage { background:var(--sage); color:var(--navy); }
.pill.coral { background:var(--coral); }
.pill.danger { background:var(--danger); }
.pill:disabled { background:#b9bcc4; color:#f4f4f4; }
.pill.light:disabled { background:rgba(255,255,255,.45); color:#9aa0ad; }
.pill.block { width:100%; }
.link { background:none; border:0; padding:8px 4px; color:var(--navy); text-decoration:underline; text-underline-offset:3px; min-height:44px; }
.tracker + .tracker { margin-top:22px; }
.t-head { display:flex; align-items:baseline; gap:8px; flex-wrap:wrap; }
.t-num { font-family:var(--serif); font-size:40px; line-height:1; }
.t-label { color:var(--ink); }
.t-side { margin-left:auto; color:var(--ink); font-size:14px; }
.bar { position:relative; height:6px; border-radius:6px; background:var(--track); margin:14px 0 8px; }
.bar .fill { position:absolute; left:0; top:0; bottom:0; border-radius:6px; background:var(--coral); transition:width .5s ease; }
.bar .fill.sage { background:#7aa38c; }
.bar .mark { position:absolute; top:-6px; height:18px; width:2px; background:var(--navy); }
.bar .mark em { position:absolute; top:20px; left:50%; transform:translateX(-50%); white-space:nowrap; font-style:normal; font-size:11px; color:var(--ink); }
.actions { display:grid; grid-template-columns:repeat(2,1fr); gap:12px; margin-top:16px; }
@media (min-width:620px) { .actions { grid-template-columns:repeat(4,1fr); } }
.action { min-height:118px; border-radius:22px; border:1px solid rgba(255,255,255,.7); background:rgba(255,255,255,.5);
  backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; padding:14px 8px; font-size:15px; text-align:center; }
.action .well { width:52px; height:52px; border-radius:50%; background:rgba(255,255,255,.85); display:grid; place-items:center; }
.action:hover:not(:disabled) { background:rgba(255,255,255,.75); }
.action:disabled { opacity:.5; }
.book { margin-top:16px; }
.book .counter { font-size:14px; color:var(--ink); }
.notice { display:flex; gap:10px; align-items:flex-start; padding:14px 16px; border-radius:16px; background:rgba(255,255,255,.65); color:var(--ink); font-size:14px; line-height:1.5; }
.notice svg { flex:none; width:20px; height:20px; margin-top:1px; }
.center-card { max-width:520px; margin:8vh auto 0; text-align:center; }
.center-card h1 { font-size:clamp(32px,6vw,44px); line-height:1.05; margin:12px 0; }
.field { display:flex; flex-direction:column; gap:6px; margin-top:16px; text-align:left; }
.field label, .field .lbl { font-size:13px; color:var(--ink); }
.field .req { color:var(--coral); }
input[type=text], input[type=date], input[type=time], input[type=email], select, textarea {
  font:inherit; font-size:16px; color:var(--navy); background:#fdfaf3; border:1px solid var(--line); border-radius:14px; padding:12px 14px; width:100%; min-height:48px; }
textarea { min-height:120px; resize:vertical; line-height:1.5; }
.pick { font:inherit; font-size:16px; color:var(--navy); background:#fdfaf3; border:1px solid var(--line); border-radius:14px; padding:12px 14px;
  width:100%; min-height:48px; display:flex; align-items:center; justify-content:space-between; gap:10px; text-align:left; cursor:pointer; }
.pick:hover { border-color:rgba(31,42,68,.3); }
.pick:focus-visible { outline:3px solid rgba(232,112,90,.45); outline-offset:2px; }
.pick.empty span { color:var(--muted); }
.pick svg { width:20px; height:20px; flex:none; color:var(--ink); }
.pick:disabled { opacity:.6; cursor:not-allowed; }
input[type=checkbox] { accent-color:var(--navy); }
/* slim, soft scrollbars (the default ones look out of place in the rounded cards) */
.app, .sheet { scrollbar-width:thin; scrollbar-color:rgba(31,42,68,.22) transparent; }
.app::-webkit-scrollbar, .sheet::-webkit-scrollbar { width:8px; }
.app::-webkit-scrollbar-thumb, .sheet::-webkit-scrollbar-thumb { background:rgba(31,42,68,.22); border-radius:999px; border:2px solid transparent; background-clip:padding-box; }
.app::-webkit-scrollbar-track, .sheet::-webkit-scrollbar-track { background:transparent; margin:20px 0; }
.two { display:grid; grid-template-columns:1fr; gap:0 14px; }
@media (min-width:560px) { .two { grid-template-columns:1fr 1fr; } }
.loading { display:grid; place-items:center; height:100%; min-height:max(560px, 85vh); padding:24px 16px; text-align:center; color:var(--ink); font-size:17px; }
.spinner { width:48px; height:48px; border-radius:50%; border:4px solid rgba(31,42,68,.15); border-top-color:var(--navy); animation:spin 1s linear infinite; margin:0 auto 14px; }
@keyframes spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration:3s; } .bar .fill { transition:none; } }
/* modal layer */
.layer { position:absolute; inset:0; display:none; z-index:20; }
.layer.open { display:block; }
.backdrop { position:absolute; inset:0; background:rgba(31,42,68,.35); }
.sheet { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(640px, calc(100% - 24px)); max-height:calc(100% - 24px);
  overflow-y:auto; background:var(--cream); border-radius:28px; padding:28px 22px 22px; box-shadow:0 20px 60px rgba(31,42,68,.25); }
.sheet.narrow { width:min(460px, calc(100% - 24px)); }
.sheet h2 { font-size:clamp(28px,5vw,40px); line-height:1.02; margin:8px 40px 4px 0; }
.sheet .x { position:absolute; right:14px; top:14px; width:44px; height:44px; border:0; background:transparent; border-radius:50%; display:grid; place-items:center; }
.sheet .x:hover { background:rgba(31,42,68,.06); }
.drop { margin-top:16px; border:1.5px dashed #c9bfa8; border-radius:18px; padding:18px; background:rgba(255,255,255,.35); }
.drop h3 { font-size:20px; }
.drop .row { margin-top:12px; }
.files { list-style:none; margin:12px 0 0; padding:0; display:flex; flex-direction:column; gap:8px; }
.file { display:flex; align-items:center; gap:12px; padding:8px; border-radius:14px; background:#fdfaf3; border:1px solid var(--line); }
.file .th { width:48px; height:48px; border-radius:10px; flex:none; background:var(--sage) center/cover no-repeat; display:grid; place-items:center; }
.file .meta { flex:1; min-width:0; font-size:14px; }
.file .meta b { font-weight:500; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.file .meta span { color:var(--muted); font-size:12px; }
.file .meta .err { color:var(--danger); }
.file .prog { height:4px; border-radius:4px; background:var(--track); margin-top:6px; overflow:hidden; }
.file .prog i { display:block; height:100%; background:var(--coral); width:0; transition:width .2s; }
.file .rm { width:40px; height:40px; border:0; background:transparent; border-radius:50%; display:grid; place-items:center; }
.form-error { margin-top:14px; color:var(--danger); font-size:14px; }
.alert { display:flex; gap:12px; align-items:flex-start; margin-top:16px; padding:14px 16px; border-radius:16px; text-align:left;
  background:#fbeae5; border:1px solid rgba(180,73,58,.22); color:#7a2f24; font-size:14px; line-height:1.5; }
.alert svg { flex:none; width:22px; height:22px; margin-top:1px; stroke-width:2; }
.alert b { display:block; font-weight:600; margin-bottom:2px; }
.alert ul { margin:6px 0 0 18px; padding:0; }
.alert.info { background:#e7efe1; border-color:rgba(79,122,99,.25); color:#36574a; }
.alert li small { opacity:.8; }
.form-error .alert { margin-top:0; }
.foot { margin-top:10px; text-align:center; font-size:12px; color:var(--muted); }
.recorder { margin-top:12px; padding:16px; border-radius:16px; background:#fff; text-align:center; }
.rec-btn { width:72px; height:72px; border-radius:50%; border:0; background:var(--coral); color:#fff; display:grid; place-items:center; margin:8px auto; }
.rec-btn.on { background:var(--navy); }
.rec-btn svg { width:30px; height:30px; }
.rec-time { font-family:var(--serif); font-size:28px; }
.success { text-align:center; padding:12px 0; }
.success h2 { margin:10px 0; }
/* memories */
.mem-head { display:flex; align-items:center; gap:10px; margin-bottom:6px; }
.page-title { font-size:clamp(30px,6vw,44px); line-height:1.05; margin:0 0 8px; }
.tabs { display:flex; gap:6px; overflow-x:auto; padding:2px; margin:14px 0; }
.tab { min-height:40px; padding:0 16px; border-radius:999px; border:1px solid rgba(31,42,68,.1); background:rgba(255,255,255,.5); white-space:nowrap; }
.tab[aria-selected="true"] { background:var(--navy); color:#fff; }
.memory { margin-top:14px; }
.memory .when { font-size:13px; color:var(--muted); }
.memory h3 { font-size:22px; margin:4px 0 8px; }
.memory .story { white-space:pre-line; line-height:1.55; color:var(--ink); }
.tiles { display:grid; grid-template-columns:repeat(auto-fill,minmax(104px,1fr)); gap:8px; margin-top:12px; }
.tile { position:relative; width:100%; aspect-ratio:1; border-radius:14px; overflow:hidden; background:var(--sage) center/cover no-repeat; border:0; padding:0; display:grid; place-items:center; }
.tile .dur { position:absolute; left:6px; bottom:6px; font-size:11px; background:rgba(31,42,68,.7); color:#fff; padding:2px 6px; border-radius:8px; }
.tile-wrap { position:relative; }
.tile-wrap .del { position:absolute; right:4px; top:4px; width:34px; height:34px; border-radius:50%; border:0; background:rgba(255,255,255,.9); display:grid; place-items:center; }
.tile-wrap .del svg { width:18px; height:18px; }
.viewer img, .viewer video { width:100%; max-height:70vh; object-fit:contain; border-radius:16px; background:#000; }
.viewer audio { width:100%; margin-top:12px; }
.toast { position:absolute; left:50%; top:14px; transform:translate(-50%,-20px); opacity:0; pointer-events:none; z-index:40;
  background:var(--navy); color:#fff; padding:12px 18px; border-radius:999px; font-size:14px; transition:all .25s; max-width:calc(100% - 32px); text-align:center; }
.toast.show { opacity:1; transform:translate(-50%,0); }
.checks { list-style:none; padding:0; margin:12px 0 0; }
.checks li { display:flex; gap:10px; align-items:center; padding:10px 0; border-bottom:1px solid var(--line); font-size:14px; }
.dot { width:10px; height:10px; border-radius:50%; background:#c2c2c2; flex:none; }
.dot.ok { background:#5d9a72; } .dot.bad { background:var(--coral); }
.fold { margin-top:12px; border:1px solid var(--line); border-radius:12px; padding:0 14px; }
.fold summary { display:flex; gap:10px; align-items:center; padding:12px 0; cursor:pointer; font-size:14px; font-weight:600; list-style:none; }
.fold summary::-webkit-details-marker { display:none; }
.fold summary::after { content:'Show'; margin-left:auto; font-weight:400; font-size:12px; opacity:.6; }
.fold[open] summary::after { content:'Hide'; }
.fold .checks { margin-top:0; } .fold .checks li:last-child { border-bottom:0; }
.fold code { word-break:break-all; }
code { font-size:13px; background:rgba(31,42,68,.06); padding:2px 6px; border-radius:6px; word-break:break-all; }
`;

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function localISO(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function niceDate(iso) {
        if (!iso) return '';
        const d = new Date(String(iso).length === 10 ? iso + 'T12:00:00' : iso);
        return isNaN(d) ? '' : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    }
    function minutes(sec) {
        const m = Math.floor(sec / 60);
        const s = Math.round(sec % 60);
        return m + ':' + String(s).padStart(2, '0');
    }
    // File picker filter. On computers "image/*" often hides iPhone .heic/.heif photos, so they are
    // listed by name too. Not on iPhone/iPad: there Safari turns HEIC into JPEG itself when only
    // "image/*" is asked for, and naming .heic could make it hand over the HEIC original instead.
    const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const FILE_ACCEPT = 'image/*,video/*,audio/*' + (IS_IOS ? '' : ',.heic,.heif,.HEIC,.HEIF');

    function kindOf(file) {
        const t = file.type || '';
        if (t.startsWith('image/')) return 'photo';
        if (t.startsWith('video/')) return 'video';
        if (t.startsWith('audio/')) return 'voice';
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        if (['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif'].includes(ext)) return 'photo';
        if (['mp4', 'mov', 'm4v', 'webm', '3gp'].includes(ext)) return 'video';
        if (['m4a', 'mp3', 'wav', 'aac', 'ogg', 'opus'].includes(ext)) return 'voice';
        return null;
    }
    function extOf(file, kind) {
        const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (ext && ext !== file.name.toLowerCase()) return ext.slice(0, 5);
        return kind === 'photo' ? 'jpg' : kind === 'video' ? 'mp4' : 'm4a';
    }
    function mediaDuration(file, kind) {
        return new Promise(resolve => {
            const el = document.createElement(kind === 'video' ? 'video' : 'audio');
            const url = URL.createObjectURL(file);
            let done = false;
            const finish = value => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(value); };
            el.preload = 'metadata';
            el.muted = true;
            el.onloadedmetadata = () => finish(Number.isFinite(el.duration) ? el.duration : null);
            el.onerror = () => finish(null);
            setTimeout(() => finish(null), 8000);
            el.src = url;
        });
    }
    function drawThumb(source, w, h) {
        const max = 320;
        const scale = Math.min(1, max / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.7);
    }
    function photoThumb(file) {
        return new Promise(resolve => {
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                let out = '';
                try { out = drawThumb(img, img.naturalWidth, img.naturalHeight); } catch (e) { out = ''; }
                URL.revokeObjectURL(url);
                resolve(out);
            };
            img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
            img.src = url;
        });
    }
    function videoThumb(file) {
        return new Promise(resolve => {
            const v = document.createElement('video');
            const url = URL.createObjectURL(file);
            let done = false;
            const finish = value => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(value); };
            v.muted = true;
            v.playsInline = true;
            v.preload = 'auto';
            v.onloadeddata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); } catch (e) { finish(''); } };
            v.onseeked = () => { try { finish(drawThumb(v, v.videoWidth, v.videoHeight)); } catch (e) { finish(''); } };
            v.onerror = () => finish('');
            setTimeout(() => finish(''), 8000);
            v.src = url;
        });
    }
    function greeting() {
        const h = new Date().getHours();
        return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    }
    function storageGet(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
    function storageSet(key, value) { try { window.localStorage.setItem(key, value); } catch (e) { /* ignore */ } }

    // ---------- date & hour picker ----------
    // Replaces native <input type="date|time">: they look out of place and can't be opened reliably
    // from inside a custom element on iOS Safari (same fix as safetrio). The popup lives in its own
    // body-level shadow root so Wix containers can't clip it. Dates are 'YYYY-MM-DD', hours 'HH:00'.
    // Each field is a hidden <input> (holds the value, fires "change") plus a button showing it.
    const Picker = (function () {
        const pad = n => String(n).padStart(2, '0');
        const toISO = (y, m, d) => y + '-' + pad(m + 1) + '-' + pad(d);
        const parseISO = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
        const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
        const CHEV_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
        const CHEV_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>';
        const X_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        const YEARS_PER_PAGE = 12;

        const CSS = `
*, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
button { font:inherit; color:inherit; background:none; border:0; cursor:pointer; -webkit-tap-highlight-color:transparent;
  touch-action:manipulation; -webkit-appearance:none; appearance:none; }
button:focus-visible { outline:3px solid rgba(232,112,90,.45); outline-offset:2px; }
svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round; }
.bd { position:absolute; inset:0; background:transparent; }
.bd.dim { background:rgba(31,42,68,.4); }
.panel { position:absolute; width:320px; max-width:calc(100vw - 16px); background:#fbf7ee; color:#1f2a44; border-radius:24px;
  padding:16px; border:1px solid #e3dccb; box-shadow:0 24px 60px rgba(31,42,68,.25);
  font-family:'DM Sans', Arial, Helvetica, sans-serif; -webkit-user-select:none; user-select:none; }
.panel.hour { width:240px; }
.panel.sheet { left:0; right:0; bottom:0; top:auto; width:auto; max-width:none; border-radius:24px 24px 0 0;
  padding:14px 18px calc(20px + env(safe-area-inset-bottom, 0px)); animation:up .22s ease; }
@keyframes up { from { transform:translateY(100%); } to { transform:translateY(0); } }
@media (prefers-reduced-motion: reduce) { .panel.sheet { animation:none; } }
.top { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:12px; }
.title { font-family:'DM Serif Display', Georgia, serif; font-size:22px; line-height:1.1; padding:6px 10px; border-radius:12px; }
button.title:hover { background:rgba(31,42,68,.06); }
.title small { font-family:'DM Sans', Arial, sans-serif; font-size:12px; color:#6b7590; margin-left:4px; }
.nav, .x { width:40px; height:40px; border-radius:50%; border:1px solid rgba(31,42,68,.12); background:rgba(255,255,255,.75);
  display:flex; align-items:center; justify-content:center; flex:none; }
.nav:hover:not(:disabled), .x:hover { background:#fff; }
.nav:disabled { opacity:.3; cursor:not-allowed; }
.grid { display:grid; grid-template-columns:repeat(7, 1fr); row-gap:2px; }
.dow { text-align:center; font-size:11px; font-weight:600; letter-spacing:.8px; color:#6b7590; padding:2px 0 8px; text-transform:uppercase; }
.c { height:40px; border-radius:999px; font-size:14px; text-align:center; }
.sheet .c { height:46px; font-size:16px; }
.c.e { cursor:default; }
.c:hover:not(:disabled):not(.sel) { background:#dde6d6; }
.c.today { box-shadow:inset 0 0 0 1.5px #e8705a; }
.c.sel { background:#1f2a44; color:#fff; }
.c:disabled { color:#c9c3b5; cursor:not-allowed; }
.years { display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; }
.y { height:48px; border-radius:999px; font-size:15px; background:rgba(255,255,255,.6); border:1px solid rgba(31,42,68,.08); }
.y:hover:not(:disabled):not(.sel) { background:#dde6d6; }
.y.sel { background:#1f2a44; color:#fff; }
.y:disabled { color:#c9c3b5; cursor:not-allowed; }
.foot { display:flex; justify-content:space-between; gap:8px; margin-top:12px; }
.lnk { min-height:40px; padding:0 14px; border-radius:999px; font-size:14px; color:#1f2a44; text-decoration:underline; text-underline-offset:3px; }
.lnk:hover { background:rgba(31,42,68,.06); }
.list { max-height:280px; overflow-y:auto; -webkit-overflow-scrolling:touch; display:flex; flex-direction:column; gap:4px; padding:2px; }
.sheet .list { max-height:46vh; }
.t { min-height:46px; border-radius:999px; font-size:15px; text-align:center; flex:none; }
.t:hover:not(.sel) { background:#dde6d6; }
.t.sel { background:#1f2a44; color:#fff; }
.panel.list-panel { width:320px; }
.opt { min-height:46px; border-radius:14px; font-size:15px; text-align:left; padding:10px 14px; flex:none; line-height:1.3; }
.opt:hover:not(.sel):not(:disabled) { background:#dde6d6; }
.opt.sel { background:#1f2a44; color:#fff; }
.opt:disabled { color:#c9c3b5; cursor:not-allowed; }
.grp { font-size:11px; font-weight:600; letter-spacing:1.6px; text-transform:uppercase; color:#e8705a; padding:12px 14px 4px; flex:none; }
.list { scrollbar-width:thin; scrollbar-color:rgba(31,42,68,.22) transparent; }
.list::-webkit-scrollbar { width:8px; }
.list::-webkit-scrollbar-thumb { background:rgba(31,42,68,.22); border-radius:999px; border:2px solid transparent; background-clip:padding-box; }
.list::-webkit-scrollbar-track { background:transparent; }
`;

        let host = null, root = null, bd = null, panel = null, st = null;

        function ensure() {
            if (host) return;
            host = document.createElement('div');
            host.setAttribute('data-heyday-picker', '');
            host.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;display:none;';
            root = host.attachShadow({ mode: 'open' });
            root.innerHTML = '<style>' + CSS + '</style><div class="bd"></div><div class="panel" role="dialog" aria-modal="true"></div>';
            document.body.appendChild(host);
            bd = root.querySelector('.bd');
            panel = root.querySelector('.panel');
            bd.addEventListener('click', close);
            panel.addEventListener('click', onClick);
            panel.addEventListener('keydown', onKey);
            document.addEventListener('keydown', e => { if (st && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } }, true);
            window.addEventListener('resize', () => { if (st) position(); });
        }

        function close() {
            if (!st) return;
            const a = st.anchor;
            st = null;
            host.style.display = 'none';
            panel.innerHTML = '';
            if (a && a.focus) { try { a.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        }

        function today() { return localISO(new Date()); }

        function monthAllowed(y, m) {
            const mx = parseISO(st.max);
            return !mx || y < mx.y || (y === mx.y && m <= mx.m);
        }

        function renderDays() {
            const lead = (new Date(st.vy, st.vm, 1).getDay() + 6) % 7; // Monday first
            const dim = new Date(st.vy, st.vm + 1, 0).getDate();
            const t = today();
            let cells = DOW.map(d => '<div class="dow">' + d + '</div>').join('');
            for (let i = 0; i < lead; i++) cells += '<span class="c e"></span>';
            for (let d = 1; d <= dim; d++) {
                const iso = toISO(st.vy, st.vm, d);
                const cls = 'c' + (iso === st.value ? ' sel' : '') + (iso === t ? ' today' : '');
                const off = st.max && iso > st.max;
                cells += '<button type="button" class="' + cls + '" data-act="day" data-v="' + iso + '" aria-label="' + d + ' ' + FULL_MONTHS[st.vm] + ' ' + st.vy + '"' +
                    (iso === st.value ? ' aria-pressed="true"' : '') + (off ? ' disabled' : '') + '>' + d + '</button>';
            }
            // Always 6 rows, so the calendar keeps the same height from month to month (it used to jump).
            for (let i = lead + dim; i < 42; i++) cells += '<span class="c e"></span>';
            const nextM = st.vm === 11 ? [st.vy + 1, 0] : [st.vy, st.vm + 1];
            const foot = (st.clearable ? '<button type="button" class="lnk" data-act="clear">Clear</button>' : '<span></span>') +
                (!st.max || t <= st.max ? '<button type="button" class="lnk" data-act="day" data-v="' + t + '">Today</button>' : '');
            panel.innerHTML =
                '<div class="top"><button type="button" class="nav" data-act="prev" aria-label="Previous month">' + CHEV_L + '</button>' +
                '<button type="button" class="title" data-act="years" aria-label="Choose a year">' + FULL_MONTHS[st.vm] + ' ' + st.vy + '<small>▾</small></button>' +
                '<button type="button" class="nav" data-act="next" aria-label="Next month"' + (monthAllowed(nextM[0], nextM[1]) ? '' : ' disabled') + '>' + CHEV_R + '</button></div>' +
                '<div class="grid">' + cells + '</div><div class="foot">' + foot + '</div>';
        }

        function renderYears() {
            const mx = parseISO(st.max);
            const maxY = mx ? mx.y : 9999;
            const start = st.yStart;
            let cells = '';
            for (let y = start; y < start + YEARS_PER_PAGE; y++) {
                cells += '<button type="button" class="y' + (y === st.vy ? ' sel' : '') + '" data-act="year" data-v="' + y + '"' + (y > maxY ? ' disabled' : '') + '>' + y + '</button>';
            }
            panel.innerHTML =
                '<div class="top"><button type="button" class="nav" data-act="yprev" aria-label="Earlier years">' + CHEV_L + '</button>' +
                '<div class="title">' + start + ' – ' + (start + YEARS_PER_PAGE - 1) + '</div>' +
                '<button type="button" class="nav" data-act="ynext" aria-label="Later years"' + (start + YEARS_PER_PAGE > maxY ? ' disabled' : '') + '>' + CHEV_R + '</button></div>' +
                '<div class="years">' + cells + '</div>';
        }

        function hourLabel(h) { return (h % 12 || 12) + ':00 ' + (h < 12 ? 'am' : 'pm'); }

        function renderHours() {
            const hours = [];
            for (let h = 6; h <= 22; h++) hours.push(h);
            const cur = parseInt(String(st.value).slice(0, 2), 10);
            if (Number.isFinite(cur) && hours.indexOf(cur) < 0) { hours.push(cur); hours.sort((a, b) => a - b); }
            panel.innerHTML =
                '<div class="top"><div class="title">Pick a time</div><button type="button" class="x" data-act="close" aria-label="Close">' + X_ICON + '</button></div>' +
                '<div class="list">' + hours.map(h => '<button type="button" class="t' + (h === cur ? ' sel' : '') + '" data-act="hour" data-v="' + pad(h) + ':00"' +
                    (h === cur ? ' aria-pressed="true"' : '') + '>' + hourLabel(h) + '</button>').join('') + '</div>';
        }

        function renderList() {
            const rows = st.items.map(it => it.group !== undefined
                ? '<div class="grp" role="presentation">' + esc(it.group) + '</div>'
                : '<button type="button" class="opt' + (it.value === st.value ? ' sel' : '') + '" data-act="opt" data-v="' + esc(it.value) + '"' +
                  (it.value === st.value ? ' aria-pressed="true"' : '') + (it.disabled ? ' disabled' : '') + '>' + esc(it.label) + '</button>').join('');
            panel.innerHTML =
                '<div class="top"><div class="title">' + esc(st.title || 'Choose') + '</div><button type="button" class="x" data-act="close" aria-label="Close">' + X_ICON + '</button></div>' +
                '<div class="list">' + rows + '</div>';
        }

        // Arrow keys move between the options of a list / hour panel.
        function onKey(e) {
            if (!st || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
            const items = Array.from(panel.querySelectorAll('.list button:not(:disabled)'));
            if (!items.length) return;
            e.preventDefault();
            const i = items.indexOf(root.activeElement);
            const next = items[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), items.length - 1)] || items[0];
            next.focus();
        }

        function focusFirst() {
            const el = panel.querySelector('.sel:not(:disabled)') || panel.querySelector('.today:not(:disabled)') || panel.querySelector('button:not(:disabled)');
            if (el) { try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        }

        function pick(value) {
            const cb = st.onSelect;
            close();
            cb(value);
        }

        function onClick(e) {
            const b = e.target.closest('[data-act]');
            if (!b || !st || b.disabled) return;
            const act = b.getAttribute('data-act');
            const v = b.getAttribute('data-v');
            if (act === 'close') return close();
            if (act === 'prev' || act === 'next') {
                st.vm += act === 'next' ? 1 : -1;
                if (st.vm < 0) { st.vm = 11; st.vy--; }
                if (st.vm > 11) { st.vm = 0; st.vy++; }
                renderDays(); return; // same size, same place: no re-positioning while flicking months
            }
            if (act === 'years') {
                st.yStart = st.vy - (YEARS_PER_PAGE - 3);
                renderYears(); position(); focusFirst(); return;
            }
            if (act === 'yprev' || act === 'ynext') {
                st.yStart += act === 'ynext' ? YEARS_PER_PAGE : -YEARS_PER_PAGE;
                renderYears(); position(); return;
            }
            if (act === 'year') {
                st.vy = +v;
                if (!monthAllowed(st.vy, st.vm)) st.vm = parseISO(st.max).m;
                renderDays(); position(); focusFirst(); return;
            }
            if (act === 'day' || act === 'hour' || act === 'opt') return pick(v);
            if (act === 'clear') return pick('');
        }

        function position() {
            const vw = window.innerWidth, vh = window.innerHeight;
            const sheet = vw < 640;
            panel.classList.toggle('sheet', sheet);
            bd.classList.toggle('dim', sheet);
            const r = st.anchor.getBoundingClientRect();
            panel.style.width = !sheet && st.kind === 'list' ? Math.min(Math.max(r.width, 260), vw - 16) + 'px' : '';
            if (sheet) { panel.style.left = panel.style.top = ''; return; }
            const w = panel.offsetWidth, h = panel.offsetHeight;
            const left = Math.min(Math.max(8, r.left), vw - w - 8);
            let top = r.bottom + 6;
            if (top + h > vh - 8) top = (r.top - h - 6 >= 8) ? r.top - h - 6 : Math.max(8, vh - h - 8);
            panel.style.left = left + 'px';
            panel.style.top = top + 'px';
        }

        // opts: { kind: 'date'|'hour'|'list', anchor, value, max (date), clearable (date),
        //         title + items [{ group } | { value, label, disabled }] (list), onSelect(value) }
        function open(opts) {
            ensure();
            if (st) close();
            st = { kind: opts.kind, anchor: opts.anchor, onSelect: opts.onSelect, value: opts.value || '', max: opts.max || '', clearable: Boolean(opts.clearable),
                title: opts.title || '', items: opts.items || [] };
            panel.classList.toggle('hour', opts.kind === 'hour');
            panel.classList.toggle('list-panel', opts.kind === 'list');
            panel.setAttribute('aria-label', opts.kind === 'hour' ? 'Pick a time' : opts.kind === 'list' ? (st.title || 'Choose') : 'Pick a date');
            if (opts.kind === 'list') {
                renderList();
            } else if (opts.kind === 'date') {
                const base = parseISO(st.value) || parseISO(st.max && st.max < today() ? st.max : today());
                st.vy = base.y; st.vm = base.m;
                renderDays();
            } else {
                renderHours();
            }
            host.style.display = 'block';
            position();
            if (opts.kind === 'hour' || opts.kind === 'list') {
                const list = panel.querySelector('.list');
                const sel = list && list.querySelector('.sel');
                if (sel) list.scrollTop = sel.offsetTop - list.clientHeight / 2 + sel.offsetHeight / 2;
            }
            focusFirst();
        }

        return { open, close, hourLabel };
    })();

    // HTML for a picker field. kind: 'date' | 'hour'. opts: { label, value, max, clearable, placeholder, required }
    function pickerField(kind, id, opts = {}) {
        const value = opts.value || '';
        const text = pickerText(kind, value, opts.placeholder);
        return '<div class="field"><span class="lbl" id="' + id + '-lbl">' + opts.label + '</span>' +
            '<input type="hidden" id="' + id + '" value="' + esc(value) + '">' +
            '<button type="button" class="pick' + (value ? '' : ' empty') + '" data-pick="' + kind + '" data-for="' + id + '"' +
            (opts.max ? ' data-max="' + esc(opts.max) + '"' : '') + (opts.clearable ? ' data-clearable="1"' : '') +
            ' data-placeholder="' + esc(opts.placeholder || '') + '" aria-haspopup="dialog" aria-labelledby="' + id + '-lbl ' + id + '-val">' +
            '<span id="' + id + '-val">' + esc(text) + '</span>' + (kind === 'hour' ? ICON.clock : ICON.calendar) + '</button></div>';
    }
    function pickerText(kind, value, placeholder) {
        if (!value) return placeholder || (kind === 'hour' ? 'Choose a time' : 'Choose a date');
        return kind === 'hour' ? Picker.hourLabel(parseInt(value.slice(0, 2), 10)) : niceDate(value);
    }
    // Sets a picker field's value from code (updates the button text, fires "change").
    function setPickerValue(input, value) {
        if (!input) return;
        input.value = value || '';
        const btn = input.parentNode && input.parentNode.querySelector('[data-pick]');
        if (btn) {
            btn.classList.toggle('empty', !value);
            const span = btn.querySelector('span');
            if (span) span.textContent = pickerText(btn.getAttribute('data-pick'), input.value, btn.getAttribute('data-placeholder'));
        }
        input.dispatchEvent(new Event('change'));
    }
    // Wires every picker button inside scope (call after rendering HTML that uses pickerField).
    function wirePickers(scope) {
        scope.querySelectorAll('[data-pick]').forEach(btn => {
            btn.addEventListener('click', () => {
                const input = scope.querySelector('#' + btn.getAttribute('data-for'));
                if (!input) return;
                Picker.open({
                    kind: btn.getAttribute('data-pick'),
                    anchor: btn,
                    value: input.value,
                    max: btn.getAttribute('data-max') || '',
                    clearable: btn.hasAttribute('data-clearable'),
                    onSelect: v => setPickerValue(input, v)
                });
            });
        });
    }

    // Swaps each native <select> in scope for a styled button + Heyday list popup. The <select> stays
    // (hidden) as the source of truth, so existing code keeps reading .value and listening for "change".
    function enhanceSelects(scope) {
        scope.querySelectorAll('select:not([data-enhanced])').forEach(sel => {
            sel.setAttribute('data-enhanced', '1');
            sel.hidden = true;
            const lbl = sel.id ? scope.querySelector('label[for="' + sel.id + '"]') : null;
            const title = lbl ? lbl.textContent.replace('*', '').trim() : '';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pick';
            btn.setAttribute('aria-haspopup', 'dialog');
            btn.innerHTML = '<span></span>' + ICON.chevron;
            sel.insertAdjacentElement('afterend', btn);
            if (lbl) lbl.addEventListener('click', e => { e.preventDefault(); btn.focus(); });
            const refresh = () => {
                const o = sel.options[sel.selectedIndex];
                const text = o ? o.textContent : 'Choose…';
                btn.querySelector('span').textContent = text;
                btn.classList.toggle('empty', !sel.value);
                btn.disabled = sel.disabled;
                btn.setAttribute('aria-label', (title ? title + ': ' : '') + text);
            };
            refresh();
            sel.addEventListener('change', refresh);
            btn.addEventListener('click', () => {
                if (sel.disabled) return;
                const items = [];
                Array.from(sel.children).forEach(node => {
                    if (node.tagName === 'OPTGROUP') {
                        items.push({ group: node.label });
                        Array.from(node.children).forEach(o => items.push({ value: o.value, label: o.textContent, disabled: o.disabled }));
                    } else if (node.tagName === 'OPTION') {
                        items.push({ value: node.value, label: node.textContent, disabled: node.disabled });
                    }
                });
                Picker.open({
                    kind: 'list', anchor: btn, title, items, value: sel.value,
                    onSelect: v => {
                        if (sel.value !== v) { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); }
                        refresh();
                    }
                });
            });
        });
    }

    class HeydayPortal extends HTMLElement {
        static get observedAttributes() { return ['session', 'rpc-result', 'mode']; }

        constructor() {
            super();
            this.root = this.attachShadow({ mode: 'open' });
            this.pending = new Map();
            this.seq = 0;
            this.data = null;
            this.childId = null;
            this.view = 'home';
            this.mem = null;
            this.form = null;
            this.rec = null;
        }

        connectedCallback() {
            if (!document.querySelector('link[data-heyday-fonts]')) {
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = FONT_HREF;
                link.setAttribute('data-heyday-fonts', '');
                document.head.appendChild(link);
            }
            if (this.$app) return;
            this.root.innerHTML = '<style>' + CSS + '</style><div class="shell"><div class="app" id="app"></div>' +
                '<div class="layer" id="layer"></div><div class="menu-layer" id="menu"></div><div class="toast" id="toast" role="status" aria-live="polite"></div></div>';
            this.$app = this.root.getElementById('app');
            this.$layer = this.root.getElementById('layer');
            this.$menu = this.root.getElementById('menu');
            this.$toast = this.root.getElementById('toast');
            this.root.addEventListener('keydown', e => {
                if (e.key === 'Escape' && this.$menu.classList.contains('open')) { this.closeMenu(); return; }
                if (e.key === 'Escape' && this.closePop()) return;
                if (e.key === 'Escape' && this.$layer.classList.contains('open')) this.closeModal();
                if (e.key === 'Tab' && this.$layer.classList.contains('open')) this.trapFocus(e);
            });
            this.root.addEventListener('click', e => {
                const pop = this.root.querySelector('.pop');
                if (pop && !e.composedPath().some(n => n === pop || (n.getAttribute && n.getAttribute('data-chrome') === 'profile'))) this.closePop();
            });
            this.renderLoading('Opening your little corner…');
            const session = this.getAttribute('session');
            if (session) this.onSession(session);
        }

        attributeChangedCallback(name, oldValue, value) {
            if (name === 'rpc-result' && value) {
                let msg = null;
                try { msg = JSON.parse(value); } catch (e) { return; }
                const waiting = msg && this.pending.get(msg.id);
                if (waiting) {
                    this.pending.delete(msg.id);
                    clearTimeout(waiting.timer);
                    waiting.resolve(msg.reply || { ok: false, message: 'No answer from the server.' });
                }
            }
            if (name === 'session' && value && this.$app) this.onSession(value);
        }

        onSession(value) {
            if (value === 'visitor') return this.renderVisitor();
            if (this.getAttribute('mode') === 'admin') return this.loadAdmin();
            return this.load();
        }

        call(method, ...args) {
            return new Promise(resolve => {
                const id = (++this.seq) + '-' + Date.now();
                const timer = setTimeout(() => {
                    this.pending.delete(id);
                    resolve({ ok: false, code: 'TIMEOUT', message: 'This is taking longer than expected. Please check your connection and try again.' });
                }, 90000);
                this.pending.set(id, { resolve, timer });
                this.dispatchEvent(new CustomEvent('rpc', { detail: { id, method, args } }));
            });
        }

        toast(message) {
            this.$toast.textContent = message;
            this.$toast.classList.add('show');
            clearTimeout(this.toastTimer);
            this.toastTimer = setTimeout(() => this.$toast.classList.remove('show'), 3200);
        }

        // ---------- loading & simple screens ----------

        renderLoading(text) {
            this.$app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>' + esc(text) + '</p></div></div>';
        }

        renderVisitor() {
            this.$app.innerHTML = '<div class="wrap"><div class="card center-card"><p class="eyebrow">Heyday members</p>' +
                '<h1>Welcome to your little corner of memories</h1><p class="muted">Log in with the e-mail you used to buy your Heyday package.</p>' +
                '<div class="row" style="justify-content:center"><button class="pill" data-act="login">Log in</button></div></div></div>';
            this.decorate('plain');
            this.bind(this.$app, { login: () => this.dispatchEvent(new CustomEvent('login', { detail: {} })) });
        }

        renderError(message) {
            this.$app.innerHTML = '<div class="wrap"><div class="card center-card"><h1>Something went wrong</h1><p class="muted">' + esc(message) +
                '</p><div class="row" style="justify-content:center"><button class="pill" data-act="retry">Try again</button></div></div></div>';
            this.decorate(this.getAttribute('mode') === 'admin' ? 'admin' : 'plain');
            this.bind(this.$app, { retry: () => (this.getAttribute('mode') === 'admin' ? this.loadAdmin() : this.load()) });
        }

        bind(scope, handlers) {
            scope.querySelectorAll('[data-act]').forEach(el => {
                const fn = handlers[el.getAttribute('data-act')];
                if (fn) el.addEventListener('click', e => fn(e, el));
            });
        }

        // ---------- data ----------

        async load() {
            this.renderLoading('Opening your little corner…');
            let tz = 'Pacific/Auckland';
            try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) { /* default */ }
            const r = await this.call('getPortal', { timezone: tz, localDate: localISO(new Date()) });
            if (!r.ok) {
                if (r.code === 'NOT_LOGGED_IN') return this.renderVisitor();
                return this.renderError(r.message);
            }
            this.data = r.data;
            if (this.data.state === 'no-family') return this.renderNoFamily();
            if (this.data.state === 'needs-setup') return this.renderSetup();
            const remembered = storageGet('heyday-child');
            const ids = this.data.children.map(c => c._id);
            this.childId = ids.includes(this.childId) ? this.childId : ids.includes(remembered) ? remembered : ids[0];
            this.view = 'home';
            this.render();
        }

        child(id) {
            return this.data.children.find(c => c._id === (id || this.childId));
        }

        updateChild(summary) {
            if (!summary) return;
            const i = this.data.children.findIndex(c => c._id === summary._id);
            if (i >= 0) this.data.children[i] = summary;
        }

        isLocked(child) {
            return (child.status || STATUS.COLLECTING) !== STATUS.COLLECTING;
        }

        renderNoFamily() {
            const email = this.data.member && this.data.member.email;
            this.$app.innerHTML = '<div class="wrap"><div class="card center-card"><p class="eyebrow">Heyday members</p><h1>We couldn\'t find your Heyday package</h1>' +
                '<p class="muted">We couldn\'t find a purchase for <b>' + esc(email) + '</b>. If you bought your package with a different e-mail, log in with that one. ' +
                'If your order was placed in the last few minutes, wait a moment and try again, or contact the Heyday team.</p>' +
                '<div class="row" style="justify-content:center"><button class="pill" data-act="retry">Try again</button></div></div></div>';
            this.decorate('plain');
            this.bind(this.$app, { retry: () => this.load() });
        }

        renderSetup() {
            const fam = this.data.family;
            const needsChild = !this.data.children.length;
            this.$app.innerHTML = '<div class="wrap"><form class="card center-card" id="setup" novalidate><p class="eyebrow">Welcome to Heyday</p>' +
                '<h1>Let\'s set up your little corner</h1><p class="muted">This only takes a moment.</p>' +
                '<div class="field"><label for="fn">Family name <span class="req">*</span></label><input type="text" id="fn" maxlength="40" autocomplete="family-name" value="' + esc(fam.familyName) + '" placeholder="e.g. Harrison"></div>' +
                (needsChild
                    ? '<div class="field"><label for="cn">Your child\'s first name <span class="req">*</span></label><input type="text" id="cn" maxlength="30" placeholder="e.g. Emmy"></div>' +
                      pickerField('date', 'cb', { label: 'Birthday (optional)', max: localISO(new Date()), clearable: true }) +
                      this.packageField('pk')
                    : '') +
                '<p class="form-error" id="err" role="alert"></p><div class="row"><button class="pill block" type="submit">Open my portal</button></div></form></div>';
            this.decorate('plain');
            const form = this.root.getElementById('setup');
            wirePickers(form);
            enhanceSelects(form);
            form.addEventListener('submit', async e => {
                e.preventDefault();
                const familyName = form.querySelector('#fn').value.trim();
                const childName = needsChild ? form.querySelector('#cn').value.trim() : '';
                const err = form.querySelector('#err');
                const pk = form.querySelector('#pk');
                const packageType = pk ? pk.value : '';
                if (!familyName || (needsChild && !childName) || (pk && !packageType)) { err.textContent = 'Please fill in the required fields.'; return; }
                const btn = form.querySelector('button[type=submit]');
                btn.disabled = true;
                btn.textContent = 'Setting up…';
                const r = await this.call('setupFamily', { familyName, childName, birthday: needsChild ? form.querySelector('#cb').value : '', packageType });
                if (!r.ok) { err.textContent = r.message; btn.disabled = false; btn.textContent = 'Open my portal'; return; }
                this.load();
            });
        }

        // ---------- home ----------

        render() {
            if (this.view === 'memories') return this.renderMemories();
            const d = this.data;
            const child = this.child();
            const L = d.limits;
            const locked = this.isLocked(child);
            const u = child.usage;
            // First name only: Wix sign-up often stores the full name ("Sally McDonald") in firstName.
            const name = String((d.member && d.member.firstName) || '').trim().split(/\s+/)[0] || 'there';
            const p = d.promptOfWeek;
            const photoPct = Math.min(u.photos / L.MAX_PHOTOS, 1) * 100;
            const recPct = Math.min(Math.max(u.recordings / L.MAX_RECORDINGS, u.recordingSeconds / L.MAX_RECORDING_SECONDS_TOTAL), 1) * 100;
            const toGo = Math.max(L.MIN_PHOTOS - u.photos, 0);
            const photosFull = u.photos >= L.MAX_PHOTOS;
            const recFull = u.recordings >= L.MAX_RECORDINGS || u.recordingSeconds >= L.MAX_RECORDING_SECONDS_TOTAL;

            const chips = d.children.map(c => '<button class="chip" data-act="child" data-id="' + esc(c._id) + '" aria-pressed="' + (c._id === child._id) + '">' +
                '<span class="av">' + esc((c.firstName || '?').charAt(0).toUpperCase()) + '</span>' + esc(c.firstName) + '</button>').join('') +
                '<button class="chip add" data-act="add-child">' + ICON.plus + 'Add a child</button>';

            const promptCard = '<section class="card cream prompt" aria-labelledby="pt">' +
                '<p class="eyebrow">' + (p ? (d.week > 0 ? 'Week ' + d.week + ' · This week\'s prompt' : 'Welcome prompt') : 'Your memories') + '</p>' +
                '<h2 id="pt">' + esc(p ? p.title : 'Got a little moment of your own?') + '</h2>' +
                '<p class="activity">' + esc(p ? p.activity : 'Something funny they said, a favourite photo from today or a video you don\'t want to lose. Save it here.') + '</p>' +
                '<div class="row">' + (p ? '<button class="pill" data-act="answer"' + (locked ? ' disabled' : '') + '>Answer this prompt</button>' : '') +
                '<button class="pill light" data-act="own"' + (locked ? ' disabled' : '') + '>Upload my own memory</button></div>' +
                (this.browsablePrompts().length > 1 ? '<button class="link" data-act="browse-prompts" style="margin-top:8px">Not this one? See other prompts →</button>' : '') + '</section>';

            const trackers = '<section class="card" aria-label="' + esc(child.firstName) + '\'s progress">' +
                '<div class="tracker"><div class="t-head"><span class="t-num">' + u.photos + '</span><span class="t-label">of ' + L.MAX_PHOTOS + ' photos</span>' +
                '<span class="t-side">' + (photosFull ? 'Book is full' : u.photos >= L.MIN_PHOTOS ? 'Growing beautifully' : toGo + ' to unlock the book') + '</span></div>' +
                '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + L.MAX_PHOTOS + '" aria-valuenow="' + u.photos + '" aria-label="Photos">' +
                '<span class="fill" style="width:' + photoPct + '%"></span><span class="mark" style="left:' + (L.MIN_PHOTOS / L.MAX_PHOTOS * 100) + '%"><em>Book unlocks</em></span></div></div>' +
                '<div class="tracker" style="margin-top:34px"><div class="t-head"><span class="t-num">' + u.recordings + '</span><span class="t-label">of ' + L.MAX_RECORDINGS + ' videos &amp; voice notes</span>' +
                '<span class="t-side">' + minutes(u.recordingSeconds) + ' of ' + Math.round(L.MAX_RECORDING_SECONDS_TOTAL / 60) + ' min</span></div>' +
                '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(recPct) + '" aria-label="Recordings"><span class="fill sage" style="width:' + recPct + '%"></span></div>' +
                '<p class="small muted">Optional. Each one up to 90 seconds.</p></div></section>';

            let book;
            if (locked) {
                book = '<div class="notice">' + ICON.lock + '<div><b>' + esc(child.firstName) + '\'s book: ' + esc(child.status) + '</b><br>' +
                    (child.status === 'Completed' ? 'Thank you for keeping these memories with us.' : 'Our team is putting it together. Uploads are paused for ' + esc(child.firstName) + ' while we work on it.') + '</div></div>' +
                    (child.bookPaid ? '<button class="pill light block" data-act="copies" style="margin-top:12px">' + ICON.book + 'Order extra copies</button>' +
                        (child.extraCopies ? '<p class="counter" style="text-align:center;margin-top:8px">' + child.extraCopies + ' extra ' + (child.extraCopies === 1 ? 'copy' : 'copies') + ' ordered</p>' : '') : '');
            } else {
                book = '<button class="pill block ' + (toGo ? '' : 'coral') + '" data-act="book"' + (toGo ? ' disabled' : '') + '>' + ICON.book + 'Create My Book Now</button>' +
                    '<p class="counter" style="text-align:center;margin-top:8px">' + (toGo ? Math.min(u.photos, L.MIN_PHOTOS) + ' of ' + L.MIN_PHOTOS + ' photos — ' + toGo + ' to go' : 'Ready when you are') + '</p>' +
                    // Copies can be ordered early, once this child's own book is paid.
                    (child.bookPaid ? '<button class="link" data-act="copies" style="display:block;margin:6px auto 0">Order extra copies of ' + esc(child.firstName) + '\'s book</button>' : '');
            }

            this.$app.innerHTML = '<div class="wrap">' +
                '<div class="hero"><p class="eyebrow">Your little corner of memories</p><h1>' + esc(greeting()) + ', ' + esc(name) + '.</h1>' +
                '<p>Welcome back. Ready to keep a little moment from this week?</p>' +
                '<div class="chips" role="group" aria-label="Choose a child">' + chips + '</div>' +
                (locked ? '<p style="margin-top:8px"><span class="badge locked">' + ICON.lock + esc(child.status) + '</span></p>' : '') + '</div>' +
                '<div class="grid"><div>' + promptCard +
                '<div class="actions">' +
                '<button class="action" data-act="add-media"' + (locked || photosFull && recFull ? ' disabled' : '') + '><span class="well">' + ICON.image + '</span>Add photos and video</button>' +
                '<button class="action" data-act="add-voice"' + (locked || recFull ? ' disabled' : '') + '><span class="well">' + ICON.mic + '</span>Add voice</button>' +
                '<button class="action" data-act="add-story"' + (locked ? ' disabled' : '') + '><span class="well">' + ICON.doc + '</span>Add story</button>' +
                '<button class="action" data-act="memories"><span class="well">' + ICON.grid + '</span>View memories</button></div></div>' +
                '<div>' + trackers + '<div class="book">' + book + '</div></div></div></div>';
            this.decorate('garden');

            this.bind(this.$app, {
                child: (e, el) => { this.childId = el.getAttribute('data-id'); storageSet('heyday-child', this.childId); this.render(); },
                'add-child': () => this.openAddChild(),
                answer: () => this.openMemoryForm({ promptId: p && p._id }),
                own: () => this.openMemoryForm({ own: true }),
                'browse-prompts': () => this.openPromptBrowser(),
                copies: () => this.openCopies(),
                'add-media': () => this.openMemoryForm({ pick: true }),
                'add-voice': () => this.openMemoryForm({ record: true }),
                'add-story': () => this.openMemoryForm({ focusStory: true }),
                memories: () => this.openMemories(),
                reminders: () => this.openReminders(),
                book: () => this.openBook()
            });
        }

        // ---------- header, menu, footer ----------
        // The site's own header and footer are hidden on the portal pages, so the element draws its own.

        go(url) {
            this.dispatchEvent(new CustomEvent('navigate', { detail: { url } }));
        }

        signOut() {
            this.closeMenu();
            this.closePop();
            this.dispatchEvent(new CustomEvent('logout', { detail: {} }));
        }

        loggedIn() {
            const s = this.getAttribute('session') || '';
            return Boolean(s) && s !== 'visitor';
        }

        headerHtml(kind) {
            const brand = '<span class="wordmark">Heyday</span>';
            if (kind === 'garden') {
                return '<header class="hbar"><button class="round" data-chrome="menu" aria-label="Open menu" aria-haspopup="dialog">' + ICON.dots + '</button>' + brand +
                    '<div style="position:relative"><button class="round" data-chrome="profile" aria-label="Your account" aria-haspopup="true" aria-expanded="false">' + ICON.user + '</button></div></header>';
            }
            if (kind === 'inner') {
                return '<header class="hbar inner"><button class="round" data-chrome="menu" aria-label="Open menu" aria-haspopup="dialog">' + ICON.dots + '</button>' +
                    '<button class="back-link" data-act="back">' + ICON.back + 'Back to the garden</button>' + brand + '</header>';
            }
            if (kind === 'admin') {
                return '<header class="hbar left"><span class="wordmark">Heyday <span class="team-badge">Setup · Team</span></span><div class="end">' +
                    '<a class="pill light slim" href="/my-garden" data-chrome="link">Open My Garden</a>' +
                    '<button class="pill light slim" data-act="refresh">Refresh</button></div></header>';
            }
            return '<header class="hbar left">' + brand + '<div class="end">' +
                (this.loggedIn()
                    ? '<button class="pill light slim" data-chrome="signout">' + ICON.signout + 'Sign out</button>'
                    : '<a class="pill light slim" href="/" data-chrome="link">' + ICON.home + 'Heyday home</a>') + '</div></header>';
        }

        footerHtml(kind) {
            const year = new Date().getFullYear();
            if (kind === 'admin') {
                return '<footer class="foot"><p class="f-lock">' + ICON.lock + 'Heyday setup · staff only. Families never see this page.</p><p style="margin-top:8px">© ' + year + ' Heyday</p></footer>';
            }
            const links = [['/contact-us', 'Help'], ['/faq', 'FAQ'], ['/privacy-policy', 'Privacy'], ['/terms-and-conditions', 'Terms'], ['/', 'Heyday home']];
            return '<footer class="foot"><p class="f-lock">' + ICON.lock + 'Your children\'s gardens are private to your family.</p>' +
                '<nav aria-label="Heyday links">' + links.map(([u, t]) => '<a href="' + u + '" data-chrome="link">' + t + '</a>').join('') + '</nav>' +
                '<p><span class="f-brand">Heyday</span> · © ' + year + '</p></footer>';
        }

        // Adds the header + footer around the screen just rendered into .app, and wires them up.
        decorate(kind) {
            this.closeMenu();
            const wrap = this.$app.querySelector('.wrap');
            if (!wrap) return;
            wrap.insertAdjacentHTML('afterbegin', this.headerHtml(kind));
            wrap.insertAdjacentHTML('afterend', this.footerHtml(kind));
            this.$app.querySelectorAll('[data-chrome]').forEach(el => {
                const what = el.getAttribute('data-chrome');
                if (what === 'menu') el.addEventListener('click', () => this.openMenu(el));
                if (what === 'profile') el.addEventListener('click', () => this.togglePop(el));
                if (what === 'signout') el.addEventListener('click', () => this.signOut());
                if (what === 'link') el.addEventListener('click', e => { e.preventDefault(); this.go(el.getAttribute('href')); });
            });
        }

        // Which part of the element is on screen (it can be taller than the window).
        visibleBox(el) {
            const r = el.getBoundingClientRect();
            const vh = window.innerHeight || document.documentElement.clientHeight;
            const top = Math.max(r.top, 0);
            const bottom = Math.min(r.bottom, vh);
            return { top: top - r.top, height: Math.max(bottom - top, 240) };
        }

        openMenu(opener) {
            const d = this.data;
            if (!d || !d.children) return;
            this.closePop();
            const onGarden = this.view !== 'memories';
            const item = (act, icon, label, current) => '<button class="d-item" data-m="' + act + '"' + (current ? ' aria-current="page"' : '') + '>' + icon + label + '</button>';
            const link = (url, icon, label) => '<a class="d-item" href="' + url + '" data-m="link">' + icon + label + '</a>';
            this.$menu.innerHTML = '<div class="backdrop" data-m="close"></div><nav class="drawer" role="dialog" aria-modal="true" aria-label="Menu">' +
                '<div class="drawer-head"><span class="wordmark">Heyday</span><button class="round" data-m="close" aria-label="Close menu">' + ICON.close + '</button></div>' +
                item('garden', ICON.sprout, 'Garden', onGarden) +
                item('memories', ICON.image, 'Memories', !onGarden) +
                item('reminders', ICON.bell, 'Weekly reminder') +
                item('add-child', ICON.plus, 'Add a child') +
                '<hr>' + link('/contact-us', ICON.help, 'Help') + link('/', ICON.home, 'Heyday home') +
                item('signout', ICON.signout, 'Sign out') + '</nav>';
            this.menuOpener = opener || null;
            const box = this.visibleBox(this.root.querySelector('.shell'));
            const drawer = this.$menu.querySelector('.drawer');
            drawer.style.top = box.top + 'px';
            drawer.style.height = box.height + 'px';
            this.$menu.classList.add('open');
            const actions = {
                close: () => this.closeMenu(),
                garden: () => { this.closeMenu(); if (this.view !== 'home') { this.view = 'home'; this.render(); } },
                memories: () => { this.closeMenu(); this.openMemories(); },
                reminders: () => { this.closeMenu(); this.openReminders(); },
                'add-child': () => { this.closeMenu(); this.openAddChild(); },
                signout: () => this.signOut()
            };
            this.$menu.querySelectorAll('[data-m]').forEach(el => el.addEventListener('click', e => {
                const what = el.getAttribute('data-m');
                if (what === 'link') { e.preventDefault(); this.closeMenu(); return this.go(el.getAttribute('href')); }
                if (actions[what]) actions[what]();
            }));
            const first = this.$menu.querySelector('.d-item');
            if (first) setTimeout(() => first.focus(), 30);
        }

        closeMenu() {
            if (!this.$menu || !this.$menu.classList.contains('open')) return;
            this.$menu.classList.remove('open');
            this.$menu.innerHTML = '';
            const opener = this.menuOpener;
            this.menuOpener = null;
            if (opener && opener.isConnected) opener.focus();
        }

        togglePop(btn) {
            if (this.closePop()) return;
            const d = this.data;
            if (!d || !d.family) return;
            const fam = d.family;
            const free = fam.freeSlots || {};
            const count = p => d.children.filter(c => c.package === p).length + (free[p] || 0);
            const plan = [count('A') ? 'Package A × ' + count('A') : '', count('B') ? 'Package B × ' + count('B') : ''].filter(Boolean).join(' · ') || 'Heyday package';
            const credits = fam.bookCredits || 0;
            const kids = d.children.map(c => '<p class="small muted">' + esc(c.firstName) + ': ' + (c.package ? 'Package ' + esc(c.package) + ' · ' : '') + (c.bookPaid ? 'book paid' : 'book not paid yet') + '</p>').join('');
            const pop = document.createElement('div');
            pop.className = 'pop';
            pop.setAttribute('role', 'dialog');
            pop.setAttribute('aria-label', 'Your account');
            pop.innerHTML = '<p class="p-name">' + esc(fam.familyName ? 'The ' + fam.familyName + ' family' : 'Your family') + '</p>' +
                (d.member && d.member.email ? '<p class="p-mail">' + esc(d.member.email) + '</p>' : '') +
                '<p class="p-plan">' + esc(plan) + '</p>' +
                '<p class="small muted" style="margin-top:8px">' + d.children.length + ' of ' + (fam.childSlots || d.children.length) + ' child' + ((fam.childSlots || 0) === 1 ? '' : 'ren') +
                (credits ? ' · ' + credits + ' spare book credit' + (credits === 1 ? '' : 's') : '') + '</p>' + kids +
                '<div class="p-acts"><button class="link" data-p="help">Help</button><button class="link" data-p="signout">Sign out</button></div>';
            btn.parentElement.appendChild(pop);
            btn.setAttribute('aria-expanded', 'true');
            pop.querySelector('[data-p="signout"]').addEventListener('click', () => this.signOut());
            pop.querySelector('[data-p="help"]').addEventListener('click', () => { this.closePop(); this.go('/contact-us'); });
        }

        // Returns true if a popover was open.
        closePop() {
            const pop = this.root && this.root.querySelector('.pop');
            if (!pop) return false;
            const btn = pop.parentElement.querySelector('[data-chrome="profile"]');
            if (btn) btn.setAttribute('aria-expanded', 'false');
            pop.remove();
            return true;
        }

        // ---------- modal helpers ----------

        openModal(html, { narrow, onClose } = {}) {
            this.lastFocus = this.root.activeElement;
            this.onModalClose = onClose || null;
            this.$layer.innerHTML = '<div class="backdrop" data-act="close"></div><div class="sheet' + (narrow ? ' narrow' : '') + '" role="dialog" aria-modal="true">' +
                '<button class="x" data-act="close" aria-label="Close">' + ICON.close + '</button>' + html + '</div>';
            this.$layer.classList.add('open');
            this.$sheet = this.$layer.querySelector('.sheet');
            this.$layer.querySelectorAll('[data-act="close"]').forEach(el => el.addEventListener('click', () => this.closeModal()));
            enhanceSelects(this.$sheet);
            this.positionSheet();
            if (!this.onResize) {
                this.onResize = () => this.positionSheet();
                window.addEventListener('resize', this.onResize);
            }
            const first = Array.from(this.$sheet.querySelectorAll('input, textarea, button:not(.x)')).find(n => n.offsetParent !== null && n.type !== 'hidden');
            if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } }, 30);
            return this.$sheet;
        }

        // The element can be taller than the screen, so centre the sheet in the part the visitor can
        // actually see (no more scrolling up to find a popup) and cap its height to that area.
        positionSheet() {
            if (!this.$sheet || !this.$layer.classList.contains('open')) return;
            const r = this.$layer.getBoundingClientRect();
            const vh = window.innerHeight || document.documentElement.clientHeight;
            const top = Math.max(r.top, 0);
            const bottom = Math.min(r.bottom, vh);
            const visible = Math.max(bottom - top, 240);
            this.$sheet.style.top = (top - r.top + visible / 2) + 'px';
            this.$sheet.style.maxHeight = Math.max(visible - 24, 220) + 'px';
        }

        closeModal() {
            if (this.form && this.form.saving) return;
            this.stopRecorder(true);
            this.$layer.classList.remove('open');
            this.$layer.innerHTML = '';
            const cb = this.onModalClose;
            this.onModalClose = null;
            this.form = null;
            if (cb) cb();
            if (this.lastFocus && this.lastFocus.focus) this.lastFocus.focus();
        }

        trapFocus(e) {
            const nodes = Array.from(this.$sheet.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')).filter(n => !n.disabled && n.offsetParent !== null);
            if (!nodes.length) return;
            const first = nodes[0];
            const last = nodes[nodes.length - 1];
            if (e.shiftKey && this.root.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && this.root.activeElement === last) { e.preventDefault(); first.focus(); }
        }

        confirm({ title, body, confirmLabel, danger }) {
            return new Promise(resolve => {
                let answered = false;
                const sheet = this.openModal('<p class="eyebrow">Please confirm</p><h2>' + esc(title) + '</h2><p class="muted" style="margin-top:10px;line-height:1.5">' + esc(body) + '</p>' +
                    '<div class="row"><button class="pill ' + (danger ? 'danger' : '') + '" data-act="yes">' + esc(confirmLabel) + '</button><button class="pill light" data-act="no">Cancel</button></div>',
                { narrow: true, onClose: () => { if (!answered) resolve(false); } });
                this.bind(sheet, {
                    yes: () => { answered = true; this.closeModal(); resolve(true); },
                    no: () => { answered = true; this.closeModal(); resolve(false); }
                });
            });
        }

        // ---------- memory form ----------

        promptOptions(selected) {
            const d = this.data;
            const pw = d.promptOfWeek;
            const weekly = d.prompts.filter(p => p.week !== null && p.week > 0 && (!pw || p._id !== pw._id)).sort((a, b) => b.week - a.week);
            const welcome = d.prompts.filter(p => p.week === 0 && (!pw || p._id !== pw._id));
            const spares = d.prompts.filter(p => p.week === null && (!pw || p._id !== pw._id));
            const opt = p => '<option value="p:' + esc(p._id) + '"' + (selected === 'p:' + p._id ? ' selected' : '') + '>' +
                esc(p.title) + '</option>'; // numbers (P000) stay internal: Dropbox only
            let html = '<option value=""' + (!selected ? ' selected' : '') + ' disabled>Choose a prompt…</option>';
            if (pw) html += '<optgroup label="' + (d.week > 0 ? 'This week' : 'Welcome') + '">' + opt(pw) + '</optgroup>';
            if (weekly.length) html += '<optgroup label="Earlier prompts">' + weekly.map(opt).join('') + '</optgroup>';
            if (welcome.length) html += '<optgroup label="Welcome">' + welcome.map(opt).join('') + '</optgroup>';
            if (spares.length) html += '<optgroup label="More prompts">' + spares.map(opt).join('') + '</optgroup>';
            html += '<optgroup label="Not from a prompt"><option value="own"' + (selected === 'own' ? ' selected' : '') + '>My own memory</option></optgroup>';
            return html;
        }

        // Extra copies of a child's book: prices come from the server, payment is a normal Wix checkout.
        async openCopies() {
            const child = this.child();
            const sheet = this.openModal('<div id="cp"><p class="eyebrow">' + esc(child.firstName) + '\'s book</p><h2>Extra copies</h2><p class="muted">Working out your price…</p></div>', { narrow: true });
            const box = sheet.querySelector('#cp');
            const r = await this.call('getCopyQuote', child._id);
            if (!this.$sheet || !this.$sheet.contains(box)) return; // closed meanwhile
            if (!r.ok) { box.innerHTML = '<p class="eyebrow">' + esc(child.firstName) + '\'s book</p><h2>Extra copies</h2><p class="form-error">' + esc(r.message) + '</p>'; return; }
            const q = r.data;
            let n = 1;
            const fmt = v => '$' + (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '');
            const draw = () => {
                const o = q.options[n - 1];
                box.innerHTML = '<p class="eyebrow">' + esc(q.childName) + '\'s book</p><h2>Extra copies</h2>' +
                    '<p class="muted" style="line-height:1.55">Each copy is ' + fmt(q.fullPrice) + '. Order 2 or more at once and get ' + q.discountPercent + '% off all of them.' +
                    (q.extraCopies ? ' You\'ve already ordered ' + q.extraCopies + ' extra ' + (q.extraCopies === 1 ? 'copy' : 'copies') + '.' : '') + '</p>' +
                    '<div class="row" style="justify-content:center;align-items:center;gap:18px;margin:18px 0">' +
                    '<button class="pill light" data-act="cp-minus" aria-label="One copy less"' + (n <= 1 ? ' disabled' : '') + '>−</button>' +
                    '<div style="text-align:center;min-width:90px"><div style="font-size:34px;font-weight:600" aria-live="polite" id="cp-n">' + n + '</div><div class="small muted">' + (n === 1 ? 'copy' : 'copies') + '</div></div>' +
                    '<button class="pill light" data-act="cp-plus" aria-label="One copy more"' + (n >= q.options.length ? ' disabled' : '') + '>+</button></div>' +
                    '<p style="text-align:center;font-size:22px;margin-bottom:4px"><b id="cp-total">' + fmt(o.total) + '</b></p>' +
                    '<p class="small muted" style="text-align:center;margin-bottom:16px">' + (n > 1 ? fmt(o.unit) + ' per copy · ' : '') + 'shipping is added at checkout</p>' +
                    '<button class="pill block" data-act="cp-go">Go to checkout</button><p class="form-error" id="cp-err" role="alert"></p>';
                this.bind(box, {
                    'cp-minus': () => { if (n > 1) { n--; draw(); } },
                    'cp-plus': () => { if (n < q.options.length) { n++; draw(); } },
                    'cp-go': async (e, el) => {
                        el.disabled = true;
                        el.textContent = 'Opening checkout…';
                        const res = await this.call('startCopyOrder', q.childId, n);
                        if (!res.ok || !res.data.checkoutUrl) {
                            el.disabled = false;
                            el.textContent = 'Go to checkout';
                            box.querySelector('#cp-err').textContent = (res && res.message) || 'Could not open the checkout. Please try again.';
                            return;
                        }
                        this.closeModal();
                        this.dispatchEvent(new CustomEvent('navigate', { detail: { url: res.data.checkoutUrl } }));
                    }
                });
            };
            draw();
        }

        // Prompts a family can answer, in browsing order: this week, earlier weeks (newest first),
        // the extra any-time prompts, then the welcome prompt.
        browsablePrompts() {
            const d = this.data;
            const pw = d.promptOfWeek;
            const rest = (d.prompts || []).filter(p => !pw || p._id !== pw._id);
            const weekly = rest.filter(p => p.week > 0).sort((a, b) => b.week - a.week);
            const extras = rest.filter(p => p.week === null);
            const welcome = rest.filter(p => p.week === 0);
            const tag = (list, label) => list.map(p => ({ p, label }));
            return [].concat(pw ? tag([pw], d.week > 0 ? 'This week\'s prompt' : 'Welcome prompt') : [],
                tag(weekly, 'Earlier prompt'), tag(extras, 'Any-time prompt'), tag(welcome, 'Welcome prompt'));
        }

        // "See other prompts": flick through prompts one at a time and answer the one you like.
        openPromptBrowser(start = 0) {
            const list = this.browsablePrompts();
            if (!list.length) return;
            const child = this.child();
            const locked = this.isLocked(child);
            let i = Math.min(Math.max(start, 0), list.length - 1);
            const sheet = this.openModal('<div id="pb"></div>', { narrow: true });
            const box = sheet.querySelector('#pb');
            const draw = () => {
                const { p, label } = list[i];
                box.innerHTML = '<p class="eyebrow">' + esc(label) + '</p><h2 id="pb-title">' + esc(p.title) + '</h2>' +
                    '<p class="activity" style="min-height:3.2em;line-height:1.55">' + esc(p.activity) + '</p>' +
                    '<div class="row" style="justify-content:space-between;align-items:center;margin:14px 0">' +
                    '<button class="pill light" data-act="pb-prev" aria-label="Previous prompt"' + (i === 0 ? ' disabled' : '') + '>← Back</button>' +
                    '<span class="small muted" aria-live="polite">' + (i + 1) + ' of ' + list.length + '</span>' +
                    '<button class="pill light" data-act="pb-next" aria-label="Next prompt"' + (i === list.length - 1 ? ' disabled' : '') + '>Next →</button></div>' +
                    '<button class="pill block" data-act="pb-answer"' + (locked ? ' disabled' : '') + '>Answer this prompt</button>';
                this.bind(box, {
                    'pb-prev': () => { if (i > 0) { i--; draw(); } },
                    'pb-next': () => { if (i < list.length - 1) { i++; draw(); } },
                    'pb-answer': () => { this.closeModal(); this.openMemoryForm({ promptId: p._id }); }
                });
            };
            draw();
            // Swipe left / right on phones.
            let x0 = null;
            box.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
            box.addEventListener('touchend', e => {
                if (x0 === null) return;
                const dx = e.changedTouches[0].clientX - x0;
                x0 = null;
                if (Math.abs(dx) < 50) return;
                if (dx < 0 && i < list.length - 1) { i++; draw(); } else if (dx > 0 && i > 0) { i--; draw(); }
            }, { passive: true });
        }

        openMemoryForm(opts = {}) {
            const child = this.child();
            if (this.isLocked(child)) return this.toast(child.firstName + '\'s memories are locked while the book is being made.');
            this.form = {
                childId: child._id,
                memoryDate: localISO(new Date()),
                prompt: opts.promptId ? 'p:' + opts.promptId : opts.own ? 'own' : '',
                ownOnly: Boolean(opts.own), // "Upload my own memory": no prompt question at all
                title: '',
                story: '',
                files: [],
                saving: false,
                done: false
            };
            this.renderMemoryForm();
            if (opts.pick) setTimeout(() => { const i = this.$sheet && this.$sheet.querySelector('#fileInput'); if (i) i.click(); }, 60);
            if (opts.record) this.startRecorderPanel();
            if (opts.focusStory) setTimeout(() => { const t = this.$sheet && this.$sheet.querySelector('#story'); if (t) t.focus(); }, 60);
        }

        renderMemoryForm() {
            const f = this.form;
            const d = this.data;
            const child = this.child(f.childId);
            const promptTitle = f.prompt && f.prompt.startsWith('p:') ? (d.prompts.find(p => 'p:' + p._id === f.prompt) || {}).title : '';
            const childOptions = d.children.filter(c => !this.isLocked(c)).map(c => '<option value="' + esc(c._id) + '"' + (c._id === f.childId ? ' selected' : '') + '>' + esc(c.firstName) + '</option>').join('');
            const sheet = this.openModal(
                '<form id="mf" novalidate><p class="eyebrow">Add to ' + esc(child.firstName) + '\'s garden</p>' +
                '<h2 id="mf-title">' + esc(promptTitle || 'A little moment worth keeping') + '</h2>' +
                '<div class="two"><div class="field"><label for="who">Who is this memory for?</label><select id="who">' + childOptions + '</select></div>' +
                pickerField('date', 'when', { label: 'When was it?', value: f.memoryDate, max: localISO(new Date()) }) + '</div>' +
                '<div class="field" id="prompt-field"' + (f.ownOnly ? ' hidden' : '') + '><label for="prompt">Related prompt <span class="req">*</span></label><select id="prompt" required>' + this.promptOptions(f.prompt) + '</select></div>' +
                '<div class="field" id="own" ' + (f.prompt === 'own' ? '' : 'hidden') + '><label for="ttl">Short title <span class="req">*</span></label><input type="text" id="ttl" maxlength="60" placeholder="e.g. Summer holiday" value="' + esc(f.title) + '"></div>' +
                '<div class="field"><label for="story">Your words</label><textarea id="story" maxlength="20000" placeholder="A funny answer, a little story, or whatever you want to remember…">' + esc(f.story) + '</textarea></div>' +
                '<div class="drop"><h3>Add photos, video or their voice</h3><p class="small muted">Choose as many photos as you like. Videos and voice notes can be up to 90 seconds each.</p>' +
                '<div class="row"><button type="button" class="pill sage" data-act="pick">' + ICON.image + 'Choose files</button>' +
                '<button type="button" class="pill light" data-act="record">' + ICON.mic + 'Record a voice note</button></div>' +
                '<input type="file" id="fileInput" accept="' + FILE_ACCEPT + '" multiple hidden>' +
                '<div id="recorder"></div><ul class="files" id="files"></ul></div>' +
                '<p class="form-error" id="ferr" role="alert"></p>' +
                '<div class="row"><button type="submit" class="pill block" id="save">Save this memory <span aria-hidden="true">→</span></button></div>' +
                '<p class="foot">Private to your family. Add only what feels meaningful.</p></form>',
                { onClose: () => this.render() });

            const $ = sel => sheet.querySelector(sel);
            wirePickers(sheet);
            $('#who').addEventListener('change', e => { f.childId = e.target.value; this.renderFiles(); this.updateSave(); });
            $('#when').addEventListener('change', e => { f.memoryDate = e.target.value; });
            $('#prompt').addEventListener('change', e => {
                f.prompt = e.target.value;
                $('#own').hidden = f.prompt !== 'own';
                const p = d.prompts.find(x => 'p:' + x._id === f.prompt);
                $('#mf-title').textContent = p ? p.title : 'A little moment worth keeping';
                this.updateSave();
            });
            $('#ttl').addEventListener('input', e => { f.title = e.target.value; this.updateSave(); });
            $('#story').addEventListener('input', e => { f.story = e.target.value; this.updateSave(); });
            $('#fileInput').addEventListener('change', e => { this.addFiles(Array.from(e.target.files || [])); e.target.value = ''; });
            this.bind(sheet, { pick: () => $('#fileInput').click(), record: () => this.startRecorderPanel() });
            $('#mf').addEventListener('submit', e => { e.preventDefault(); this.saveMemory(); });
            this.renderFiles();
            this.updateSave();
        }

        remainingFor(childId) {
            const c = this.child(childId);
            const L = this.data.limits;
            const f = this.form;
            const queued = f ? f.files.filter(x => !x.error) : [];
            const photos = queued.filter(x => x.kind === 'photo').length;
            const recs = queued.filter(x => x.kind !== 'photo');
            const secs = recs.reduce((s, x) => s + (x.duration || L.MAX_RECORDING_SECONDS_EACH), 0);
            return {
                photos: L.MAX_PHOTOS - c.usage.photos - photos,
                recordings: L.MAX_RECORDINGS - c.usage.recordings - recs.length,
                seconds: L.MAX_RECORDING_SECONDS_TOTAL - c.usage.recordingSeconds - secs
            };
        }

        async addFiles(list) {
            const f = this.form;
            const L = this.data.limits;
            for (const file of list) {
                const kind = kindOf(file);
                const item = { id: Math.random().toString(36).slice(2), file, kind, name: file.name, size: file.size, ext: '', duration: null, thumb: '', status: 'ready', progress: 0, error: '' };
                f.files.push(item);
                const left = this.remainingFor(f.childId);
                if (!kind) item.error = 'This type of file can\'t be added.';
                else if (file.size > L.MAX_FILE_BYTES) item.error = 'This file is larger than 150 MB.';
                else if (kind === 'photo' && left.photos < 0) item.error = 'There is no more room for photos in this book (300 maximum).';
                else if (kind !== 'photo' && left.recordings < 0) item.error = 'This child already has ' + L.MAX_RECORDINGS + ' videos and voice notes.';
                if (kind) item.ext = extOf(file, kind);
                this.renderFiles();
                if (item.error) continue;
                if (kind === 'photo') {
                    item.thumb = await photoThumb(file);
                } else {
                    item.duration = await mediaDuration(file, kind);
                    if (item.duration && item.duration > L.MAX_RECORDING_SECONDS_EACH + 1) {
                        item.error = 'This ' + (kind === 'video' ? 'video' : 'recording') + ' is ' + minutes(item.duration) + ' long. Please trim it to 90 seconds or less.';
                    } else if (this.remainingFor(f.childId).seconds < 0) {
                        item.error = 'This would go over the ' + Math.round(L.MAX_RECORDING_SECONDS_TOTAL / 60) + ' minutes of recordings for this child.';
                    }
                    if (kind === 'video' && !item.error) item.thumb = await videoThumb(file);
                }
                this.renderFiles();
            }
            this.updateSave();
        }

        renderFiles() {
            const f = this.form;
            const list = this.$sheet && this.$sheet.querySelector('#files');
            if (!f || !list) return;
            list.innerHTML = f.files.map(x => {
                const icon = x.kind === 'video' ? ICON.video : x.kind === 'voice' ? ICON.mic : ICON.image;
                const sub = x.error ? '<span class="err">' + esc(x.error) + '</span>'
                    : x.status === 'done' ? '<span>Saved ✓</span>'
                    : x.status === 'failed' ? '<span class="err">' + esc(REASONS[x.reason] || REASONS.failed) + '</span>'
                    : x.status === 'waiting' ? '<span>Waiting for your internet connection…</span>'
                    : x.status === 'retrying' ? '<span>Connection hiccup, trying again…</span>'
                    : x.status === 'uploaded' ? '<span>Uploaded, saving…</span>'
                    : x.status === 'uploading' ? '<span>Uploading…</span>'
                    : '<span>' + (x.kind === 'photo' ? 'Photo' : x.kind === 'video' ? 'Video' : 'Voice note') +
                      (x.duration ? ' · ' + minutes(x.duration) : '') + ' · ' + (x.size / 1048576).toFixed(1) + ' MB</span>';
                const full = x.status === 'done' || x.status === 'uploaded';
                const prog = x.status === 'uploading' || full ? '<div class="prog"><i style="width:' + Math.round((full ? 1 : x.progress || 0) * 100) + '%"></i></div>' : '';
                return '<li class="file" data-id="' + esc(x.id) + '"><span class="th" style="' + (x.thumb ? 'background-image:url(' + x.thumb + ')' : '') + '">' + (x.thumb ? '' : icon) + '</span>' +
                    '<div class="meta"><b>' + esc(x.name) + '</b>' + sub + prog + '</div>' +
                    (f.saving || f.done ? '' : '<button type="button" class="rm" data-rm="' + x.id + '" aria-label="Remove ' + esc(x.name) + '">' + ICON.close + '</button>') + '</li>';
            }).join('');
            list.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => {
                f.files = f.files.filter(x => x.id !== b.getAttribute('data-rm'));
                this.renderFiles();
                this.updateSave();
            }));
        }

        canSave() {
            const f = this.form;
            if (!f || f.saving) return false;
            if (!f.prompt) return false;
            if (f.prompt === 'own' && !f.title.trim()) return false;
            const good = f.files.filter(x => !x.error);
            if (f.files.some(x => x.error)) return false;
            return good.length > 0 || f.story.trim().length > 0;
        }

        updateSave() {
            const btn = this.$sheet && this.$sheet.querySelector('#save');
            if (btn) btn.disabled = !this.canSave();
            const err = this.$sheet && this.$sheet.querySelector('#ferr');
            if (err && this.form && this.form.files.some(x => x.error)) err.textContent = 'Please remove the files marked in red before saving.';
            else if (err) err.textContent = '';
        }

        uploadToDropbox(url, file, onProgress) {
            return new Promise(resolve => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', url);
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
                xhr.onload = () => {
                    let retryAfter = 0;
                    try { retryAfter = parseInt(xhr.getResponseHeader('Retry-After'), 10) || 0; } catch (e) { /* header not exposed */ }
                    resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, retryAfter });
                };
                xhr.onerror = () => resolve({ ok: false, status: 0 });
                xhr.ontimeout = () => resolve({ ok: false, status: 0 });
                xhr.send(file);
            });
        }

        // Disables the form while saving and warns before the tab is closed mid-upload.
        setSaving(on) {
            const f = this.form;
            if (f) f.saving = on;
            if (this.$sheet) {
                this.$sheet.querySelectorAll('input, select, textarea, .pick, [data-act="pick"], [data-act="record"]').forEach(el => { el.disabled = on; });
            }
            if (on && !this.onBeforeUnload) {
                this.onBeforeUnload = e => { e.preventDefault(); e.returnValue = 'Uploads are still in progress.'; return e.returnValue; };
                window.addEventListener('beforeunload', this.onBeforeUnload);
            } else if (!on && this.onBeforeUnload) {
                window.removeEventListener('beforeunload', this.onBeforeUnload);
                this.onBeforeUnload = null;
            }
        }

        // list: plain strings, or { name, note } shown as "name · note". Long lists are shortened.
        alertHtml(title, message, list, kind) {
            const items = (list || []).slice(0, 8).map(x => typeof x === 'string' ? '<li>' + esc(x) + '</li>'
                : '<li>' + esc(x.name) + (x.note ? ' <small>· ' + esc(x.note) + '</small>' : '') + '</li>');
            const more = list && list.length > 8 ? '<li>and ' + (list.length - 8) + ' more</li>' : '';
            return '<div class="alert' + (kind === 'info' ? ' info' : '') + '" role="' + (kind === 'info' ? 'status' : 'alert') + '">' + ICON.alert +
                '<div><b>' + esc(title) + '</b>' + esc(message) + (items ? '<ul>' + items + more + '</ul>' : '') + '</div></div>';
        }

        // Saving failed: nothing was kept, the form is unlocked with everything still filled in.
        saveFailed(title, message) {
            const f = this.form;
            if (!f || !this.$sheet) return;
            this.setSaving(false);
            f.files.forEach(x => { if (x.status !== 'done') { x.status = ''; x.progress = 0; } });
            this.renderFiles();
            this.updateSave();
            const btn = this.$sheet.querySelector('#save');
            if (btn) btn.innerHTML = 'Try again <span aria-hidden="true">→</span>';
            const err = this.$sheet.querySelector('#ferr');
            if (err) {
                err.innerHTML = this.alertHtml(title, message);
                try { err.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
            }
        }

        setProgress(item, p) {
            item.progress = p;
            const list = this.$sheet && this.$sheet.querySelector('#files');
            const li = list && Array.from(list.children).find(n => n.getAttribute('data-id') === String(item.id));
            const bar = li && li.querySelector('.prog i');
            if (bar) bar.style.width = Math.round(p * 100) + '%';
        }

        // Shows a calm note while the connection is gone, and waits (up to `ms`) for it to come back.
        waitForOnline(ms) {
            if (isOnline()) return Promise.resolve(true);
            if (!this.onlineWait) {
                const err = this.$sheet && this.$sheet.querySelector('#ferr');
                if (err) err.innerHTML = this.alertHtml('You\'re offline', 'We\'ll carry on uploading as soon as your internet is back. Please keep this page open.', null, 'info');
                this.onlineWait = new Promise(resolve => {
                    const done = back => {
                        clearTimeout(timer);
                        window.removeEventListener('online', onBack);
                        this.onlineWait = null;
                        if (err && err.querySelector('.alert.info')) err.innerHTML = '';
                        resolve(back);
                    };
                    const onBack = () => done(true);
                    const timer = setTimeout(() => done(isOnline()), ms);
                    window.addEventListener('online', onBack);
                });
            }
            return this.onlineWait;
        }

        retryDelay(attempt, retryAfter) {
            if (retryAfter) return Math.min(retryAfter, 30) * 1000;
            const base = this.retryBaseMs === undefined ? 1500 : this.retryBaseMs;
            return base * attempt + Math.round(Math.random() * base / 2);
        }

        // Sends one file to Dropbox, retrying short hiccups (dropped connection, Dropbox busy).
        // Each retry gets a fresh link from the server, which also notices if the file did arrive.
        // Returns true if Dropbox has the file. Sets item.reason when it gives up.
        async sendFile(item, uploadUrl) {
            let url = uploadUrl;
            item.reason = '';
            for (let attempt = 1; ; attempt += 1) {
                if (!isOnline()) {
                    item.status = 'waiting';
                    this.renderFiles();
                    if (!(await this.waitForOnline(60000))) { item.reason = 'offline'; return false; }
                }
                item.status = 'uploading';
                item.progress = 0;
                this.renderFiles();
                const res = await this.uploadToDropbox(url, item.file, p => this.setProgress(item, p));
                if (res.ok) { item.status = 'uploaded'; item.reached = true; this.renderFiles(); return true; }
                const busy = res.status === 429 || res.status >= 500;
                item.reason = res.status === 0 ? (isOnline() ? 'failed' : 'offline') : busy ? 'busy' : 'failed';
                const retryable = res.status === 0 || res.status === 408 || busy;
                console.warn('[Heyday] upload attempt ' + attempt + ' failed for ' + item.name + ' (status ' + res.status + ')');
                if (!retryable || attempt >= UPLOAD_TRIES) return false;
                item.status = 'retrying';
                this.renderFiles();
                await sleep(this.retryDelay(attempt, res.retryAfter));
                if (!isOnline() && !(await this.waitForOnline(60000))) { item.reason = 'offline'; return false; }
                const r = await this.call('retryFile', item.fileId);
                if (!r.ok) { item.reason = r.code === 'UPLOADS_PAUSED' ? 'busy' : isOnline() ? 'failed' : 'offline'; return false; }
                if (r.data.state === 'saved') { item.status = 'uploaded'; item.reached = true; this.renderFiles(); return true; }
                url = r.data.uploadUrl;
            }
        }

        // Tells the server which uploads arrived, in a few small calls. Returns the latest child summary.
        async confirmFiles(items, oks) {
            if (!items.length) return null;
            const chunks = [];
            let cur = [];
            let chars = 0;
            items.forEach((item, k) => {
                const row = { item, ok: Boolean(oks[k]) };
                const size = row.ok && item.thumb ? item.thumb.length : 0;
                if (cur.length && (cur.length >= CONFIRM_MAX_FILES || chars + size > CONFIRM_MAX_CHARS)) { chunks.push(cur); cur = []; chars = 0; }
                cur.push(row);
                chars += size;
            });
            if (cur.length) chunks.push(cur);
            let summary = null;
            for (const chunk of chunks) {
                const c = await this.call('completeFiles', chunk.map(r => ({ fileId: r.item.fileId, ok: r.ok, thumb: r.ok ? r.item.thumb || '' : '' })));
                chunk.forEach(r => {
                    const res = c.ok && c.data.results ? c.data.results.find(x => x.fileId === r.item.fileId) : null;
                    if (res && res.state === 'saved') { r.item.status = 'done'; r.item.reason = ''; return; }
                    r.item.status = 'failed';
                    if (!r.item.reason) r.item.reason = !c.ok ? (isOnline() ? 'check' : 'offline') : r.ok ? 'check' : 'failed';
                });
                if (c.ok && c.data.child) summary = c.data.child;
            }
            this.renderFiles();
            return summary;
        }

        // A short, plain explanation for files that didn't make it.
        failureMessage(failed, allFailed) {
            const reasons = new Set(failed.map(x => x.reason || 'failed'));
            const start = allFailed ? 'Your memory hasn\'t been saved yet, and your files are still here. ' : 'Everything else is saved. ';
            if (reasons.size === 1 && reasons.has('offline')) return start + 'Your internet connection dropped. Check your Wi-Fi or mobile data, then tap Try again.';
            if (reasons.has('busy')) return start + 'Dropbox was busy for a moment. Please wait a minute, then tap Try again.';
            return start + 'Please check your connection and tap Try again. If it keeps happening, contact the Heyday team.';
        }

        async saveMemory() {
            const f = this.form;
            if (!this.canSave()) return;
            const btn = this.$sheet.querySelector('#save');
            const err = this.$sheet.querySelector('#ferr');
            err.textContent = '';
            btn.disabled = true;
            btn.textContent = 'Saving…';
            this.setSaving(true);
            this.renderFiles();

            const files = f.files.filter(x => !x.error && x.status !== 'done');
            const story = f.story.trim();
            if (!isOnline()) {
                return this.saveFailed('You\'re offline', 'Connect to Wi-Fi or mobile data, then tap Try again. Everything you\'ve added is still here.');
            }
            const payload = {
                childId: f.childId,
                memoryDate: f.memoryDate,
                promptId: f.prompt.startsWith('p:') ? f.prompt.slice(2) : '',
                title: f.prompt === 'own' ? f.title.trim() : '',
                story,
                files: files.map(x => ({ kind: x.kind, size: x.size, duration: x.duration, ext: x.ext }))
            };
            const r = await this.call('beginMemory', payload);
            if (!r.ok) {
                if (r.code === 'TIMEOUT' || r.code === 'ERROR') {
                    return isOnline()
                        ? this.saveFailed('We couldn\'t reach Heyday', 'Nothing has been saved yet, and everything you\'ve added is still here. Please check your connection and tap Try again.')
                        : this.saveFailed('You\'re offline', 'Connect to Wi-Fi or mobile data, then tap Try again. Everything you\'ve added is still here.');
                }
                return this.saveFailed(r.code === 'UPLOADS_PAUSED' ? 'We couldn\'t save this memory' : 'Please check this memory', r.message);
            }
            const memoryId = r.data.memoryId;
            f.memoryId = memoryId;
            // The server prepares files in small batches: upload one batch, then ask for the next.
            let summary = await this.uploadInBatches(memoryId, files, r.data.uploads, (i, total) => {
                btn.textContent = 'Uploading ' + i + ' of ' + total + '…';
            });
            const savedCount = files.filter(x => x.status === 'done').length;
            if (files.length && !savedCount && !story && !files.some(x => x.reached)) {
                // Nothing reached Dropbox: remove the empty memory and let them try again with the same files.
                // (If a file reached Dropbox but couldn't be confirmed, the memory stays so Try again can find it.)
                const message = this.failureMessage(files, true);
                await this.call('discardMemory', memoryId);
                files.forEach(x => { x.fileId = null; x.reason = ''; });
                return this.saveFailed('We couldn\'t upload your files', message);
            }
            if (!summary) {
                const c = await this.call('getChild', f.childId);
                if (c.ok) summary = c.data;
            }
            if (summary) this.updateChild(summary);
            this.setSaving(false);
            f.done = true;
            this.renderSaved(files.filter(x => x.status === 'failed'));
        }

        // Uploads `items` in order. `first` holds the upload links the server already prepared for the
        // first items; links for the rest are asked for with addUploads, one batch at a time.
        // Items that never got a link are marked failed (they have no fileId yet).
        // Each batch uploads 3 files at a time while the next batch's links are already being fetched,
        // then the batch is confirmed in one call.
        async uploadInBatches(memoryId, items, first, onProgress) {
            const meta = list => list.map(x => ({ kind: x.kind, size: x.size, duration: x.duration, ext: x.ext }));
            let summary = null;
            let prepared = first || [];
            let start = 0;
            let started = 0;
            for (;;) {
                const batch = items.slice(start, start + prepared.length);
                const links = prepared;
                batch.forEach((item, k) => { item.fileId = links[k].fileId; });
                const after = start + batch.length;
                const nextLinks = after < items.length ? this.call('addUploads', { memoryId, files: meta(items.slice(after)) }) : null;
                const oks = await runLimited(batch.map((item, k) => () => {
                    started += 1;
                    if (onProgress) onProgress(started, items.length);
                    return this.sendFile(item, links[k].uploadUrl);
                }), UPLOAD_PARALLEL);
                summary = (await this.confirmFiles(batch, oks)) || summary;
                if (!nextLinks) break;
                const n = await nextLinks;
                if (!n.ok || !n.data.uploads || !n.data.uploads.length) {
                    console.warn('[Heyday] could not prepare more uploads', n && n.message);
                    const reason = (n.code === 'TIMEOUT' || n.code === 'ERROR') && !isOnline() ? 'offline' : n.code === 'UPLOADS_PAUSED' ? 'busy' : 'link';
                    items.slice(after).forEach(x => { x.status = 'failed'; x.fileId = null; x.reason = reason; });
                    this.renderFiles();
                    break;
                }
                start = after;
                prepared = n.data.uploads;
            }
            return summary;
        }

        // Retry the files that didn't upload, using the files already chosen.
        async retryFailed(failed) {
            const f = this.form;
            this.setSaving(true);
            let summary = null;
            // Files that already have a record: fresh link (or "it's already there"), then upload, 3 at a time.
            const prepared = failed.filter(x => x.fileId);
            const oks = await runLimited(prepared.map(item => async () => {
                if (!isOnline() && !(await this.waitForOnline(60000))) { item.reason = 'offline'; return false; }
                const r = await this.call('retryFile', item.fileId);
                if (!r.ok) { item.reason = r.code === 'UPLOADS_PAUSED' ? 'busy' : isOnline() ? 'failed' : 'offline'; return false; }
                if (r.data.state === 'saved') return true;
                return this.sendFile(item, r.data.uploadUrl);
            }), UPLOAD_PARALLEL);
            summary = (await this.confirmFiles(prepared, oks)) || summary;
            // Files that never got that far are prepared in batches first.
            const unprepared = failed.filter(x => !x.fileId);
            if (unprepared.length) {
                summary = (await this.uploadInBatches(f.memoryId, unprepared, [])) || summary;
            }
            if (!summary) {
                const c = await this.call('getChild', f.childId);
                if (c.ok) summary = c.data;
            }
            if (summary) this.updateChild(summary);
            this.setSaving(false);
            this.renderSaved(failed.filter(x => x.status !== 'done'));
        }

        // failed: file items that still didn't upload (each with a .reason).
        renderSaved(failed = []) {
            const f = this.form;
            const child = this.child(f.childId);
            const sheet = this.$sheet;
            const n = failed.length;
            const nothingSaved = n > 0 && !f.files.some(x => x.status === 'done') && !f.story.trim();
            const failNote = n
                ? this.alertHtml(n + ' file' + (n > 1 ? 's' : '') + ' didn\'t upload', this.failureMessage(failed, nothingSaved),
                    failed.map(x => ({ name: x.name, note: REASONS[x.reason] || REASONS.failed }))) +
                  '<div class="row" style="justify-content:center"><button class="pill sage" data-act="retry">Try ' + (n > 1 ? 'them' : 'it') + ' again</button></div>'
                : '<p class="muted">Thank you for keeping this little moment.</p>';
            const old = sheet.querySelector('form, .success');
            old.outerHTML = '<div class="success"><p class="eyebrow">' + (nothingSaved ? 'Almost there' : 'Saved') + '</p><h2>' +
                (nothingSaved ? 'Nearly saved to ' : 'Saved to ') + esc(child.firstName) + '\'s garden</h2>' + failNote +
                '<p class="small muted" style="margin-top:10px">' + child.usage.photos + ' of ' + this.data.limits.MAX_PHOTOS + ' photos · ' + child.usage.recordings + (child.usage.recordings === 1 ? ' recording' : ' recordings') + '</p>' +
                '<div class="row" style="justify-content:center"><button class="pill" data-act="another">Add another memory</button><button class="pill light" data-act="done">Back to garden</button></div></div>';
            this.bind(sheet.querySelector('.success'), {
                retry: (e, el) => {
                    sheet.querySelectorAll('.success button').forEach(b => { b.disabled = true; });
                    el.textContent = 'Trying again…';
                    this.retryFailed(failed);
                },
                another: () => {
                    const keepChild = f.childId;
                    const keepDate = f.memoryDate;
                    this.form = null;
                    this.childId = keepChild;
                    this.openMemoryForm({});
                    this.form.memoryDate = keepDate;
                    const w = this.$sheet.querySelector('#when');
                    if (w) setPickerValue(w, keepDate);
                },
                done: () => { this.childId = f.childId; this.closeModal(); }
            });
        }

        // ---------- voice recorder ----------

        startRecorderPanel() {
            const box = this.$sheet && this.$sheet.querySelector('#recorder');
            if (!box || this.rec) return;
            if (!navigator.mediaDevices || !window.MediaRecorder) {
                box.innerHTML = '<div class="recorder"><p class="small">Recording isn\'t supported in this browser. You can record a voice memo on your phone and choose it with "Choose files".</p></div>';
                return;
            }
            this.rec = { chunks: [], seconds: 0, state: 'idle' };
            box.innerHTML = '<div class="recorder"><p class="eyebrow">Voice note</p><div class="rec-time" id="rt">0:00</div>' +
                '<button type="button" class="rec-btn" id="rb" aria-label="Start recording">' + ICON.mic + '</button>' +
                '<p class="small muted" id="rs">Tap to start. Up to 90 seconds.</p><div id="rp"></div></div>';
            box.querySelector('#rb').addEventListener('click', () => (this.rec && this.rec.state === 'recording' ? this.stopRecorder() : this.beginRecording()));
        }

        async beginRecording() {
            const box = this.$sheet.querySelector('#recorder');
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
                const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
                this.rec = { chunks: [], seconds: 0, state: 'recording', stream, mr, mime: mr.mimeType || mime };
                mr.ondataavailable = e => { if (e.data && e.data.size) this.rec.chunks.push(e.data); };
                mr.onstop = () => this.finishRecording();
                mr.start(1000);
                const btn = box.querySelector('#rb');
                btn.classList.add('on');
                btn.setAttribute('aria-label', 'Stop recording');
                box.querySelector('#rs').textContent = 'Recording… tap to stop.';
                this.rec.timer = setInterval(() => {
                    this.rec.seconds += 1;
                    const t = box.querySelector('#rt');
                    if (t) t.textContent = minutes(this.rec.seconds);
                    if (this.rec.seconds >= this.data.limits.MAX_RECORDING_SECONDS_EACH) this.stopRecorder();
                }, 1000);
            } catch (e) {
                this.rec = null;
                box.innerHTML = '<div class="recorder"><p class="small">We couldn\'t use the microphone. Please allow microphone access, or record a voice memo on your phone and choose it with "Choose files".</p></div>';
            }
        }

        stopRecorder(discard) {
            const rec = this.rec;
            if (!rec) return;
            clearInterval(rec.timer);
            if (discard) rec.discard = true;
            if (rec.mr && rec.mr.state !== 'inactive') rec.mr.stop();
            else if (discard) this.rec = null;
            if (rec.stream) rec.stream.getTracks().forEach(t => t.stop());
        }

        finishRecording() {
            const rec = this.rec;
            this.rec = null;
            if (!rec || rec.discard || !this.form) return;
            const type = (rec.mime || 'audio/webm').split(';')[0];
            const ext = type.includes('mp4') ? 'm4a' : 'webm';
            const blob = new Blob(rec.chunks, { type });
            const file = new File([blob], 'voice-note-' + localISO(new Date()) + '.' + ext, { type });
            const box = this.$sheet && this.$sheet.querySelector('#recorder');
            if (box) box.innerHTML = '';
            this.addFiles([file]).then(() => {
                const item = this.form && this.form.files.find(x => x.file === file);
                if (item && (!item.duration || !Number.isFinite(item.duration))) { item.duration = rec.seconds; this.renderFiles(); this.updateSave(); }
            });
        }

        // ---------- memories ----------

        async openMemories() {
            this.view = 'memories';
            this.mem = { childId: this.childId, items: [], hasMore: false, filter: 'all', loading: true, editing: null };
            this.renderMemories();
            await this.loadMoreMemories();
        }

        async loadMoreMemories() {
            const m = this.mem;
            m.loading = true;
            this.renderMemories();
            const r = await this.call('listMemories', { childId: m.childId, skip: m.nextSkip || 0 });
            m.loading = false;
            if (!r.ok) { this.toast(r.message); this.renderMemories(); return; }
            m.items = m.items.concat(r.data.memories);
            m.hasMore = r.data.hasMore;
            m.nextSkip = r.data.nextSkip !== undefined ? r.data.nextSkip : m.items.length;
            this.renderMemories();
        }

        renderMemories() {
            const m = this.mem;
            const child = this.child(m.childId);
            const locked = this.isLocked(child);
            const tabs = [['all', 'All'], ['photo', 'Photos'], ['video', 'Videos'], ['voice', 'Voice'], ['story', 'Stories']];
            const shown = m.items.filter(mem => {
                if (m.filter === 'all') return true;
                if (m.filter === 'story') return Boolean(mem.story);
                return mem.files.some(fl => fl.kind === m.filter);
            });
            const cards = shown.map(mem => {
                const files = m.filter === 'all' || m.filter === 'story' ? mem.files : mem.files.filter(fl => fl.kind === m.filter);
                const heading = mem.promptTitle || mem.title; // no P000 number for families
                const tiles = files.map(fl => '<div class="tile-wrap"><button class="tile" data-act="open" data-id="' + esc(fl._id) + '" style="' + (fl.thumb ? 'background-image:url(' + fl.thumb + ')' : '') + '" aria-label="Open ' + esc(fl.fileName) + '">' +
                    (fl.thumb ? '' : fl.kind === 'voice' ? ICON.mic : fl.kind === 'video' ? ICON.video : ICON.image) +
                    (fl.kind !== 'photo' && fl.durationSec ? '<span class="dur">' + minutes(fl.durationSec) + '</span>' : '') + '</button>' +
                    (locked ? '' : '<button class="del" data-act="del" data-id="' + esc(fl._id) + '" aria-label="Delete ' + esc(fl.fileName) + '">' + ICON.trash + '</button>') + '</div>').join('');
                const editing = m.editing === mem._id;
                const story = editing
                    ? '<div class="field"><label for="es">Your words</label><textarea id="es">' + esc(mem.story) + '</textarea></div><div class="row"><button class="pill" data-act="save-story" data-id="' + esc(mem._id) + '">Save</button><button class="pill light" data-act="cancel-story">Cancel</button></div>'
                    : (mem.story ? '<p class="story">' + esc(mem.story) + '</p>' : '') +
                      (locked ? '' : '<button class="link" data-act="edit-story" data-id="' + esc(mem._id) + '">' + (mem.story ? 'Edit words' : 'Add words') + '</button>');
                return '<article class="card memory"><p class="when">' + esc(niceDate(mem.memoryDate)) + '</p><h3>' + esc(heading) + '</h3>' + story +
                    (tiles ? '<div class="tiles">' + tiles + '</div>' : '') + '</article>';
            }).join('');

            this.$app.innerHTML = '<div class="wrap"><h1 class="page-title">' + esc(child.firstName) + '\'s memories</h1>' +
                '<p class="muted">' + child.usage.photos + ' of ' + this.data.limits.MAX_PHOTOS + ' photos · ' + child.usage.recordings + ' of ' + this.data.limits.MAX_RECORDINGS + ' videos &amp; voice notes</p>' +
                (locked ? '<div class="notice" style="margin-top:12px">' + ICON.lock + '<div>' + esc(child.firstName) + '\'s book has been requested, so these memories can\'t be changed. Contact the Heyday team if something needs fixing.</div></div>' : '') +
                '<div class="tabs" role="tablist">' + tabs.map(([k, label]) => '<button class="tab" role="tab" data-act="tab" data-k="' + k + '" aria-selected="' + (m.filter === k) + '">' + label + '</button>').join('') + '</div>' +
                (cards || (m.loading ? '' : '<div class="card"><p class="muted">Nothing here yet. Memories you save will appear here.</p></div>')) +
                (m.loading ? '<div class="loading" style="height:120px;min-height:0"><div class="spinner"></div></div>' : m.hasMore ? '<div class="row" style="justify-content:center"><button class="pill light" data-act="more">Show more</button></div>' : '') +
                '</div>';
            this.decorate('inner');

            this.bind(this.$app, {
                back: () => { this.view = 'home'; this.render(); },
                tab: (e, el) => { m.filter = el.getAttribute('data-k'); this.renderMemories(); },
                more: () => this.loadMoreMemories(),
                open: (e, el) => this.openFile(el.getAttribute('data-id')),
                del: (e, el) => this.removeFile(el.getAttribute('data-id')),
                'edit-story': (e, el) => { m.editing = el.getAttribute('data-id'); this.renderMemories(); const t = this.$app.querySelector('#es'); if (t) t.focus(); },
                'cancel-story': () => { m.editing = null; this.renderMemories(); },
                'save-story': async (e, el) => {
                    const id = el.getAttribute('data-id');
                    const text = this.$app.querySelector('#es').value;
                    el.disabled = true;
                    const r = await this.call('updateStory', { memoryId: id, story: text });
                    if (!r.ok) { el.disabled = false; return this.toast(r.message); }
                    const mem = m.items.find(x => x._id === id);
                    if (mem) mem.story = r.data.story;
                    m.editing = null;
                    this.toast('Saved');
                    this.renderMemories();
                }
            });
        }

        async openFile(fileId) {
            const sheet = this.openModal('<div class="loading" style="height:200px"><div class="spinner"></div></div>');
            const r = await this.call('getFileLink', fileId);
            if (!this.$layer.classList.contains('open')) return;
            if (!r.ok) { sheet.innerHTML = '<p class="form-error">' + esc(r.message) + '</p>'; return; }
            const { url, kind, fileName } = r.data;
            const media = kind === 'photo' ? '<img src="' + esc(url) + '" alt="' + esc(fileName) + '">'
                : kind === 'video' ? '<video src="' + esc(url) + '" controls playsinline></video>'
                : '<audio src="' + esc(url) + '" controls></audio>';
            this.openModal('<p class="eyebrow">' + esc(fileName) + '</p><div class="viewer" style="margin-top:12px">' + media + '</div>');
        }

        async removeFile(fileId) {
            const m = this.mem;
            const child = this.child(m.childId);
            const ok = await this.confirm({ title: 'Delete this file?', body: 'It will be removed from ' + child.firstName + '\'s memories and won\'t be used in the book.', confirmLabel: 'Delete', danger: true });
            if (!ok) return;
            const r = await this.call('deleteFile', fileId);
            if (!r.ok) return this.toast(r.message);
            this.updateChild(r.data.child);
            m.items.forEach(mem => { mem.files = mem.files.filter(fl => fl._id !== fileId); });
            m.items = m.items.filter(mem => mem.files.length || mem.story);
            this.toast('Deleted');
            this.renderMemories();
        }

        // ---------- book ----------

        async openBook() {
            const child = this.child();
            const fam = this.data.family;
            const needsPurchase = !child.bookPaid && !(fam.bookCredits > 0);
            const ok = await this.confirm({
                title: 'Ready to make ' + child.firstName + '\'s book?',
                body: needsPurchase
                    ? 'First you\'ll pay the rest of ' + child.firstName + '\'s book. Once your order is paid, come back here and tap "Create My Book Now" again. After you request the book, you won\'t be able to add or remove ' + child.firstName + '\'s memories.'
                    : 'Once you request ' + child.firstName + '\'s book, you won\'t be able to add or remove their memories. Your other children aren\'t affected.',
                confirmLabel: needsPurchase ? 'Pay for the book' : 'Request my book'
            });
            if (!ok) return;
            // Always ask the server: it remembers this child, so the paid book is credited to them.
            this.renderLoading(needsPurchase ? 'Opening the book checkout…' : 'Sending your request…');
            const r = await this.call('requestBook', child._id);
            if (!r.ok) { this.render(); return this.toast(r.message); }
            if (r.data.needsBook) { this.render(); return this.goToBook(r.data.bookUrl); }
            this.updateChild(r.data.child);
            this.render();
            const sheet = this.openModal('<div class="success"><p class="eyebrow">Request sent</p><h2>' + esc(child.firstName) + '\'s book is on its way</h2>' +
                '<p class="muted" style="line-height:1.55">Your request is with the Heyday team. We\'ll start putting the book together and be in touch soon.</p>' +
                '<div class="row" style="justify-content:center"><button class="pill" data-act="ok">Back to garden</button></div></div>', { narrow: true });
            this.bind(sheet, { ok: () => this.closeModal() });
        }

        goToBook(url) {
            const target = url || this.data.bookProductUrl;
            if (!target) return this.toast('Please contact the Heyday team to buy your book.');
            this.dispatchEvent(new CustomEvent('navigate', { detail: { url: target } }));
        }

        // ---------- add child ----------

        openBuyPackage() {
            const urls = this.data.packageUrls || {};
            const btn = (p, label, cls) => urls[p] ? '<button class="pill ' + cls + ' block" data-act="buy-' + p + '">' + label + '</button>' : '';
            const sheet = this.openModal('<div><p class="eyebrow">Family</p><h2>Add another child</h2>' +
                '<p class="muted" style="line-height:1.55">Each child has their own Heyday package. Choose one below. Once your order is paid, come back here and tap "Add a child" again.</p>' +
                '<div class="row" style="flex-direction:column;gap:10px;margin-top:16px">' +
                btn('A', 'Package A · book included', '') +
                btn('B', 'Package B · pay the rest of the book later', 'light') +
                (urls.A || urls.B ? '' : '<p class="small muted">Please contact the Heyday team to add another child.</p>') +
                '</div></div>', { narrow: true });
            const go = p => { this.closeModal(); this.dispatchEvent(new CustomEvent('navigate', { detail: { url: urls[p] } })); };
            this.bind(sheet, { 'buy-A': () => go('A'), 'buy-B': () => go('B') });
        }

        // Only asked when the family has both a Package A and a Package B left to use.
        packageField(id) {
            const free = (this.data && this.data.family && this.data.family.freeSlots) || {};
            if (!(free.A > 0 && free.B > 0)) return '';
            return '<div class="field"><label for="' + id + '">Which package is this child for? <span class="req">*</span></label><select id="' + id + '">' +
                '<option value="" disabled selected>Choose…</option><option value="A">Package A · book included</option>' +
                '<option value="B">Package B · pay the rest of the book later</option></select></div>';
        }

        openAddChild() {
            // Every child needs their own paid package. None left: offer to buy one.
            if (!this.data.canAddChild) return this.openBuyPackage();
            const sheet = this.openModal('<form id="ac" novalidate><p class="eyebrow">Family</p><h2>Add a child</h2>' +
                '<div class="field"><label for="acn">First name <span class="req">*</span></label><input type="text" id="acn" maxlength="30"></div>' +
                pickerField('date', 'acb', { label: 'Birthday (optional)', max: localISO(new Date()), clearable: true }) +
                this.packageField('acp') +
                '<p class="form-error" id="acerr" role="alert"></p><div class="row"><button class="pill block" type="submit">Add child</button></div></form>', { narrow: true });
            wirePickers(sheet);
            sheet.querySelector('#ac').addEventListener('submit', async e => {
                e.preventDefault();
                const name = sheet.querySelector('#acn').value.trim();
                const err = sheet.querySelector('#acerr');
                const pk = sheet.querySelector('#acp');
                const packageType = pk ? pk.value : '';
                if (!name) { err.textContent = 'Please add a first name.'; return; }
                if (pk && !packageType) { err.textContent = 'Please choose a package.'; return; }
                const btn = sheet.querySelector('button[type=submit]');
                btn.disabled = true;
                const r = await this.call('addChild', { firstName: name, birthday: sheet.querySelector('#acb').value, packageType });
                if (!r.ok) { err.textContent = r.message; btn.disabled = false; return; }
                this.data.children.push(r.data);
                const free = this.data.family.freeSlots || {};
                if (free[r.data.package] > 0) free[r.data.package] -= 1;
                this.data.canAddChild = (free.A || 0) + (free.B || 0) > 0;
                this.childId = r.data._id;
                storageSet('heyday-child', this.childId);
                this.closeModal();
                this.render();
                this.toast(r.data.firstName + ' has been added');
            });
        }

        // ---------- reminders ----------

        nextOccurrence(day, time) {
            const [h, mi] = time.split(':').map(Number);
            const d = new Date();
            d.setHours(h, mi, 0, 0);
            let add = (day - d.getDay() + 7) % 7;
            if (add === 0 && d < new Date()) add = 7;
            d.setDate(d.getDate() + add);
            return d;
        }

        calendarLinks(day, time) {
            const start = this.nextOccurrence(day, time);
            const end = new Date(start.getTime() + 15 * 60000);
            const stamp = x => x.getFullYear() + String(x.getMonth() + 1).padStart(2, '0') + String(x.getDate()).padStart(2, '0') + 'T' +
                String(x.getHours()).padStart(2, '0') + String(x.getMinutes()).padStart(2, '0') + '00';
            const utc = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
            const url = this.data.portalUrl || window.location.href.split('#')[0];
            const title = 'Heyday – this week\'s prompt';
            const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Heyday//Members Portal//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
                'UID:heyday-weekly-' + Date.now() + '@heyday-journal.com', 'DTSTAMP:' + utc, 'DTSTART:' + stamp(start), 'DTEND:' + stamp(end),
                'RRULE:FREQ=WEEKLY', 'SUMMARY:' + title, 'DESCRIPTION:Open this week\'s prompt and keep a little moment: ' + url, 'URL:' + url,
                'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:' + title, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
            const google = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) +
                '&dates=' + stamp(start) + '/' + stamp(end) + '&recur=' + encodeURIComponent('RRULE:FREQ=WEEKLY') +
                '&details=' + encodeURIComponent('Open this week\'s prompt: ' + url);
            return { ics, google };
        }

        openReminders() {
            const fam = this.data.family;
            const dayOpts = DAY_NAMES.map((n, i) => '<option value="' + i + '"' + (i === Number(fam.reminderDay) ? ' selected' : '') + '>' + n + '</option>').join('');
            const sheet = this.openModal('<p class="eyebrow">Weekly reminder</p><h2>A gentle nudge each week</h2>' +
                '<p class="muted" style="margin-top:8px;line-height:1.5">A new prompt arrives every Monday. Pick a time that suits your family and we\'ll remind you.</p>' +
                '<div class="two"><div class="field"><label for="rd">Day</label><select id="rd">' + dayOpts + '</select></div>' +
                pickerField('hour', 'rtm', { label: 'Time', value: fam.reminderTime || '09:00' }) + '</div>' +
                '<div class="field"><span class="lbl">Add it to your phone\'s calendar (free)</span><div class="row" style="margin-top:4px">' +
                '<button class="pill sage" data-act="ics">Apple / Outlook calendar</button><button class="pill light" data-act="gcal">Google Calendar</button></div></div>' +
                '<label class="field" style="flex-direction:row;align-items:center;gap:12px;margin-top:20px"><input type="checkbox" id="rem" ' + (fam.emailReminders ? 'checked' : '') + ' style="width:22px;height:22px">' +
                '<span>Also send me the weekly prompt by e-mail</span></label>' +
                '<p class="form-error" id="rerr" role="alert"></p><div class="row"><button class="pill block" data-act="save">Save</button></div>', { narrow: true });
            wirePickers(sheet);
            const read = () => ({ day: Number(sheet.querySelector('#rd').value), time: sheet.querySelector('#rtm').value || '09:00' });
            this.bind(sheet, {
                ics: () => {
                    const { day, time } = read();
                    const blob = new Blob([this.calendarLinks(day, time).ics], { type: 'text/calendar;charset=utf-8' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = 'heyday-weekly-prompt.ics';
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
                },
                gcal: () => {
                    const { day, time } = read();
                    window.open(this.calendarLinks(day, time).google, '_blank', 'noopener');
                },
                save: async (e, el) => {
                    const { day, time } = read();
                    el.disabled = true;
                    let tz = '';
                    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (x) { tz = ''; }
                    const r = await this.call('setReminders', { emailReminders: sheet.querySelector('#rem').checked, reminderDay: day, reminderTime: time, timezone: tz });
                    if (!r.ok) { el.disabled = false; sheet.querySelector('#rerr').textContent = r.message; return; }
                    Object.assign(fam, r.data);
                    this.closeModal();
                    this.toast('Reminder saved');
                }
            });
        }

        // ---------- admin setup page ----------

        async loadAdmin() {
            this.renderLoading('Checking setup…');
            const r = await this.call('getAdminStatus');
            if (!r.ok) return this.renderError(r.message);
            const s = r.data;
            const dot = ok => '<span class="dot ' + (ok ? 'ok' : 'bad') + '"></span>';
            const fold = (label, items, isOk, row) => {
                const bad = items.filter(x => !isOk(x)).length;
                return '<details class="fold"><summary>' + dot(!bad) + esc(label) + ': ' + (bad ? bad + ' of ' + items.length + ' missing' : 'all ' + items.length + ' OK') + '</summary><ul class="checks">' +
                    items.map(x => '<li>' + dot(isOk(x)) + row(x) + '</li>').join('') + '</ul></details>';
            };
            const settingRow = (x, empty) => '<div><b>' + esc(x.key) + '</b><br><code>' + esc(x.value || empty) + '</code></div>';
            this.$app.innerHTML = '<div class="wrap">' +
                '<div class="grid"><section class="card"><p class="eyebrow">Dropbox</p><h2 style="font-size:30px;margin:8px 0">Connect Dropbox</h2><ul class="checks">' +
                '<li>' + dot(s.dropbox.hasKey) + 'DROPBOX_APP_KEY in Secrets Manager</li>' +
                '<li>' + dot(s.dropbox.hasSecret) + 'DROPBOX_APP_SECRET in Secrets Manager</li>' +
                '<li>' + dot(s.dropbox.connected) + (s.dropbox.connected ? 'Connected' : 'Not connected yet') + '</li></ul>' +
                (s.dropbox.authorizeUrl
                    ? '<p class="small" style="margin-top:14px;line-height:1.5">1. Open Dropbox, log in to the account for the books and tap <b>Allow</b>.<br>2. Copy the code Dropbox shows and paste it below.</p>' +
                      '<div class="row"><button class="pill sage" data-act="authorize">Open Dropbox</button></div>' +
                      '<div class="field"><label for="dc">Code from Dropbox</label><input type="text" id="dc" autocomplete="off"></div>' +
                      '<div class="row"><button class="pill" data-act="connect">' + (s.dropbox.connected ? 'Reconnect' : 'Connect') + '</button>' +
                      (s.dropbox.connected ? '<button class="pill light" data-act="test">Test upload</button>' : '') + '</div>'
                    : '<p class="small muted" style="margin-top:14px">Add the app key and secret to the Secrets Manager first, then refresh.</p>') +
                '<p class="form-error" id="aerr" role="alert"></p></section>' +
                '<section class="card"><p class="eyebrow">Settings</p><h2 style="font-size:30px;margin:8px 0">HeydaySettings</h2>' +
                fold('Settings', s.settings, x => x.ok, x => settingRow(x, 'missing')) +
                fold('Collections', Object.entries(s.counts), ([, v]) => v !== null, ([k, v]) => esc(k) + ': ' + (v === null ? 'missing' : v + ' items')) + '</section>' +
                '<section class="card"><p class="eyebrow">Families</p><h2 style="font-size:30px;margin:8px 0">Add by hand</h2>' +
                '<p class="small" style="line-height:1.5">Give a family a package or a book without an order (a gift, a phone order or a fix). ' +
                'A package lets them add one more child. A book pays the rest of the book for the Package B child who tapped "Create My Book", otherwise it is kept as a spare.</p>' +
                '<form id="abh" novalidate><div class="field"><label for="abe">Family\'s e-mail (the one they log in with)</label><input type="email" id="abe" autocomplete="off"></div>' +
                '<div class="field"><label for="abi">Add</label><select id="abi"><option value="A">Package A (book included)</option><option value="B">Package B (book paid later)</option><option value="book">Book (rest of a Package B book)</option></select></div>' +
                '<div class="row"><button type="submit" class="pill" id="abgo">Add</button></div><p class="form-error" id="aberr" role="alert"></p><p class="small" id="abok"></p></form></section>' +
                '<section class="card"><p class="eyebrow">Funeral home portal</p><h2 style="font-size:30px;margin:8px 0">Funeral portal setup</h2>' +
                '<p class="small" style="line-height:1.5">Creates the Funeral collections in the CMS (admin-only), the stage list and the funeral settings. Safe to run again.</p>' +
                '<div class="row"><button class="pill" data-act="fsetup">Set up funeral portal</button><button class="pill light" data-act="fsync">Run checks now</button></div>' +
                '<p class="form-error" id="ferr" role="alert"></p><div id="fstatus" class="small muted" style="margin-top:12px">Checking…</div></section></div></div>';
            this.decorate('admin');
            const err = this.$app.querySelector('#aerr');
            const abh = this.$app.querySelector('#abh');
            if (typeof enhanceSelects === 'function') enhanceSelects(abh);
            abh.addEventListener('submit', async e => {
                e.preventDefault();
                const go = abh.querySelector('#abgo'), aerr = abh.querySelector('#aberr'), aok = abh.querySelector('#abok');
                aerr.textContent = ''; aok.textContent = '';
                const email = abh.querySelector('#abe').value.trim();
                const item = abh.querySelector('#abi').value;
                const label = { A: 'Package A', B: 'Package B', book: 'a book' }[item];
                if (!window.confirm('Add ' + label + ' to ' + email + '?')) return;
                go.disabled = true;
                const res = await this.call('addByHand', { email, item });
                go.disabled = false;
                if (!res.ok) { aerr.textContent = res.message; return; }
                const d = res.data;
                aok.textContent = 'Added ' + label + ' to ' + (d.familyCode ? d.familyCode + ' (' + d.email + ')' : d.email) +
                    '. Free now: Package A × ' + d.freeSlots.A + ', Package B × ' + d.freeSlots.B + ', spare books × ' + d.bookCredits + '.';
                this.toast('Added');
            });
            const ferr = this.$app.querySelector('#ferr');
            const fstatus = this.$app.querySelector('#fstatus');
            let fstate = null;
            const showLog = log => '<ul class="checks">' + log.map(l => '<li>' + dot(!/FAILED/.test(l)) + esc(l) + '</li>').join('') + '</ul>';
            const showFuneral = (st, log) => {
                fstate = st;
                fstatus.innerHTML = (log && log.length ? showLog(log) : '') +
                    fold('Collections', st.collections, c => c.count !== null, c => esc(c.id) + ': ' + (c.count === null ? 'missing' : c.count + ' items')) +
                    fold('Settings', st.settings, x => x.ok, x => settingRow(x, 'empty'));
            };
            this.call('getFuneralSetup').then(fr => { if (fr.ok) showFuneral(fr.data); else fstatus.textContent = fr.message; });
            this.bind(this.$app, {
                fsetup: async (e, el) => {
                    ferr.textContent = '';
                    el.disabled = true;
                    // One collection per call, so no single call runs into the Wix time limit.
                    const log = [];
                    const missing = fstate ? fstate.collections.filter(c => c.count === null).map(c => c.id) : [];
                    for (let i = 0; i < missing.length; i++) {
                        fstatus.innerHTML = showLog(log) + '<p>Creating ' + esc(missing[i]) + ' (' + (i + 1) + ' of ' + missing.length + ')…</p>';
                        const r1 = await this.call('runFuneralSetup', missing[i]);
                        log.push(r1.ok ? r1.data.log[0] : missing[i] + ': FAILED (' + r1.message + ')');
                    }
                    fstatus.innerHTML = showLog(log) + '<p>Adding stages and settings…</p>';
                    const res = await this.call('runFuneralSetup', 'finish');
                    el.disabled = false;
                    if (!res.ok) { ferr.textContent = res.message; fstatus.innerHTML = showLog(log); return; }
                    showFuneral(res.data.status, log.concat(res.data.log));
                    this.toast(log.concat(res.data.log).some(l => /FAILED/.test(l)) ? 'Some steps failed' : 'Funeral portal set up');
                },
                fsync: async (e, el) => {
                    ferr.textContent = '';
                    el.disabled = true;
                    const res = await this.call('runFuneralSync');
                    el.disabled = false;
                    if (!res.ok) { ferr.textContent = res.message; return; }
                    this.toast('Checked ' + res.data.orders + ' orders');
                },
                refresh: () => this.loadAdmin(),
                authorize: () => window.open(s.dropbox.authorizeUrl, '_blank', 'noopener'),
                connect: async (e, el) => {
                    const code = this.$app.querySelector('#dc').value.trim();
                    if (!code) { err.textContent = 'Paste the code from Dropbox first.'; return; }
                    el.disabled = true;
                    const res = await this.call('connectDropbox', code);
                    if (!res.ok) { el.disabled = false; err.textContent = res.message; return; }
                    this.toast('Dropbox connected');
                    this.loadAdmin();
                },
                test: async (e, el) => {
                    el.disabled = true;
                    const res = await this.call('testDropbox');
                    el.disabled = false;
                    if (!res.ok) { err.textContent = res.message; return; }
                    this.toast(res.data.ok ? 'Test file saved in Dropbox' : 'Test file not found');
                }
            });
        }
    }

    customElements.define('heyday-portal', HeydayPortal);
})();
