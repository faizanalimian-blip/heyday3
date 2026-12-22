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
 * The look follows the client's mockup screens (screens/01–05).
 */
(function () {
    if (customElements.get('funeral-portal')) return;

    const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=DM+Sans:wght@400;500;600;700&display=swap';
    // The client's book fonts, for the previews in step 3.
    const BOOK_FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Glory&family=Josefin+Slab&family=Noto+Serif+Display&family=Nunito&family=Petit+Formal+Script&family=Playfair&family=Poppins&family=Quicksand&family=Sulphur+Point&display=swap';
    const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const UPLOAD_PARALLEL = 3;
    const UPLOAD_TRIES = 3;
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const KINDS = [
        { k: 'photo', label: 'Photos', short: 'Photos', icon: 'image', accept: 'image/*,.heic,.heif,.HEIC,.HEIF', tag: 'Favourite moments, ready for their next chapter.', hint: 'Images · {limit} · Up to 150 MB each' },
        { k: 'video', label: 'Videos', short: 'Videos', icon: 'video', accept: 'video/*', tag: 'Speeches, celebrations and moving moments.', hint: 'Videos · {limit} · Up to 150 MB each' },
        { k: 'audio', label: 'Voice recordings & audio', short: 'Recordings', icon: 'mic', accept: 'audio/*,.m4a,.mp3,.wav,.aac', tag: 'Voices, songs and messages worth keeping.', hint: 'Audio, e.g. voice messages or songs · {limit} · Up to 150 MB each' },
        { k: 'story', label: 'Stories', short: 'Stories', icon: 'pen', accept: '.doc,.docx,.pdf,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document', exts: ['doc', 'docx', 'pdf'], tag: 'A life story, memories or a eulogy, in their own words.', hint: 'Word (.doc, .docx) or PDF · Up to 150 MB each' },
        { k: 'artefact', label: 'Artefacts & Memorabilia', short: 'Artefacts', icon: 'box', accept: 'image/*,application/pdf,.pdf,.heic,.heif', tag: 'Letters, certificates and treasured keepsakes.', hint: 'Scans or photos · PDF or images · Up to 150 MB each' }
    ];
    const STAGE_CLASS = {
        'draft': 'st-draft', 'submitted': 'st-sub', 'content-received': 'st-sub', 'in-production': 'st-prod',
        'ready-for-review': 'st-review', 'changes-requested': 'st-changes', 'final-approval': 'st-appr', 'completed': 'st-done'
    };
    const NOTE_HINT = 'Add a note, e.g. John, the son, giving his speech';

    const ICONS = {
        orders: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 3.5h6v3H9z"/><path d="M9 11h6M9 15h4"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.4"/><path d="M12 17h.01"/>',
        book: '<path d="M3 5.6c2.6-1 5.6-.9 9 1 3.4-1.9 6.4-2 9-1V19c-2.6-1-5.6-.9-9 1-3.4-1.9-6.4-2-9-1z"/><path d="M12 6.6V20"/>',
        image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8.5 8.5"/>',
        video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3"/>',
        mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
        pen: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>',
        box: '<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12h17M11 12v2h2v-2"/>',
        leaf: '<path d="M5.5 19C5 11 10 5.5 20 4.5c-.5 9.5-5.5 15-14 14.5"/><path d="M5.5 19l8.5-8.5"/>',
        heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
        lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
        users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.6c1.6.6 2.7 2.1 3 4.4"/>',
        upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
        download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
        right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
        left: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
        check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        logout: '<path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10"/><path d="M9 12h11M16 8l4 4-4 4"/>',
        external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
        minus: '<path d="M5 12h14"/>',
        trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
        file: '<path d="M7 3.5h7l4.5 4.5v12a.5.5 0 0 1-.5.5H7a.5.5 0 0 1-.5-.5v-16a.5.5 0 0 1 .5-.5z"/><path d="M14 3.5V8h4.5"/>',
        chevron: '<path d="M6 9l6 6 6-6"/>',
        link: '<path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1 1"/><path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1-1"/>'
    };
    const ic = (name, size) => '<svg class="ic" viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDate = d => { if (!d) return '–'; const x = new Date(d); return isNaN(x) ? '–' : x.getDate() + ' ' + MONTHS[x.getMonth()] + ' ' + x.getFullYear(); };
    const fmtTime = d => { if (!d) return ''; const x = new Date(d); if (isNaN(x)) return ''; const h = x.getHours(), m = ('0' + x.getMinutes()).slice(-2); return x.getDate() + ' ' + MONTHS[x.getMonth()] + ', ' + ((h % 12) || 12) + ':' + m + (h < 12 ? ' am' : ' pm'); };
    const initials = s => String(s || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const mb = b => (b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
    const mins = s => { s = Math.round(s || 0); return s ? Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2) : ''; };
    const pill = (key, title) => '<span class="pill ' + (STAGE_CLASS[key] || '') + '">' + esc(title) + '</span>';
    const busyStates = ['waiting', 'uploading', 'saving'];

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
        const scale = Math.min(1, 360 / Math.max(w, h));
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
:host{display:block;width:100%;min-height:100vh;--bg:#f6f5f0;--side:#f9f8f4;--card:#fffefa;--btn:#535d45;--btn2:#454e39;--active:#eaece1;--green:#edf0e5;--green2:#e3e8d9;--head:#2c2c2c;--ink:#3d3d38;--muted:#7c796f;--soft:#9a978c;--line:#e8e5db;--line2:#dedbd0;--warm:#f8f3e7;--warmline:#ece2c8;--warn:#8a6a22;--warnsoft:#f6eed9;--danger:#a3493f;--dangersoft:#f6e4e0;--serif:"Cormorant Garamond",Georgia,"Times New Roman",serif;--sans:"DM Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
*{box-sizing:border-box}
.root{font-family:var(--sans);background:var(--bg);color:var(--ink);font-size:14.5px;line-height:1.5;min-height:100vh;-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:var(--serif);color:var(--head);font-weight:500;margin:0;line-height:1.12;letter-spacing:-.01em}
button{font-family:inherit;cursor:pointer;color:inherit}
input,select,textarea{font-family:inherit;font-size:15px;color:var(--ink)}
a{color:var(--btn)}
[hidden]{display:none!important}
.ic{flex:none;display:block}
.app{display:grid;grid-template-columns:272px minmax(0,1fr);min-height:100vh}
/* sidebar */
.side{background:var(--side);border-right:1px solid var(--line);padding:34px 22px 22px;display:flex;flex-direction:column;position:sticky;top:0;height:100vh;overflow-y:auto}
.logo{font-family:var(--serif);font-size:54px;font-weight:500;color:var(--head);line-height:.9;letter-spacing:-.03em;padding-left:14px}
.logo small{display:block;font-family:var(--sans);font-size:10px;letter-spacing:.32em;text-transform:uppercase;color:var(--btn);margin-top:12px;font-weight:500}
.home{display:flex;gap:12px;align-items:center;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:18px 10px;margin:30px 0 22px}
.ini{width:42px;height:42px;border-radius:6px;background:var(--active);border:1px solid var(--line2);display:grid;place-items:center;font-family:var(--serif);font-size:26px;color:var(--btn);flex:0 0 42px}
.home b{display:block;font-size:13.5px;color:var(--head);font-weight:600;line-height:1.3}
.home span{font-size:11.5px;color:var(--muted)}
.nav{display:flex;flex-direction:column;gap:4px}
.nav button,.nav a{display:flex;gap:14px;align-items:center;border:0;background:transparent;text-align:left;padding:14px 16px;border-radius:10px;font-size:14.5px;color:var(--ink);text-decoration:none}
.nav .ic{color:#6b6f60}
.nav button:hover,.nav a:hover{background:#f1f0ea}
.nav .on{background:var(--active);font-weight:600;color:var(--head)}
.nav .on::after{content:"";width:6px;height:6px;border-radius:50%;background:var(--btn);margin-left:auto}
.helpcard{margin-top:auto;background:#efeee7;border:1px solid var(--line);border-radius:14px;padding:22px 20px}
.helpcard .ic{color:var(--btn)}
.helpcard h3{font-size:27px;line-height:1.12;margin:16px 0 10px}
.helpcard p{font-size:12.5px;color:var(--muted);margin:0 0 16px;line-height:1.6}
.helpcard a{font-size:13px;font-weight:600;color:var(--head);text-decoration:none;display:inline-flex;gap:8px;align-items:center}
.me{border-top:1px solid var(--line);margin-top:22px;padding-top:18px;display:flex;align-items:center;gap:12px}
.me b{display:block;color:var(--head);font-size:13.5px;font-weight:600}
.me span{font-size:11.5px;color:var(--muted)}
.av{width:40px;height:40px;border-radius:50%;background:#ebe9e1;border:1px solid var(--line2);display:grid;place-items:center;font-size:12px;color:var(--muted);flex:0 0 40px}
.iconbtn{border:0;background:transparent;color:var(--muted);padding:8px;border-radius:8px;margin-left:auto;display:grid;place-items:center}
.iconbtn:hover{background:#efeee7;color:var(--head)}
/* top bar + page */
.mainwrap{min-width:0;display:flex;flex-direction:column}
.topbar{height:84px;display:flex;align-items:center;gap:14px;padding:0 48px;border-bottom:1px solid var(--line);background:#fbfaf6;font-size:14px;color:var(--muted)}
.topbar .sep{color:var(--soft)}
.topbar b{font-weight:500;color:var(--head)}
.topbar button{border:0;background:none;padding:0;font-size:14px;color:var(--muted)}
.topbar button:hover{color:var(--head)}
.topbar .acct{margin-left:auto;display:flex;align-items:center;gap:8px;font-size:12.5px}
.topbar .acct::before{content:"";width:6px;height:6px;border-radius:50%;background:#8b9a74}
.main{padding:56px 68px 70px;width:100%;max-width:1340px}
.back{border:0;background:none;padding:0;display:inline-flex;gap:6px;align-items:center;font-size:13px;color:var(--muted);margin-bottom:34px}
.back:hover{color:var(--head)}
.eyebrow{font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;color:var(--muted);font-weight:500}
.title{font-size:56px;margin:12px 0 14px}
.sub{color:var(--muted);margin:0;font-size:14.5px}
.pagehead{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;margin-bottom:36px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:34px 36px;margin-bottom:26px}
.card h2{font-size:34px}
.card .lede{color:var(--muted);font-size:14px;margin:8px 0 0}
.chead{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:26px}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:28px;align-items:start}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.between{justify-content:space-between}
.btn{border:1px solid var(--btn);background:var(--btn);color:#fff;border-radius:8px;padding:15px 24px;font-weight:600;font-size:14px;display:inline-flex;gap:10px;align-items:center;justify-content:center;text-decoration:none;line-height:1.2}
.btn:hover{background:var(--btn2)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn.ghost{background:#fffefa;color:var(--head);border-color:var(--line2);font-weight:500}
.btn.ghost:hover{background:var(--green)}
.btn.sm{padding:9px 14px;font-size:13px}
.btn.wide{width:100%}
.link{border:0;background:none;color:var(--head);font-weight:500;padding:0;font-size:inherit;display:inline-flex;gap:8px;align-items:center;text-decoration:none}
.link.u{text-decoration:underline;color:var(--btn)}
.link.red{color:var(--danger)}
/* status pills */
.pill{display:inline-flex;align-items:center;gap:7px;border-radius:5px;padding:6px 10px;font-size:11.5px;font-weight:500;white-space:nowrap;border:1px solid transparent}
.pill::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}
.st-draft{background:#f0efe9;color:#77746a;border-color:#e4e2d9}.st-sub{background:#f5efe2;color:#7c6a44;border-color:#ebe0c8}.st-prod{background:#eaede3;color:#535d45;border-color:#dbe0cf}
.st-review{background:#f8efd9;color:#8a6a22;border-color:#ecdcb0}.st-changes{background:#f7e5e1;color:#a3493f;border-color:#eccbc4}.st-appr{background:#e6eedf;color:#4d6b3c;border-color:#d3e0c6}.st-done{background:#e6eedf;color:#4d6b3c;border-color:#d3e0c6}
/* orders table */
.tbl{width:100%;border-collapse:collapse;font-size:14px}
.tbl th{text-align:left;font-size:11.5px;color:var(--muted);font-weight:500;padding:18px 16px;background:#f8f7f2;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.tbl th:first-child,.tbl td:first-child{padding-left:28px}
.tbl td{padding:20px 16px;border-bottom:1px solid var(--line);vertical-align:middle;color:var(--ink)}
.tbl tr.click{cursor:pointer}
.tbl tr.click:hover td{background:#faf9f5}
.who{display:flex;gap:14px;align-items:center}
.who .ini{width:36px;height:36px;flex-basis:36px;font-size:21px;border-radius:4px}
.who b{display:block;font-weight:500;color:var(--head);font-size:15px}
.who small{font-size:11.5px;color:var(--muted)}
.rev{font-size:13px;color:var(--muted);display:inline-flex;gap:6px;align-items:center;white-space:nowrap}
.rev.go{color:var(--btn);font-weight:500}
.circ{width:34px;height:34px;border-radius:50%;border:1px solid var(--line2);display:grid;place-items:center;color:var(--muted);background:var(--card)}
.tblcard{padding:0;overflow:hidden}
.tblcard .chead{padding:34px 28px 0;margin-bottom:28px}
.tblfoot{display:flex;gap:10px;align-items:center;padding:18px 28px;font-size:12px;color:var(--muted)}
.filter{display:flex;gap:10px;align-items:center}
.filter select{border:1px solid var(--line2);background:var(--card);border-radius:8px;padding:10px 14px;font-size:13.5px}
.empty{padding:46px 26px;text-align:center;color:var(--muted)}
.quiet{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-top:34px;flex-wrap:wrap}
.quiet span{font-family:var(--serif);font-style:italic;font-size:21px;color:var(--muted);display:inline-flex;gap:12px;align-items:center}
.quiet small{font-size:11px;color:var(--soft)}
/* forms */
.fgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px 32px}
.field{display:flex;flex-direction:column;gap:10px;margin-bottom:24px}
.field label,.lbl{font-size:14px;color:#4d4c46}
.field .hint{font-size:12.5px;color:var(--muted)}
.field input,.field select,.field textarea,.txt{border:1px solid var(--line2);background:var(--card);border-radius:8px;padding:15px 17px;width:100%;font-size:15px}
.field input[readonly]{background:var(--green);border-color:var(--green2);color:#5b6152}
.field textarea,.txt{resize:vertical;line-height:1.55}
.field input:focus,.field select:focus,.field textarea:focus,.txt:focus,.notein:focus{outline:2px solid #c9d0b9;outline-offset:0;border-color:#b9c2a5}
.strip{display:flex;gap:14px;align-items:center;background:var(--green);border-radius:6px;padding:20px 22px;font-size:12.5px;color:#5b6152;margin:4px 0 0}
.strip .ic{color:#6b7560}
.divider{border:0;border-top:1px solid var(--line);margin:36px 0}
.opt{display:flex;gap:16px;align-items:flex-start;border:1px solid var(--line2);border-radius:8px;padding:22px 22px;margin-bottom:14px;background:var(--card);cursor:pointer}
.opt input{position:absolute;opacity:0;width:1px;height:1px}
.opt .box{width:20px;height:20px;border:1.5px solid #8c8a80;border-radius:3px;flex:0 0 20px;margin-top:2px;display:grid;place-items:center;color:#fff;background:var(--card)}
.opt.on{border-color:#b9c2a5;background:#fbfcf8}
.opt.on .box{background:var(--btn);border-color:var(--btn)}
.opt b{display:block;font-size:16px;font-weight:500;color:var(--head)}
.opt span.t{display:block;font-size:15px;color:#55544d;margin-top:6px}
.opt .txt{margin-top:14px}
.opts2{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
.qty{display:flex;gap:8px;align-items:center}
.qty button{width:50px;height:52px;border:1px solid var(--line2);background:var(--card);border-radius:8px;display:grid;place-items:center;color:var(--head)}
.qty button:hover{background:var(--green)}
.field .qty input{width:90px;text-align:center;font-size:17px;padding:13px 8px}
.check{display:flex;gap:14px;align-items:flex-start;background:var(--green);border-radius:8px;padding:18px 20px;cursor:pointer;font-size:14px}
.check input{margin-top:2px;accent-color:var(--btn);width:18px;height:18px;flex:0 0 18px}
.foot{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;margin-top:6px}
.saved{display:inline-flex;gap:6px;align-items:center;font-size:12px;color:var(--muted);margin-right:18px}
.err{background:var(--dangersoft);color:var(--danger);border-radius:8px;padding:11px 14px;font-size:13px;margin:12px 0 0}
.err:empty{display:none}
.ok{background:var(--green);color:var(--btn);border-radius:10px;padding:18px 20px;font-size:14px;display:flex;gap:12px;align-items:center}
.info{background:var(--green);color:#5b6152;border-radius:8px;padding:16px 18px;font-size:13px;display:flex;gap:12px;align-items:center}
.tile{width:58px;height:58px;border-radius:8px;background:var(--green);border:1px solid var(--green2);display:grid;place-items:center;color:var(--btn);margin-bottom:26px}
/* stepper */
.steps{display:flex;align-items:center;gap:18px;margin:44px 0 0;padding:0 0 30px;list-style:none;border-bottom:1px solid var(--line)}
.steps li{display:flex;gap:12px;align-items:center;font-size:14px;color:var(--muted);white-space:nowrap}
.steps li.line{flex:1;height:1px;background:var(--line2);min-width:20px}
.steps .n{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;border:1px solid var(--line2);font-size:11.5px;color:var(--muted);background:var(--card)}
.steps li.cur{color:var(--head)}.steps li.cur .n{background:var(--green);border-color:#c7cfb3;color:var(--btn)}
.steps li.done{color:var(--btn)}.steps li.done .n{background:var(--btn);border-color:var(--btn);color:#fff}
.steps li[data-act]{cursor:pointer}
.wizbody{margin-top:44px}
/* tracker + counts */
.trk{display:flex;align-items:flex-start;margin:38px 0 34px;padding-bottom:4px}
.trk .s{flex:1;min-width:0;padding:0 2px;text-align:center;position:relative;font-size:11.5px;color:var(--soft)}
.trk .s::before{content:"";position:absolute;top:17px;left:-50%;right:50%;height:1px;background:var(--line2)}
.trk .s:first-child::before{display:none}
.trk .s.done::before,.trk .s.cur::before{background:#c7cfb3}
.trk .dot{position:relative;z-index:1;width:34px;height:34px;border-radius:50%;margin:0 auto 12px;display:grid;place-items:center;background:var(--card);border:1px solid var(--line2);font-size:11px}
.trk .s.done{color:#6b7560}
.trk .s.done .dot{background:var(--green);border-color:#d3d9c5;color:#7d8a6a}
.trk .s.cur .dot{background:var(--btn);border-color:var(--btn);color:#fff;box-shadow:0 0 0 5px var(--active)}
.trk .s.cur{color:var(--head);font-weight:500}
.counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));row-gap:14px;background:var(--green);border:1px solid var(--green2);border-radius:10px;padding:24px 10px;margin:0 0 26px}
.counts div{display:flex;gap:8px;align-items:center;justify-content:center;font-size:12px;color:#6b7560;border-left:1px solid #dde2d2;padding:0 6px}
.counts div:nth-child(3n+1){border-left:0}
.counts .ic{color:#8a9478}
.counts b{font-family:var(--serif);font-size:30px;font-weight:500;color:var(--btn);line-height:1}
.proofcta{display:flex;gap:22px;align-items:center;background:var(--warm);border:1px solid var(--warmline);border-radius:10px;padding:28px 26px;flex-wrap:wrap}
.proofcta .ic{color:#8a8673}
.proofcta h3{font-size:31px}
.proofcta p{margin:8px 0 0;font-size:12.5px;color:var(--muted)}
.proofcta>div{flex:1;min-width:220px}.proofcta .btn{margin-left:auto}
.leaf{color:#8a9478}
/* tabs */
.tabs{display:flex;gap:34px;box-shadow:inset 0 -1px 0 var(--line);margin:0 0 34px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tabs button{border:0;background:none;padding:0 0 16px;font-size:14px;color:var(--muted);border-bottom:2px solid transparent;white-space:nowrap;display:inline-flex;gap:8px;align-items:center}
.tabs button.on{color:var(--btn);border-bottom-color:var(--btn)}
.ktabs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 22px}
.ktabs button{border:1px solid transparent;background:none;border-radius:8px;padding:10px 12px;font-size:13.5px;color:var(--muted);display:inline-flex;gap:8px;align-items:center}
.ktabs button.on{background:var(--green);border-color:var(--green2);color:var(--head)}
.ktabs .c{font-size:10.5px;background:var(--active);border-radius:3px;padding:1px 6px;color:var(--btn)}
/* details list */
.dl{margin:0}
.dl dt{font-size:12.5px;color:var(--muted);margin-top:24px}
.dl dt:first-child{margin-top:0}
.dl dd{margin:8px 0 0;color:var(--head);font-size:15px;white-space:pre-wrap}
.aside .card h2{margin-bottom:30px}
.care{background:#eef0e6;border:1px solid var(--green2);border-radius:16px;padding:34px 32px}
.care .ic{color:var(--btn)}
.care h3{font-size:33px;line-height:1.25;margin:20px 0 26px;color:#53584a}
.care a{font-size:14px;color:var(--head);text-decoration:none;display:inline-flex;gap:10px;align-items:center}
.hist{list-style:none;margin:28px 0 0;padding:0}
.hist li{padding:0 0 22px 30px;position:relative;font-size:14px;color:var(--head)}
.hist li::before{content:"";position:absolute;left:2px;top:4px;width:11px;height:11px;border-radius:50%;background:#c7cfb3;box-shadow:0 0 0 4px var(--green)}
.hist li small{color:var(--muted);display:block;font-size:11.5px;margin-top:6px}
.quote{background:var(--side);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin-top:8px;white-space:pre-wrap;font-size:13px;color:var(--ink)}
/* upload zone + file cards */
.drop{border:1px dashed #c9d0b9;background:#f2f4ec;border-radius:10px;padding:44px 24px 34px;text-align:center}
.drop .tile{margin:0 auto 22px}
.drop h3{font-size:36px;color:#5b6650}
.drop p{margin:12px 0 26px;color:#6b7560;font-size:14px}
.drop small{display:block;margin-top:24px;font-size:11.5px;color:var(--soft)}
.drop .btn{cursor:pointer}
.below{font-size:12px;color:var(--muted);margin:16px 0 22px}
.fgrid3{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}
.fcard{border:1px solid var(--line);border-radius:8px;background:var(--card);overflow:hidden;display:flex;flex-direction:column}
.fcard .ph{height:170px;background:var(--green) center/cover no-repeat;display:grid;place-items:center;color:#8a9478;position:relative}
.fcard .ph .tag{position:absolute;left:10px;bottom:10px;background:rgba(255,254,250,.92);border-radius:4px;padding:2px 7px;font-size:10.5px;color:var(--ink)}
.fcard .bd{padding:14px 14px 14px}
.fname{font-size:13.5px;color:var(--head);word-break:break-word;display:flex;gap:8px;align-items:flex-start;justify-content:space-between}
.fmeta{font-size:11px;color:var(--soft);margin-top:4px}
.fmeta .bad{color:var(--danger)}
.note{margin-top:10px;background:var(--warm);border:1px solid var(--warmline);border-radius:6px;padding:8px 10px;font-size:12.5px;white-space:pre-wrap;color:var(--ink)}
.note.empty{background:transparent;border-style:dashed;color:var(--soft)}
.notein{width:100%;resize:vertical;min-height:58px;line-height:1.45;margin-top:10px;border:1px solid var(--warmline);background:var(--warm);border-radius:6px;padding:9px 10px;font-size:12.5px;font-family:inherit}
.bar{height:4px;background:var(--active);border-radius:3px;overflow:hidden;margin-top:10px}
.bar i{display:block;height:100%;background:var(--btn);width:0;transition:width .2s}
.story{border:1px solid var(--line);border-radius:8px;background:var(--card);padding:18px 20px;margin-bottom:12px}
.story h3{font-size:23px;display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.story p{margin:8px 0 0;font-size:13.5px;color:var(--ink);white-space:pre-wrap}
.gap:not(:empty){margin-bottom:16px}
.links{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.links li{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;border:1px solid var(--line);border-radius:8px;background:var(--card);padding:14px 16px}
.links .lk{display:flex;gap:10px;align-items:flex-start;min-width:0}
.links .lk .ic{flex:none;color:#8a9478;margin-top:1px}
.links a{color:var(--btn);word-break:break-all;font-size:14px}
.links .note{margin-top:8px}
.linkadd{text-align:left;padding:30px}
.linkadd h3{font-size:28px}
.info.open{background:var(--warm);border:1px solid var(--warmline);color:var(--ink);align-items:flex-start;margin-bottom:22px}
.info.open b{color:var(--head)}
.track{margin-top:22px;padding-top:20px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:14px 24px;align-items:center;justify-content:space-between}
.track span{font-size:13px;color:var(--muted)}
.track b{display:block;margin-top:4px;font-size:15px;color:var(--head);font-weight:500;word-break:break-all}
.storyadd{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px;align-items:stretch}
.storyadd .drop{padding:30px;margin:0}
.storyadd .drop h3{font-size:28px}
/* preferences */
.prefs{display:grid;grid-template-columns:200px minmax(0,1fr);gap:34px;align-items:start}
.coverframe{border:1px solid var(--line);border-radius:6px;padding:10px;background:var(--card);text-align:center}
.coverframe .ph{height:200px;background:var(--green) center/cover no-repeat;border-radius:2px;display:grid;place-items:center;color:#8a9478}
.coverframe small{display:block;font-size:10.5px;color:var(--soft);margin-top:10px}
.wording{font-size:36px;color:#5b6650;line-height:1.2;margin:14px 0 26px;white-space:pre-wrap;font-weight:500}
.covers{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:12px}
.cover{border:1px solid var(--line);border-radius:8px;padding:6px;background:var(--card);text-align:left;position:relative}
.cover .ph{height:96px;border-radius:4px;background:var(--green) center/cover no-repeat;display:grid;place-items:center;color:#8a9478}
.cover small{display:block;font-size:10.5px;padding:6px 2px 0;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cover.on{border-color:var(--btn);box-shadow:0 0 0 3px var(--active)}
.cover.on::after{content:"✓";position:absolute;top:12px;right:12px;width:22px;height:22px;border-radius:50%;background:var(--btn);color:#fff;font-size:12px;display:grid;place-items:center}
.fonts{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.fontopt{border:1px solid var(--line2);border-radius:8px;padding:18px;background:var(--card);text-align:left;min-width:0}
.fontopt b{display:block;font-size:22px;font-weight:400;color:var(--head);line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fontopt small{font-size:12px;color:var(--muted)}
.fontopt.on{border-color:var(--btn);background:#fbfcf8;box-shadow:0 0 0 3px var(--active)}
/* proof page */
.vbar{display:flex;gap:16px;align-items:center;padding:20px 24px;margin-bottom:24px;flex-wrap:wrap}
.vbar .lbl{display:inline-flex;gap:10px;align-items:center;color:var(--muted);font-size:13px}
.vbar select{border:1px solid var(--line2);background:var(--card);border-radius:8px;padding:11px 14px;font-size:13px}
.vbar .fileinfo{font-size:12px;color:#6b7560}
.vbar .dlink{margin-left:auto;font-size:12.5px;color:var(--head);text-decoration:none;display:inline-flex;gap:8px;align-items:center}
.pgrid{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:28px;align-items:start}
.pane{background:#eef0e7;border:1px solid var(--green2);border-radius:14px;overflow:hidden}
.ptools{display:flex;gap:8px;align-items:center;padding:18px 22px;border-bottom:1px solid var(--green2)}
.ptools .eyebrow{display:inline-flex;gap:8px;align-items:center;margin-right:auto;font-size:9.5px}
.tb{white-space:nowrap;border:1px solid var(--line2);background:var(--card);border-radius:4px;min-width:32px;height:30px;padding:0 8px;display:grid;place-items:center;font-size:11px;color:var(--ink);text-decoration:none}
.tb.fit{background:var(--green2);border-color:#d3d9c5}
.zoomv{font-size:11.5px;min-width:48px;text-align:center;color:var(--ink)}
.stage{min-height:480px;max-height:78vh;overflow:auto;padding:30px;text-align:center}
.stage canvas{display:inline-block;background:#fff;box-shadow:0 2px 14px rgba(40,40,30,.12);max-width:none}
.stage .msg{max-width:440px;margin:60px auto;text-align:left;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:22px}
.pnav{display:flex;gap:18px;align-items:center;justify-content:center;padding:18px;border-top:1px solid var(--green2);font-size:13px;color:#6b7560}
.pnav select{border:1px solid var(--line2);background:var(--card);border-radius:6px;padding:8px 10px}
.pnav button{border:0;background:none;color:#6b7560;padding:6px;border-radius:6px}
.pnav button:disabled{opacity:.3;cursor:default}
.fb h2{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.badge{font-family:var(--sans);font-size:10.5px;background:var(--active);border-radius:4px;padding:4px 8px;color:var(--btn);letter-spacing:0}
.fb .lede{line-height:1.7}
.fbnone{text-align:center;color:#7d8a6a;font-size:13px;padding:34px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin:24px 0}
.fbnone .ic{margin:0 auto 14px;color:#9aa58a}
.fbitem{border-top:1px solid var(--line);padding:16px 0;font-size:13px}
.fbitem small{display:block;color:var(--muted);font-size:11.5px;margin-bottom:6px}
.love{display:flex;gap:20px;align-items:center;padding:30px 30px;flex-wrap:wrap;margin-top:28px}
.love .ic{color:#9aa58a}
.love h3{font-size:29px;color:#5b6650}
.love p{margin:6px 0 0;font-size:11.5px;color:#7d8a6a}
.love .row{margin-left:auto}
/* misc */
.center{min-height:100vh;display:grid;place-items:center;padding:20px}
.center .card{max-width:560px;width:100%}
.center .logo{padding:0;margin-bottom:30px}
.center h2{font-size:36px;margin-bottom:12px}
.center .sub{margin-bottom:24px}
.spin{width:28px;height:28px;border-radius:50%;border:3px solid var(--active);border-top-color:var(--btn);animation:spin 1s linear infinite;margin:0 auto 12px}
@keyframes spin{to{transform:rotate(360deg)}}
.layer{position:fixed;inset:0;background:rgba(30,32,26,.5);z-index:50;display:grid;place-items:center;padding:14px}
.modal{background:var(--card);border-radius:16px;max-width:480px;width:100%;padding:32px;box-shadow:0 20px 60px rgba(0,0,0,.25)}
.modal h2{font-size:32px;margin-bottom:10px}
.modal p{color:var(--muted);margin:0 0 22px}
.modal.ask{max-width:440px}
.modal.ask h2{font-size:28px}
.btn.danger{background:var(--danger);border-color:var(--danger)}
.btn.danger:hover{background:#8c3d34}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%) translateY(20px);background:#2f3329;color:#ecebe3;border-radius:10px;padding:12px 18px;font-size:13.5px;opacity:0;pointer-events:none;transition:.25s;z-index:60;max-width:92vw}
.toast.show{opacity:1;transform:translateX(-50%)}
@media (max-width:1180px){
 .grid2,.pgrid,.storyadd{grid-template-columns:minmax(0,1fr)}
 .main{padding:40px 32px 60px}
 .topbar{padding:0 32px}
 .steps li .t{display:none}.steps li.cur .t{display:inline}
}
@media (max-width:900px){
 .app{grid-template-columns:minmax(0,1fr)}
 .side,.nav,.main,.card,.pane,.stage{min-width:0;max-width:100%}
 .tblcard .chead{padding:24px 20px 0;flex-direction:column}
 .vbar .dlink{margin-left:0}
 .love{padding:24px 20px}
 .side{position:static;height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;padding:14px 16px;gap:10px;border-right:0;border-bottom:1px solid var(--line)}
 .logo{font-size:34px;padding:0}.logo small{display:none}
 .home{border:0;padding:0;margin:0;flex:1;min-width:0}
 .home b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .home .ini{width:34px;height:34px;flex-basis:34px;font-size:20px}
 .ptools .eyebrow{display:none}
 .ptools{justify-content:center}
 .nav{flex-direction:row;width:100%;overflow-x:auto;order:5}
 .nav button,.nav a{white-space:nowrap;padding:9px 12px;font-size:13.5px}
 .nav .on::after{display:none}
 .helpcard{display:none}
 .me{margin:0;border:0;padding:0;gap:4px}.me .whotext{display:none}.me .av{width:34px;height:34px;flex-basis:34px}
 .topbar{height:56px;padding:0 16px;font-size:13px}.topbar .acct{display:none}
 .main{padding:24px 16px 60px}
 .title{font-size:38px}
 .pagehead{flex-direction:column}
 .card{padding:24px 20px}
 .card h2{font-size:28px}
 .fgrid{grid-template-columns:1fr}
 .steps{gap:6px}.steps li.line{min-width:6px}.steps li .t{display:none}.steps li.cur .t{display:inline}
 .counts{grid-template-columns:repeat(2,1fr);row-gap:16px}
 .counts div{border-left:0;justify-content:flex-start;padding-left:14px}
 .trk{flex-direction:column;margin:26px 0}
 .trk .s{display:flex;align-items:center;gap:14px;text-align:left;padding:0 0 14px;font-size:13px}
 .trk .s::before{left:16px;right:auto;top:-14px;width:1px;height:14px}
 .trk .dot{margin:0;flex:0 0 34px}
 .prefs{grid-template-columns:1fr}
 .fonts{grid-template-columns:1fr}
 .opts2{grid-template-columns:1fr}
 .tbl thead{display:none}
 .tbl tr{display:block;border-top:1px solid var(--line);padding:12px 0}
 .tbl td{display:flex;justify-content:space-between;gap:10px;border:0;padding:6px 20px!important}
 .tbl td::before{content:attr(data-l);font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
 .tbl td.nolabel::before{display:none}
 .tbl td.go{display:none}
 .proofcta .btn,.love .row{margin-left:0}
 .stage{min-height:320px;padding:14px}
}`;

    class FuneralPortal extends HTMLElement {
        static get observedAttributes() { return ['session', 'rpc-result', 'open-order']; }

        constructor() {
            super();
            this.root = this.attachShadow({ mode: 'open' });
            this.pending = new Map();
            this.seq = 0;
            this.d = null;          // portal data
            this.view = 'list';     // list | wizard | order | proof
            this.order = null;      // open order (detail)
            this.step = 1;
            this.branch = 'all';
            this.uploads = [];      // files being uploaded in the wizard
            this.noteTimers = {};
            this.viewer = null;
            this.orderTab = 'overview';
            this.kindTab = 'photo';
            this.visit = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        }

        connectedCallback() {
            [[FONT_HREF, 'data-funeral-fonts'], [BOOK_FONTS_HREF, 'data-funeral-book-fonts']].forEach(([href, attr]) => {
                if (document.querySelector('link[' + attr + ']')) return;
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = href;
                link.setAttribute(attr, '');
                document.head.appendChild(link);
            });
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
            this.$app.innerHTML = '<div class="center"><div class="card"><div class="logo">heyday<small>Funeral home portal</small></div>' + html + '</div></div>';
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
            this.centerCard('<div class="eyebrow">Welcome to Heyday</div><h2 style="margin-top:10px">Welcome, ' + esc(String(d.me.name).split(' ')[0]) + '.</h2><p class="sub">Before you start, please read and accept the Heyday sign-up terms. You only do this once.</p>' +
                '<label class="check"><input type="checkbox" id="su"><span>I have read and accept the ' + (d.signupTermsUrl ? '<a href="' + esc(d.signupTermsUrl) + '" target="_blank" rel="noopener">Heyday sign-up terms</a>' : 'Heyday sign-up terms') + '.</span></label>' +
                '<p class="err" id="suerr"></p><div class="row" style="margin-top:22px"><button class="btn" id="sugo" data-act="acceptTerms" disabled>Continue ' + ic('right', 16) + '</button><button class="btn ghost" data-act="logout">Log out</button></div>');
        }

        // ---------- shell ----------

        crumbs() {
            const o = this.order;
            const link = (t, act) => '<button data-act="' + act + '">' + esc(t) + '</button><span class="sep">›</span>';
            if (this.view === 'wizard') return o ? link('Book Orders', 'list') + '<b>' + esc(o.personName || 'New order') + '</b>' : '<b>Create New Order</b>';
            if (this.view === 'order') return link('Book Orders', 'list') + '<b>' + esc(o.personName) + '</b>';
            if (this.view === 'proof') return link('Book Orders', 'list') + '<button data-act="backOrder">' + esc(o.personName) + '</button><span class="sep">›</span><b>Review My Book</b>';
            return '<b>Book Orders</b>';
        }

        render() {
            const d = this.d;
            let page = '';
            if (this.view === 'wizard') page = this.wizardHtml();
            else if (this.view === 'order') page = this.orderHtml();
            else if (this.view === 'proof') page = this.proofHtml();
            else page = this.listHtml();
            const myBranch = d.branches.find(b => b.id === d.me.branchId);
            const creating = this.view === 'wizard' && !(this.order && this.order.number);
            this.$app.innerHTML = '<div class="app"><aside class="side">' +
                '<div class="logo">heyday<small>Funeral home portal</small></div>' +
                '<div class="home"><div class="ini">' + esc((d.home.name || 'H')[0]) + '</div><div><b>' + esc(d.home.name) + '</b><span>' + (d.branches.length ? d.branches.length + (d.branches.length === 1 ? ' branch' : ' branches') : 'Funeral home') + '</span></div></div>' +
                '<nav class="nav">' +
                '<button class="' + (!creating ? 'on' : '') + '" data-act="list">' + ic('orders') + 'Book Orders</button>' +
                '<button class="' + (creating ? 'on' : '') + '" data-act="new">' + ic('plus') + 'Create New Order</button>' +
                '<a href="mailto:' + esc(d.supportEmail) + '">' + ic('help') + 'Support</a></nav>' +
                '<div class="helpcard">' + ic('leaf', 26) + '<h3>A little support, whenever you need it.</h3><p>We\'re here to make everything feel effortless.</p><a href="mailto:' + esc(d.supportEmail) + '">Let\'s talk ' + ic('right', 15) + '</a></div>' +
                '<div class="me"><div class="av">' + esc(initials(d.me.name)) + '</div><div class="whotext"><b>' + esc(d.me.name) + '</b><span>' + esc(myBranch ? myBranch.name : d.home.name) + '</span></div>' +
                '<button class="iconbtn" data-act="logout" aria-label="Log out" title="Log out">' + ic('logout') + '</button></div>' +
                '</aside><div class="mainwrap"><div class="topbar">' + this.crumbs() + '<span class="acct">Your Heyday account</span></div><main class="main">' + page + '</main></div></div>';
            this.afterRender();
        }

        afterRender() {
            if (this.editingContent()) this.renderUploads();
            if (this.view === 'proof') { this.updateViewer(); if (this.viewer && this.viewer.doc) this.drawPage(); }
        }

        // ---------- orders list ----------

        reviewText(o) {
            if (o.stage === 'draft') return '<span class="rev">Draft, not sent yet</span>';
            if (o.stage === 'ready-for-review') return '<span class="rev go">Awaiting review ' + ic('right', 14) + '</span>';
            if (o.stage === 'changes-requested') return '<span class="rev">Changes requested</span>';
            if (o.stage === 'final-approval' || o.stage === 'completed') return '<span class="rev">Approved</span>';
            return '<span class="rev">Not ready</span>';
        }

        listHtml() {
            const d = this.d;
            const hasBranches = d.branches.length > 0;
            let list = d.orders.slice();
            if (hasBranches && this.branch !== 'all') list = list.filter(o => o.branchId === this.branch);
            const rows = list.map(o => '<tr class="click" data-act="open" data-o="' + esc(o.id) + '">' +
                '<td data-l="Memorial book" class="nolabel"><div class="who"><div class="ini">' + esc((o.personName || '?')[0].toUpperCase()) + '</div><div><b>' + esc(o.personName || '(no name yet)') + '</b><small>' + esc(o.number) + (hasBranches && o.branchName ? ' · ' + esc(o.branchName) : '') + (o.unlocked ? ' · Open for more content' : '') + '</small></div></div></td>' +
                '<td data-l="Created by">' + esc(o.staffName || '–') + '</td>' +
                '<td data-l="Date submitted">' + (o.submittedDate ? fmtDate(o.submittedDate) : '<span style="color:var(--soft)">Not submitted</span>') + '</td>' +
                '<td data-l="Production status">' + pill(o.stage, o.stage === 'draft' ? 'Draft' : o.stageTitle) + '</td>' +
                '<td data-l="Book review">' + this.reviewText(o) + '</td>' +
                '<td class="go"><span class="circ">' + ic('right', 15) + '</span></td></tr>').join('');
            return '<div class="pagehead"><div><div class="eyebrow">' + esc(d.home.name) + '</div><h1 class="title">Book Orders</h1>' +
                '<p class="sub">Every memorial book order from your funeral home' + (hasBranches ? ', across all branches' : '') + '.</p></div>' +
                '<button class="btn" data-act="new">' + ic('plus', 18) + 'Create New Order</button></div>' +
                '<div class="card tblcard"><div class="chead"><div><h2>Your Book Orders</h2><p class="lede">A little overview of the stories you\'re helping preserve.</p></div>' +
                (hasBranches ? '<div class="filter"><span style="font-size:13px;color:var(--muted)">Branch</span><select data-act="branch"><option value="all">All branches</option>' +
                    d.branches.map(b => '<option value="' + esc(b.id) + '"' + (this.branch === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '</select></div>' : '') + '</div>' +
                (list.length ? '<table class="tbl"><thead><tr><th>Memorial Book</th><th>Created By</th><th>Date Submitted</th><th>Production Status</th><th>Book Review</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
                    : '<div class="empty" style="border-top:1px solid var(--line)">No orders yet. Place your first order.</div>') +
                '<div class="tblfoot" style="border-top:' + (list.length ? '0' : '1px solid var(--line)') + '">' + ic('lock', 15) + 'You manage the memories and the family relationship. Heyday takes care of the book.</div></div>' +
                '<div class="quiet"><span>' + ic('heart', 22) + 'Some things are too special to leave on a screen.</span><small>Thoughtfully created by Heyday. Together with you.</small></div>';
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
            this.orderTab = 'overview';
            this.kindTab = 'photo';
            if (this.order.editable) { this.view = 'wizard'; this.step = 1; } else this.view = 'order';
            this.render();
            this.scrollTop();
        }

        scrollTop() { try { window.scrollTo(0, 0); this.$app.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } }

        // ---------- wizard ----------

        wizardHtml() {
            const o = this.order;
            const names = ['Order details', 'Upload content', 'Book preferences', 'Review & Submit Order'];
            const steps = '<ol class="steps">' + names.map((n, i) => {
                const s = i + 1;
                const cls = s < this.step ? 'done' : s === this.step ? 'cur' : '';
                const can = o && s !== this.step;
                return (i ? '<li class="line" aria-hidden="true"></li>' : '') + '<li class="' + cls + '"' + (can ? ' data-act="step" data-s="' + s + '"' : '') + '><span class="n">' + (s < this.step ? ic('check', 15) : '0' + s) + '</span><span class="t">' + n + '</span></li>';
            }).join('') + '</ol>';
            const heads = {
                1: ['A simple first step', 'Create a memorial book.', 'The memories, the details, the little things. All together in one thoughtful order.'],
                2: ['Step two', 'Gather the memories.', 'Photos, videos, voices and words. Add a short note to anything that needs a little context.'],
                3: ['Step three · The finishing touches', 'Make it theirs.', 'Choose the cover photograph, the words on the cover and the font.'],
                4: ['Step four · One last look', 'Review and submit.', 'Check everything is just right, then send the order to Heyday.']
            }[this.step];
            let body = '';
            if (this.step === 1) body = this.step1Html();
            if (this.step === 2) body = this.step2Html();
            if (this.step === 3) body = this.step3Html();
            if (this.step === 4) body = this.step4Html();
            return '<div class="eyebrow">' + (o ? esc(o.number) + ' · Draft · ' : '') + esc(heads[0]) + '</div><h1 class="title">' + esc(heads[1]) + '</h1><p class="sub">' + esc(heads[2]) + '</p>' + steps + '<div class="wizbody">' + body + '</div>';
        }

        draftNote() {
            return this.order ? '<span class="saved">' + ic('check', 14) + 'Draft saved</span>' : '<span class="saved">Your draft is saved when you continue</span>';
        }

        step1Html() {
            const d = this.d, o = this.order;
            const v = o || { personName: '', branchId: d.me.branchId, staffId: d.me.id, useRegistered: true, deliveryAddress: '', bookSize: '', copies: 1 };
            const maxCopies = d.limits.maxCopies || 20;
            const bookName = d.bookName || 'Remembrance Book';
            const branchSel = v.branchId || (d.branches[0] && d.branches[0].id);
            const reg = v.useRegistered;
            return '<div class="card"><div class="tile">' + ic('book', 26) + '</div><h2>A little about this book.</h2><p class="lede" style="margin-bottom:34px">Tell us who we\'re remembering and which team member is taking care of the order.</p>' +
                '<div class="fgrid">' +
                '<div class="field"><label for="w_person">Name of person featured in the book</label><input id="w_person" maxlength="120" value="' + esc(v.personName) + '" placeholder="e.g. Margaret Smith"></div>' +
                (d.branches.length ? '<div class="field"><label for="w_branch">Location / branch</label><select id="w_branch">' + d.branches.map(b => '<option value="' + esc(b.id) + '"' + (branchSel === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '</select></div>'
                    : '<div class="field"><label for="w_home">Funeral home</label><input id="w_home" readonly value="' + esc(d.home.name) + '"></div>') +
                '<div class="field"><label for="w_staff">Staff member taking care of this order</label><select id="w_staff">' + d.staff.map(s => '<option value="' + esc(s.id) + '"' + (v.staffId === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select>' +
                '<span class="hint">Order updates are e-mailed to this person.</span></div>' +
                (d.branches.length ? '<div class="field"><label for="w_home">Funeral home</label><input id="w_home" readonly value="' + esc(d.home.name) + '"></div>' : '<div></div>') +
                '</div>' +
                '<div class="strip">' + ic('users', 22) + 'Your team manages the family relationship. Heyday takes care of creating and producing the book.</div>' +
                '<hr class="divider"><h2>The Book</h2><p class="lede" style="margin:12px 0 26px;font-size:15px;color:#55544d">Choose the size of the ' + esc(bookName) + ' and how many copies you need.</p>' +
                '<div class="opts2">' + (d.bookSizes || ['A5', 'A4']).map(sz => '<label class="opt' + (v.bookSize === sz ? ' on' : '') + '"><input type="radio" name="w_size" value="' + esc(sz) + '" data-act="sizeType"' + (v.bookSize === sz ? ' checked' : '') + '><span class="box">' + ic('check', 14) + '</span><span><b>' + esc(sz) + '</b><span class="t">' + esc(bookName) + '</span></span></label>').join('') + '</div>' +
                '<div class="field" style="margin:10px 0 0"><label for="w_copies">Number of copies</label><div class="qty"><button type="button" data-act="qty" data-d="-1" aria-label="One copy fewer">' + ic('minus', 16) + '</button>' +
                '<input id="w_copies" type="number" min="1" max="' + maxCopies + '" step="1" inputmode="numeric" value="' + esc(v.copies || 1) + '"><button type="button" data-act="qty" data-d="1" aria-label="One copy more">' + ic('plus', 16) + '</button></div>' +
                '<span class="hint">Copies of the same book, from 1 to ' + maxCopies + '.</span></div>' +
                '<hr class="divider"><h2>Delivery Details</h2><p class="lede" style="margin:12px 0 26px;font-size:15px;color:#55544d">Choose one destination for all copies in this order. Heyday will use these details when dispatching your books.</p>' +
                '<label class="opt' + (reg ? ' on' : '') + '"><input type="radio" name="w_del" value="reg" data-act="delType"' + (reg ? ' checked' : '') + '><span class="box">' + ic('check', 14) + '</span><span><b>Send to our registered business address.</b><span class="t">' + esc(d.home.address || '(not set yet – please contact Heyday)') + '</span></span></label>' +
                '<label class="opt' + (!reg ? ' on' : '') + '"><input type="radio" name="w_del" value="other" data-act="delType"' + (!reg ? ' checked' : '') + '><span class="box">' + ic('check', 14) + '</span><span style="flex:1"><b>Enter a different delivery address.</b>' +
                '<textarea id="w_addr" class="txt" rows="3" placeholder="Full delivery address"' + (reg ? ' hidden' : '') + '>' + esc(v.deliveryAddress || '') + '</textarea></span></label>' +
                '<p class="err" id="w1err"></p></div>' +
                '<div class="foot"><div class="row"><button class="link" data-act="saveLater">Save &amp; return later</button>' + (o ? '<button class="link red" style="font-size:13px;margin-left:16px" data-act="deleteDraft">Delete this draft</button>' : '') + '</div>' +
                '<div class="row">' + this.draftNote() + '<button class="btn" data-act="save1">Continue ' + ic('right', 16) + '</button></div></div>';
        }

        readStep1() {
            const $ = s => this.root.querySelector(s);
            const reg = this.root.querySelector('input[name="w_del"]:checked');
            const size = this.root.querySelector('input[name="w_size"]:checked');
            return {
                bookSize: size ? size.value : '',
                copies: Number($('#w_copies').value),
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
            if (!p.bookSize) { err.textContent = 'Please choose the book size: A5 or A4.'; return false; }
            const maxCopies = this.d.limits.maxCopies || 20;
            if (!Number.isInteger(p.copies) || p.copies < 1 || p.copies > maxCopies) { err.textContent = 'Please choose between 1 and ' + maxCopies + ' copies.'; return false; }
            if (!p.useRegistered && !p.deliveryAddress) { err.textContent = 'Please enter the delivery address.'; return false; }
            const label = btn ? btn.innerHTML : '';
            if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
            const r = await this.call('saveOrderDetails', p);
            if (btn) { btn.disabled = false; btn.innerHTML = label; }
            if (!r.ok) { err.textContent = r.message; return false; }
            const isNew = !this.order;
            this.order = r.data;
            if (isNew) this.toast('Draft ' + r.data.number + ' saved');
            return true;
        }

        kindCount(k) {
            const o = this.order;
            if (k === 'link') return (o.links || []).length;
            return o.files.filter(f => f.kind === k).length + (k === 'story' ? o.stories.length : 0);
        }

        // Fills in the limits from Heyday Settings (e.g. "Up to 240 photos") in the upload hints.
        hintOf(k) {
            const groups = (this.d.limits && this.d.limits.files) || [];
            const g = groups.find(x => x.kinds.includes(k.k));
            const limit = g ? 'Up to ' + g.max + ' ' + g.label + (g.kinds.length > 1 ? ' in total' : '') : '';
            return k.hint.replace('{limit}', limit).split(' · ').filter(Boolean).join(' · ');
        }

        // "Remembrance Book A4 · 2 copies"
        bookText(o) {
            if (!o.bookSize) return 'Not chosen yet';
            const n = Number(o.copies) || 1;
            return (this.d.bookName || 'Remembrance Book') + ' ' + o.bookSize + ' · ' + n + (n === 1 ? ' copy' : ' copies');
        }

        // Is the content editor (uploads, notes, stories, links) on screen? Step 2 of a draft, or the
        // content tab of a submitted order the Heyday team unlocked.
        editingContent() {
            return Boolean(this.order) && ((this.view === 'wizard' && this.step === 2) || (this.view === 'order' && this.orderTab === 'content' && this.order.unlocked === true));
        }

        kindTabsHtml(act, short) {
            const tabs = KINDS.map(k => ({ k: k.k, label: short || k.k === 'audio' ? k.short : k.label })).concat({ k: 'link', label: short ? 'Links' : 'Large files' });
            return '<div class="ktabs" role="tablist">' + tabs.map(t => '<button role="tab" class="' + (this.kindTab === t.k ? 'on' : '') + '" data-act="' + act + '" data-k="' + t.k + '">' + esc(t.label) +
                ' <span class="c" data-count="' + t.k + '">' + this.kindCount(t.k) + '</span></button>').join('') + '</div>';
        }

        countsHtml() {
            return '<div class="counts">' + KINDS.map(k => '<div>' + ic(k.icon, 20) + '<b data-count="' + k.k + '">' + this.kindCount(k.k) + '</b>' + esc(k.short) + '</div>').join('') +
                '<div>' + ic('link', 20) + '<b data-count="link">' + this.kindCount('link') + '</b>Links</div></div>';
        }

        // Large-file links: pasted share links, shown as plain clickable links (never embedded).
        linksSectHtml(editable) {
            const o = this.order;
            const links = o.links || [];
            const list = links.length ? '<ul class="links">' + links.map(l => '<li><div class="lk">' + ic('link', 18) + '<div><a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(l.url) + '</a>' +
                (l.note ? '<div class="note">' + esc(l.note) + '</div>' : '') + '</div></div>' +
                (editable ? '<button class="link red" aria-label="Remove link" title="Remove" data-act="delLink" data-id="' + esc(l.id) + '">' + ic('trash', 16) + '</button>' : '') + '</li>').join('') + '</ul>' : '';
            if (!editable) return '<div class="sect" data-kind="link">' + (list || '<div class="empty">No large file links added.</div>') + '</div>';
            return '<div class="sect" data-kind="link"><div class="drop linkadd"><h3>Large files</h3><p style="margin:8px 0 20px">Too big to upload, like a livestream recording? Paste a share link (for example Dropbox, Google Drive or WeTransfer). Please make sure anyone with the link can open it.</p>' +
                '<div class="field"><label for="lk_url">Link</label><input id="lk_url" type="url" inputmode="url" maxlength="2000" placeholder="https://"></div>' +
                '<div class="field"><label for="lk_note">Note (optional)</label><input id="lk_note" maxlength="1000" placeholder="e.g. Livestream of the service"></div>' +
                '<button class="btn" data-act="addLink">' + ic('plus', 16) + 'Add link</button><p class="err" id="lkerr"></p></div>' +
                (list ? '<div style="margin-top:16px">' + list + '</div>' : '') + '</div>';
        }

        step2Html() {
            return '<div class="card"><div class="chead"><div><div class="eyebrow">Every little piece of their story</div><h2 style="margin-top:10px">Content collection</h2></div>' + this.draftNote() + '</div>' +
                this.contentEditorHtml(false) + '<p class="err" id="w2err"></p></div>' +
                '<div class="foot"><button class="btn ghost" data-act="step" data-s="1">' + ic('left', 16) + 'Back</button><button class="btn" data-act="step" data-s="3" id="w2next">Continue ' + ic('right', 16) + '</button></div>';
        }

        // Kind tabs + the section for the chosen kind (step 2, and unlocked orders).
        contentEditorHtml(short) {
            if (this.kindTab === 'link') return this.kindTabsHtml('ktab', short) + this.linksSectHtml(true);
            const k = KINDS.find(x => x.k === this.kindTab) || KINDS[0];
            let sect;
            if (k.k === 'story') sect = this.storySectHtml();
            else {
                sect = '<div class="sect" data-kind="' + k.k + '"><div class="drop"><div class="tile">' + ic(k.icon, 26) + '</div><h3>' + esc(k.label) + '</h3><p>' + esc(k.tag) + '</p>' +
                    '<label class="btn ghost">' + ic('upload', 18) + 'Browse files<input type="file" multiple hidden accept="' + esc(k.accept) + '" data-act="pick" data-kind="' + k.k + '"></label><small>' + esc(this.hintOf(k)) + '</small></div>' +
                    '<p class="below">Add a short note to anything that needs context: who is in the photo, who is speaking and how they\'re related. Notes are optional.</p>' +
                    '<div class="fgrid3" id="up-' + k.k + '"></div><div class="fgrid3" id="files-' + k.k + '" style="margin-top:16px">' + this.order.files.filter(f => f.kind === k.k).map(f => this.fileCardHtml(f, true)).join('') + '</div></div>';
            }
            return this.kindTabsHtml('ktab', short) + sect;
        }

        storySectHtml() {
            const o = this.order;
            const k = KINDS.find(x => x.k === 'story');
            return '<div class="sect" data-kind="story">' + o.stories.map(s => '<div class="story"><h3><span>' + esc(s.title) + '</span><button class="link red" style="font-size:12.5px;font-family:var(--sans)" data-act="delStory" data-id="' + esc(s.id) + '">' + ic('trash', 15) + 'Remove</button></h3>' +
                '<p>' + esc(s.text.length > 400 ? s.text.slice(0, 400) + '…' : s.text) + '</p></div>').join('') +
                '<div class="fgrid3 gap" id="up-story"></div><div class="fgrid3 gap" id="files-story">' + o.files.filter(f => f.kind === 'story').map(f => this.fileCardHtml(f, true)).join('') + '</div>' +
                '<div class="storyadd"><div class="drop" style="text-align:left"><h3>Type a story</h3><p style="margin:8px 0 20px">' + esc(k.tag) + '</p>' +
                '<div class="field"><label for="st_title">Title</label><input id="st_title" maxlength="150" placeholder="e.g. Her life story"></div>' +
                '<div class="field"><label for="st_text">Story</label><textarea id="st_text" rows="7" placeholder="Type or paste the story here"></textarea></div>' +
                '<button class="btn" data-act="addStory">' + ic('plus', 16) + 'Add story</button><p class="err" id="sterr"></p></div>' +
                '<div class="drop"><div class="tile">' + ic('file', 26) + '</div><h3>Or upload a document</h3><p>Already written? Upload the Word or PDF file.</p>' +
                '<label class="btn ghost">' + ic('upload', 18) + 'Browse files<input type="file" multiple hidden accept="' + esc(k.accept) + '" data-act="pick" data-kind="story"></label><small>' + esc(this.hintOf(k)) + '</small></div></div></div>';
        }

        phHtml(f, kind) {
            const name = f.name || '';
            if (f.thumb) return '<div class="ph" style="background-image:url(' + f.thumb + ')">' + (kind === 'video' ? '<span class="tag">Video</span>' : '') + '</div>';
            const k = KINDS.find(x => x.k === kind) || {};
            const label = /\.(heic|heif)$/i.test(name) ? 'HEIC' : /\.pdf$/i.test(name) ? 'PDF' : /\.docx?$/i.test(name) ? 'WORD' : '';
            return '<div class="ph">' + ic(label === 'PDF' || label === 'WORD' ? 'file' : k.icon || 'file', 34) + (label ? '<span class="tag">' + label + '</span>' : '') + '</div>';
        }

        fileCardHtml(f, editable) {
            const meta = [mb(f.size || 0), mins(f.duration)].filter(Boolean).join(' · ');
            const heic = /\.(heic|heif)$/i.test(f.name || '');
            return '<div class="fcard file" data-file="' + esc(f.id) + '">' + this.phHtml(f, f.kind) + '<div class="bd"><div class="fname"><span>' + esc(f.name) + '</span>' +
                (editable ? '<button class="link red" aria-label="Remove ' + esc(f.name) + '" title="Remove" data-act="delFile" data-f="' + esc(f.id) + '">' + ic('trash', 16) + '</button>'
                    : '<button class="link u" style="font-size:12px" data-act="openFile" data-f="' + esc(f.id) + '">Open</button>') + '</div>' +
                '<div class="fmeta">' + meta + (heic && !f.thumb ? ' · no preview here, the file is fine' : '') + (editable ? ' · saved' : '') + '</div>' +
                (editable ? '<textarea class="notein" rows="2" data-act="note" data-f="' + esc(f.id) + '" maxlength="1000" placeholder="' + esc(NOTE_HINT) + '">' + esc(f.note) + '</textarea>'
                    : (f.note ? '<div class="note">' + esc(f.note) + '</div>' : '<div class="note empty">No note</div>')) + '</div></div>';
        }

        // Files still uploading (shown before the saved ones).
        renderUploads() {
            KINDS.forEach(k => {
                const box = this.root.querySelector('#up-' + k.k);
                if (!box) return;
                const items = this.uploads.filter(u => u.kind === k.k && u.status !== 'done');
                box.innerHTML = items.map(u => '<div class="fcard">' + this.phHtml(u, k.k) +
                    '<div class="bd"><div class="fname"><span>' + esc(u.name) + '</span></div><div class="fmeta">' + mb(u.size) + ' · ' +
                    (u.status === 'error' ? '<span class="bad">' + esc(u.error) + '</span> <button class="link u" style="font-size:11px" data-act="dismiss" data-u="' + u.id + '">Dismiss</button>'
                        : u.status === 'failed' ? '<span class="bad">Didn\'t upload.</span> <button class="link u" style="font-size:11px" data-act="retryUp" data-u="' + u.id + '">Try again</button> <button class="link u" style="font-size:11px" data-act="dismiss" data-u="' + u.id + '">Dismiss</button>'
                            : u.status === 'uploading' ? 'Uploading… ' + Math.round(u.progress * 100) + '%' : u.status === 'saving' ? 'Saving…' : 'Waiting…') +
                    '</div>' + (busyStates.includes(u.status) ? '<div class="bar"><i style="width:' + Math.round((u.progress || 0) * 100) + '%"></i></div>' : '') + '</div></div>').join('');
            });
            const busy = this.uploads.some(u => busyStates.includes(u.status));
            const next = this.root.querySelector('#w2next');
            if (next) { next.disabled = busy; next.innerHTML = busy ? 'Uploading…' : 'Continue ' + ic('right', 16); }
            if (this.order) this.root.querySelectorAll('[data-count]').forEach(el => { el.textContent = this.kindCount(el.dataset.count); });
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
            const kd = KINDS.find(x => x.k === kind) || {};
            // The client's limits: 240 photos, 20 videos and recordings together.
            const group = ((this.d.limits && this.d.limits.files) || []).find(g => g.kinds.includes(kind));
            let left = Infinity;
            if (group) {
                const used = this.order.files.filter(f => group.kinds.includes(f.kind) && f.state === 'saved').length +
                    this.uploads.filter(u => group.kinds.includes(u.kind) && busyStates.includes(u.status)).length;
                left = Math.max(0, group.max - used);
            }
            const items = [];
            for (const file of Array.from(fileList)) {
                const u = { id: Math.random().toString(36).slice(2), kind, file, name: file.name, size: file.size, status: 'waiting', progress: 0, thumb: '', duration: 0, error: '' };
                const dot = file.name.lastIndexOf('.');
                const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : '';
                if (kd.exts && !kd.exts.includes(ext)) { u.status = 'error'; u.error = 'Please upload a Word (.doc, .docx) or PDF file.'; }
                else if (file.size > max) { u.status = 'error'; u.error = 'This file is larger than 150 MB. Please shorten it, or contact Heyday and we\'ll help.'; }
                else if (!file.size) { u.status = 'error'; u.error = 'This file is empty.'; }
                else if (left <= 0) { u.status = 'error'; u.error = 'Not added: a book can have up to ' + group.max + ' ' + group.label + '.'; }
                else left -= 1;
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
            this.setBusy(this.uploads.some(u => busyStates.includes(u.status)));
        }

        queueThumb(u) {
            if (u.kind === 'audio' || u.kind === 'story') return Promise.resolve('');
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
            const c = await this.call('confirmUploads', items.map((u, i) => ({ fileId: u.fileId, ok: Boolean(oks[i]), thumb: oks[i] ? u.thumb : '' })), this.visit);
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
                const r = await this.call('retryUpload', u.fileId, this.visit);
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
                const r = await this.call('retryUpload', u.fileId, this.visit);
                let ok = false;
                if (r.ok && r.data.state === 'saved') ok = true;
                else if (r.ok) { u.url = r.data.uploadUrl; ok = await this.sendFile(u); }
                if (ok) {
                    u.status = 'saving';
                    this.renderUploads();
                    const c = await this.call('confirmUploads', [{ fileId: u.fileId, ok: true, thumb: u.thumb }], this.visit);
                    const res = c.ok ? (c.data.results || [])[0] : null;
                    u.status = res && res.state === 'saved' ? 'done' : 'failed';
                } else u.status = 'failed';
            }
            await this.refreshOrder();
            this.setBusy(this.uploads.some(x => busyStates.includes(x.status)));
        }

        // Reloads the open order and redraws the saved files (keeps what's being typed in notes).
        async refreshOrder() {
            if (!this.order) return;
            const r = await this.call('getOrder', this.order.id);
            if (!r.ok) return;
            this.order = r.data;
            if (this.editingContent()) {
                KINDS.forEach(k => {
                    const box = this.root.querySelector('#files-' + k.k);
                    if (!box) return;
                    const focused = this.root.activeElement;
                    const keepId = focused && focused.dataset && focused.dataset.act === 'note' ? focused.dataset.f : null;
                    const keepVal = keepId ? focused.value : null;
                    box.innerHTML = this.order.files.filter(f => f.kind === k.k).map(f => this.fileCardHtml(f, true)).join('');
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
                const r = await this.call('setFileNote', { fileId, note: value, visit: this.visit });
                if (!r.ok) this.toast(r.message || 'Could not save the note.');
            };
            if (now) run(); else this.noteTimers[fileId] = setTimeout(run, 900);
        }

        async flushNotes() {
            if (!this.order) return;
            const inputs = Array.from(this.root.querySelectorAll('[data-act="note"]'));
            for (const el of inputs) {
                clearTimeout(this.noteTimers[el.dataset.f]);
                const f = this.order.files.find(x => x.id === el.dataset.f);
                if (f && f.note !== el.value) {
                    f.note = el.value;
                    await this.call('setFileNote', { fileId: f.id, note: el.value, visit: this.visit });
                }
            }
        }

        step3Html() {
            const o = this.order, d = this.d;
            const photos = o.files.filter(f => f.kind === 'photo');
            // The first photo is the cover by default, unless staff unticked it on purpose.
            if (photos.length && !o.coverNone && !photos.some(p => p.id === o.coverFileId)) o.coverFileId = photos[0].id;
            const font = o.font || '';
            return '<div class="card"><h2>Book preferences</h2><p class="lede" style="margin-bottom:30px">You can leave anything you\'re unsure about. Heyday will be in touch.</p>' +
                '<div class="field"><span class="lbl">Cover photograph</span><span class="hint">We\'ve chosen your first photo. Tap another photo to change it, or tap the ticked photo to have no cover photo.</span>' +
                (photos.length ? '<div class="covers">' + photos.map(p => '<button class="cover ' + (o.coverFileId === p.id ? 'on' : '') + '" data-act="cover" data-f="' + esc(p.id) + '"><div class="ph" style="' + (p.thumb ? 'background-image:url(' + p.thumb + ')' : '') + '">' + (p.thumb ? '' : ic('image', 26)) + '</div><small>' + esc(p.name) + '</small></button>').join('') + '</div>'
                    : '<div class="info">' + ic('image', 18) + 'No photos yet. Go back to step 2 to add some.</div>') + '</div>' +
                '<div class="field"><label for="w_wording">Cover wording</label><textarea id="w_wording" rows="2" maxlength="300" placeholder="e.g. Margaret Smith&#10;A life beautifully remembered">' + esc(o.coverWording) + '</textarea></div>' +
                '<div class="field"><span class="lbl">Font</span><span class="hint">Optional. If you\'re not sure, leave it with us.</span><input type="hidden" id="w_font" value="' + esc(font) + '"><div class="fonts">' +
                '<button class="fontopt ' + (!font ? 'on' : '') + '" data-act="font" data-font=""><b style="font-family:var(--sans);font-size:17px">No preference</b><small>Heyday will choose</small></button>' +
                d.fonts.map(f => '<button class="fontopt ' + (font === f ? 'on' : '') + '" data-act="font" data-font="' + esc(f) + '"><b style="font-family:\'' + esc(f) + '\',serif">A life remembered</b><small>' + esc(f) + '</small></button>').join('') + '</div></div>' +
                '<div class="field"><label for="w_comments">Additional comments &amp; special instructions</label><textarea id="w_comments" rows="4" maxlength="3000" placeholder="e.g. A warm, understated design. Please include the garden photographs.">' + esc(o.comments) + '</textarea></div>' +
                '<p class="err" id="w3err"></p></div>' +
                '<div class="foot"><button class="btn ghost" data-act="step" data-s="2">' + ic('left', 16) + 'Back</button><div class="row">' + this.draftNote() + '<button class="btn" data-act="step" data-s="4">Continue ' + ic('right', 16) + '</button></div></div>';
        }

        async saveStep3() {
            const $ = s => this.root.querySelector(s);
            if (!$('#w_wording')) return true;
            const r = await this.call('savePreferences', {
                orderId: this.order.id, coverFileId: this.order.coverFileId || '', noCover: !this.order.coverFileId && this.order.coverNone === true, wording: $('#w_wording').value, font: $('#w_font').value, comments: $('#w_comments').value
            });
            if (!r.ok) { const e = $('#w3err'); if (e) e.textContent = r.message; return false; }
            this.order = r.data;
            return true;
        }

        prefsHtml(editLink) {
            const o = this.order;
            const cover = o.files.find(f => f.id === o.coverFileId);
            return '<div class="prefs"><div class="coverframe"><div class="ph" style="' + (cover && cover.thumb ? 'background-image:url(' + cover.thumb + ')' : '') + '">' + (cover && cover.thumb ? '' : ic('image', 30)) + '</div><small>' + (cover ? 'Selected cover photograph' : 'No cover photo chosen') + '</small></div>' +
                '<div><div class="eyebrow">Cover wording' + (editLink ? ' <button class="link u" style="font-size:11px;letter-spacing:0;text-transform:none" data-act="step" data-s="3">Edit</button>' : '') + '</div>' +
                '<p class="wording" style="font-family:' + (o.font ? '\'' + esc(o.font) + '\',' : '') + 'var(--serif)">' + esc(o.coverWording || o.personName || '') + '</p>' +
                '<dl class="dl"><dt>Selected font</dt><dd>' + esc(o.font || 'No preference, Heyday will choose') + '</dd><dt>Additional comments &amp; special instructions</dt><dd>' + esc(o.comments || '–') + '</dd></dl></div></div>';
        }

        step4Html() {
            const o = this.order, d = this.d;
            const staff = d.staff.find(s => s.id === o.staffId);
            const empty = !o.files.length && !o.stories.length && !(o.links || []).length;
            return '<div class="grid2"><div>' +
                '<div class="card"><div class="chead"><div><div class="eyebrow">Every little piece of their story</div><h2 style="margin-top:10px">Content</h2></div><button class="link u" data-act="step" data-s="2">Edit</button></div>' + this.countsHtml() +
                (empty ? '<div class="err">Please add at least one photo, recording, story or link before submitting.</div>' : '<p class="lede" style="margin:0">' + o.files.filter(f => f.note).length + ' of ' + o.files.length + ' files have a note.</p>') + '</div>' +
                '<div class="card"><h2 style="margin-bottom:26px">Book preferences</h2>' + this.prefsHtml(true) + '</div>' +
                '<div class="card"><h2 style="margin-bottom:20px">Submit the order</h2>' +
                '<label class="check"><input type="checkbox" id="ot"><span>I accept the ' + (d.orderTermsUrl ? '<a href="' + esc(d.orderTermsUrl) + '" target="_blank" rel="noopener">Heyday order terms</a>' : 'Heyday order terms') + '.</span></label>' +
                '<div class="info" style="margin-top:14px">' + ic('lock', 18) + 'After you submit, the content is locked. If anything needs to change, contact Heyday. Heyday will invoice you separately.</div>' +
                '<p class="err" id="w4err"></p></div></div>' +
                '<div class="aside"><div class="card"><h2>Order details</h2><dl class="dl"><dt>Person in the book</dt><dd>' + esc(o.personName) + '</dd><dt>Funeral home</dt><dd>' + esc(d.home.name) + '</dd>' +
                (d.branches.length ? '<dt>Location / branch</dt><dd>' + esc(o.branchName || '–') + '</dd>' : '') +
                '<dt>Staff member</dt><dd>' + esc(staff ? staff.name : o.staffName) + '</dd><dt>Book</dt><dd>' + esc(this.bookText(o)) + '</dd><dt>Delivery address</dt><dd>' + esc(o.deliveryText || '–') + '</dd></dl>' +
                '<button class="btn ghost wide" style="margin-top:28px" data-act="step" data-s="1">Edit details</button></div></div></div>' +
                '<div class="foot"><button class="btn ghost" data-act="step" data-s="3">' + ic('left', 16) + 'Back</button><div class="row">' + this.draftNote() + '<button class="btn" id="subgo" data-act="submit" disabled>Submit order ' + ic('check', 16) + '</button></div></div>';
        }

        async goStep(s) {
            if (s === this.step) return;
            if (this.step === 1) {
                const btn = this.root.querySelector('[data-act="save1"]');
                if (!(await this.saveStep1(btn))) return;
            }
            if (this.step === 2) {
                if (this.uploads.some(u => busyStates.includes(u.status))) return this.toast('Please wait for the uploads to finish.');
                await this.flushNotes();
            }
            if (this.step === 3 && !(await this.saveStep3())) return;
            this.uploads = this.uploads.filter(u => u.status !== 'done');
            this.step = s;
            if (s === 2) this.kindTab = 'photo';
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
                if (o.stage === 'completed' && i === cur) cls = 'done';
                return '<div class="s ' + cls + '"><div class="dot">' + (cls === 'done' ? ic('check', 14) : i + 1) + '</div>' + esc(s.title) + '</div>';
            }).join('') + '</div>';
        }

        bookReview(o) {
            if (o.canReview) return 'Awaiting your review';
            if (o.stage === 'changes-requested') return 'Changes requested';
            if (o.stage === 'final-approval' || o.stage === 'completed') return 'Approved';
            return o.proofs.length ? 'With Heyday' : 'Not ready yet';
        }

        orderHtml() {
            const o = this.order, d = this.d;
            const latest = o.proofs[o.proofs.length - 1];
            let cta;
            if (o.canReview && latest) cta = '<div class="proofcta">' + ic('book', 34) + '<div><h3>Your PDF proof is ready.</h3><p>Review each page, then approve it or tell us what you\'d like changed.</p></div><button class="btn" data-act="proof" data-p="' + esc(latest.id) + '">Review My Book ' + ic('right', 16) + '</button></div>';
            else if (o.stage === 'changes-requested') cta = '<div class="info">' + ic('pen', 18) + 'Thank you for your notes. We\'ll send you an updated version to review soon.</div>';
            else if (o.stage === 'final-approval') cta = '<div class="ok">' + ic('check', 18) + 'You approved version ' + (latest ? latest.version : '') + '. We\'re getting the book ready to print.</div>';
            else if (o.stage === 'completed') cta = '<div class="ok">' + ic('check', 18) + 'The book has been dispatched to ' + esc(o.deliveryText) + '.</div>';
            else cta = '<div class="info">' + ic('leaf', 18) + 'We\'ll e-mail you when the book is ready to review.</div>';
            const hist = [{ at: o.submittedDate, t: 'Order submitted', by: o.submittedBy }];
            o.proofs.forEach(p => hist.push({ at: p.date, t: 'Proof version ' + p.version + ' ready for review', by: 'Heyday team', p }));
            o.feedback.forEach(f => hist.push({ at: f.date, t: f.action === 'Approved' ? 'Version ' + f.version + ' approved' : 'Changes requested on version ' + f.version, by: f.staffName, notes: f.notes }));
            if (o.stage === 'completed') hist.push({ at: null, t: 'Book dispatched', by: 'Heyday team' });
            hist.sort((a, b) => (a.at ? new Date(a.at) : Infinity) - (b.at ? new Date(b.at) : Infinity));
            // Unlocked by the Heyday team (CMS): content can be added or removed again.
            const openNote = withButton => '<div class="info open">' + ic('upload', 18) + '<div><b>This order is open for more content.</b><br>You can add or remove photos, recordings, stories and links.' +
                (withButton ? ' <button class="link u" style="font-size:13px" data-act="tab" data-t="content">Add content</button>' : '') + '</div></div>';
            const tracking = o.trackingNumber || o.trackingLink ? '<div class="track"><div>' + (o.trackingNumber ? '<span>Tracking number</span><b>' + esc(o.trackingNumber) + '</b>' : '<span>Tracking</span>') + '</div>' +
                (o.trackingLink ? '<a class="btn ghost sm" href="' + esc(o.trackingLink) + '" target="_blank" rel="noopener noreferrer nofollow">' + ic('external', 16) + 'Track your book</a>' : '') + '</div>' : '';
            const overview = (o.unlocked ? openNote(true) : '') + '<div class="card"><div class="chead" style="margin:0"><div><div class="eyebrow">Thoughtfully taken care of</div><h2 style="margin-top:10px">A keepsake in the making.</h2></div><span class="leaf">' + ic('leaf', 30) + '</span></div>' +
                this.trackerHtml(o) + this.countsHtml() + cta + '</div>' +
                '<div class="card"><div class="eyebrow">Book dispatch</div><h2 style="margin:10px 0 18px">Delivery Details</h2><p style="margin:0;font-size:15px;color:#55544d;white-space:pre-wrap">' + esc(o.deliveryText || 'No delivery address recorded. Please contact Heyday.') + '</p>' + tracking + '</div>' +
                '<div class="card"><h2>A little history of this book.</h2><ul class="hist">' + hist.map(h => '<li>' + esc(h.t) + (h.p ? ' <button class="link u" style="font-size:12px;margin-left:6px" data-act="proof" data-p="' + esc(h.p.id) + '">Open</button>' : '') +
                    '<small>' + esc(h.by || '') + (h.by && h.at ? ' · ' : '') + fmtTime(h.at) + '</small>' + (h.notes ? '<div class="quote">' + esc(h.notes) + '</div>' : '') + '</li>').join('') + '</ul></div>';
            const k = KINDS.find(x => x.k === this.kindTab) || KINDS[0];
            let list;
            if (this.kindTab === 'link') list = this.linksSectHtml(false);
            else if (k.k === 'story') {
                const docs = o.files.filter(f => f.kind === 'story');
                list = o.stories.length || docs.length ? o.stories.map(s => '<div class="story"><h3>' + esc(s.title) + '</h3><p>' + esc(s.text) + '</p></div>').join('') +
                    (docs.length ? '<div class="fgrid3" style="margin-top:12px">' + docs.map(f => this.fileCardHtml(f, false)).join('') + '</div>' : '') : '<div class="empty">No stories added.</div>';
            }
            else {
                const files = o.files.filter(f => f.kind === k.k);
                list = files.length ? '<div class="fgrid3">' + files.map(f => this.fileCardHtml(f, false)).join('') + '</div>' : '<div class="empty">No ' + esc(k.label.toLowerCase()) + ' added.</div>';
            }
            const contentHead = '<div class="chead"><div><div class="eyebrow">Every little piece of their story</div><h2 style="margin-top:10px">Content collection</h2></div>' +
                (o.unlocked ? '<span class="saved">' + ic('upload', 14) + 'Open for more content</span>' : '<span class="saved">' + ic('lock', 14) + 'Locked after submitting</span>') + '</div>';
            const content = '<div class="card">' + contentHead +
                (o.unlocked ? openNote(false) + this.countsHtml() + this.contentEditorHtml(true) + '<p class="err" id="w2err"></p>'
                    : this.countsHtml() + this.kindTabsHtml('otab', true) + list + '<p class="below" style="margin-bottom:0">If something needs to change, please contact Heyday.</p>') + '</div>' +
                '<div class="card"><h2 style="margin-bottom:28px">Book preferences</h2>' + this.prefsHtml(false) + '</div>';
            return '<button class="back" data-act="list">' + ic('left', 15) + 'All book orders</button>' +
                '<div class="pagehead"><div><div class="eyebrow">' + esc(o.number) + ' · ' + esc(d.home.name) + '</div><h1 class="title">' + esc(o.personName) + '</h1>' +
                '<p class="sub">Submitted ' + fmtDate(o.submittedDate) + (o.submittedBy ? ' by ' + esc(o.submittedBy) : '') + '</p></div>' + pill(o.stage, o.stageTitle) + '</div>' +
                '<div class="tabs" role="tablist"><button role="tab" class="' + (this.orderTab === 'overview' ? 'on' : '') + '" data-act="tab" data-t="overview">Order overview</button>' +
                '<button role="tab" class="' + (this.orderTab === 'content' ? 'on' : '') + '" data-act="tab" data-t="content">Content &amp; preferences</button></div>' +
                '<div class="grid2"><div>' + (this.orderTab === 'content' ? content : overview) + '</div>' +
                '<div class="aside"><div class="card"><h2>Order details</h2><dl class="dl"><dt>Funeral home</dt><dd>' + esc(d.home.name) + '</dd>' +
                (d.branches.length ? '<dt>Location / branch</dt><dd>' + esc(o.branchName || '–') + '</dd>' : '') +
                '<dt>Submitted by</dt><dd>' + esc(o.submittedBy || '–') + '</dd><dt>Staff member</dt><dd>' + esc(o.staffName || '–') + '</dd><dt>Book</dt><dd>' + esc(this.bookText(o)) + '</dd>' +
                '<dt>Order terms</dt><dd>Accepted ' + fmtTime(o.termsAcceptedDate) + '</dd><dt>Book review</dt><dd>' + esc(this.bookReview(o)) + '</dd></dl>' +
                (latest ? '<button class="btn ghost wide" style="margin-top:30px" data-act="proof" data-p="' + esc(latest.id) + '">' + ic('book', 18) + 'Open My Book</button>' : '') + '</div>' +
                '<div class="care">' + ic('heart', 26) + '<h3>We\'re here for you. And the stories you care for.</h3><a href="mailto:' + esc(d.supportEmail) + '?subject=' + encodeURIComponent('Order ' + o.number) + '">Contact Heyday ' + ic('right', 16) + '</a></div></div></div>';
        }

        // ---------- proof review page ----------

        closeLayer() {
            this.$layer.innerHTML = '';
            if (this.askDone) { const done = this.askDone; this.askDone = null; done(false); }
        }

        // In-portal yes/no box (instead of the browser's own pop-up). Resolves true / false.
        ask(title, text, okLabel, danger) {
            this.closeLayer();
            this.$layer.innerHTML = '<div class="layer" data-ask-bg><div class="modal ask" role="alertdialog" aria-modal="true" aria-label="' + esc(title) + '"><h2>' + esc(title) + '</h2>' +
                '<p>' + esc(text) + '</p><div class="row"><button class="btn' + (danger ? ' danger' : '') + '" data-act="askYes">' + esc(okLabel) + '</button>' +
                '<button class="btn ghost" data-act="askNo">Cancel</button></div></div></div>';
            const cancel = this.$layer.querySelector('[data-act="askNo"]');
            if (cancel) cancel.focus();
            return new Promise(resolve => { this.askDone = resolve; });
        }

        answerAsk(yes) {
            const done = this.askDone;
            this.askDone = null;
            this.$layer.innerHTML = '';
            if (done) done(yes);
        }

        async openProof(proofId) {
            const o = this.order;
            const p = o.proofs.find(x => x.id === proofId);
            if (!p) return;
            const latest = o.proofs[o.proofs.length - 1];
            this.viewer = { proofId, version: p.version, date: p.date, zoom: 1, page: 1, pages: 0, isLatest: latest.id === p.id, doc: null, url: '', msg: '' };
            this.view = 'proof';
            this.render();
            this.scrollTop();
            const r = await this.call('getProofLink', proofId);
            if (!this.viewer || this.viewer.proofId !== proofId) return;
            if (!r.ok) { this.viewer.msg = r.message; return this.updateViewer(); }
            this.viewer.url = r.data.url;
            this.updateViewer();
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
                this.viewer.pages = doc.numPages;
                this.updateViewer();
                await this.drawPage();
            } catch (e) {
                console.warn('[Funeral] PDF viewer could not load the proof', e);
                if (!this.viewer || this.viewer.proofId !== proofId) return;
                this.viewer.msg = 'The proof can\'t be shown here on this device. Use “Open PDF” to view it in a new tab.';
                this.updateViewer();
            }
        }

        proofHtml() {
            const o = this.order, d = this.d, v = this.viewer;
            return '<button class="back" data-act="backOrder">' + ic('left', 15) + 'Back to order</button>' +
                '<div class="pagehead"><div><div class="eyebrow">' + esc(o.number) + ' · ' + esc(d.home.name) + '</div><h1 class="title">Their story, beautifully brought together.</h1>' +
                '<p class="sub">' + esc(o.personName) + ' · Review the pages, share feedback, and approve when it feels just right.</p></div>' + pill(o.stage, o.stageTitle) + '</div>' +
                '<div class="card vbar"><span class="lbl">' + ic('book', 20) + 'Proof version</span><select data-act="pver" aria-label="Proof version">' +
                o.proofs.slice().reverse().map(p => '<option value="' + esc(p.id) + '"' + (p.id === v.proofId ? ' selected' : '') + '>Version ' + p.version + (p.id === o.proofs[o.proofs.length - 1].id ? ' · Latest' : '') + '</option>').join('') + '</select>' +
                '<span class="fileinfo">Version ' + v.version + ' of ' + o.proofs.length + ' · ' + fmtTime(v.date) + '</span><span id="vdl" style="margin-left:auto"></span></div>' +
                '<div class="pgrid"><div class="pane"><div class="ptools" id="vtools"></div><div class="stage" id="vstage"><div style="padding:60px;color:var(--muted)"><div class="spin"></div>Loading the proof…</div></div><div class="pnav" id="vnav"></div></div>' +
                '<div class="card fb" id="vpanel" style="margin:0"></div></div>' +
                '<div class="card love" id="vbar"></div>';
        }

        updateViewer() {
            const v = this.viewer, o = this.order;
            if (!v || this.view !== 'proof') return;
            const $ = id => this.root.getElementById ? this.root.getElementById(id) : this.root.querySelector('#' + id);
            const latest = o.proofs[o.proofs.length - 1];
            const canAct = o.canReview && v.isLatest;
            const dl = $('vdl');
            if (dl) dl.innerHTML = v.url ? '<a class="dlink" href="' + esc(v.url) + '" target="_blank" rel="noopener" download>' + ic('download', 18) + 'Download PDF</a>' : '';
            const tools = $('vtools');
            if (tools) tools.innerHTML = '<span class="eyebrow">' + ic('book', 16) + 'PDF book proof</span>' +
                '<button class="tb" data-act="zoom" data-z="-1" aria-label="Zoom out">' + ic('minus', 14) + '</button><span class="zoomv">' + Math.round(v.zoom * 100) + '%</span>' +
                '<button class="tb" data-act="zoom" data-z="1" aria-label="Zoom in">' + ic('plus', 14) + '</button><button class="tb fit" data-act="fit">Fit page</button>' +
                (v.url ? '<a class="tb" href="' + esc(v.url) + '" target="_blank" rel="noopener" aria-label="Open PDF in a new tab" title="Open PDF in a new tab">' + ic('external', 16) + '</a>' : '');
            const stage = $('vstage');
            if (stage && v.msg) stage.innerHTML = '<div class="msg">' + esc(v.msg) + (v.url ? '<div style="margin-top:14px"><a class="btn" href="' + esc(v.url) + '" target="_blank" rel="noopener">Open PDF</a></div>' : '') + '</div>';
            const nav = $('vnav');
            if (nav) nav.innerHTML = v.pages ? '<button data-act="pgo" data-d="-1" aria-label="Previous page"' + (v.page <= 1 ? ' disabled' : '') + '>' + ic('left', 18) + '</button>Page <select data-act="pg" aria-label="Page">' +
                Array.from({ length: v.pages }, (_, i) => '<option' + (i + 1 === v.page ? ' selected' : '') + '>' + (i + 1) + '</option>').join('') + '</select> of ' + v.pages +
                '<button data-act="pgo" data-d="1" aria-label="Next page"' + (v.page >= v.pages ? ' disabled' : '') + '>' + ic('right', 18) + '</button>' : '';
            const notes = o.feedback.filter(f => f.version === v.version);
            const panel = $('vpanel');
            if (panel) {
                let form;
                if (canAct) form = '<div class="field" style="margin:0"><label for="chg">Add a review comment</label><textarea id="chg" rows="6" maxlength="5000" placeholder="A small detail, a correction, or something you\'d like changed…&#10;e.g. Page 4: swap the photo for the one at the beach."></textarea>' +
                    '<span class="hint">Please include the page numbers. Send everything at once with “Request Changes”.</span></div><p class="err" id="chgerr"></p>';
                else form = '<div class="info">' + ic('lock', 18) + (!v.isLatest ? 'This is an older version. Only the latest version (v' + latest.version + ') can be approved.'
                    : o.stage === 'final-approval' || o.stage === 'completed' ? 'This version has been approved.' : o.stage === 'changes-requested' ? 'You already sent changes for this version.' : 'This version can\'t be reviewed right now.') + '</div>';
                panel.innerHTML = '<h2>A little feedback. <span class="badge">V' + v.version + '</span></h2><p class="lede">Every note stays with this version of the book. Please type the page numbers yourself.</p>' +
                    (notes.length ? '<div style="margin:22px 0">' + notes.map(f => '<div class="fbitem"><small>' + esc(f.action) + ' · ' + esc(f.staffName || '') + ' · ' + fmtTime(f.date) + '</small>' + esc(f.notes || '') + '</div>').join('') + '</div>'
                        : '<div class="fbnone">' + ic('pen', 28) + 'No notes for this version just yet.</div>') + form;
            }
            const bar = $('vbar');
            if (bar) bar.innerHTML = ic('heart', 26) + '<div><h3>A little love in every page.</h3><p>' + (canAct ? 'Review this latest PDF carefully before approving the book for print.' : 'Thank you for taking such care with this book.') + '</p></div>' +
                (canAct ? '<div class="row"><button class="btn ghost" data-act="sendChanges">Request Changes</button><button class="btn" data-act="askApprove">Approve Book ' + ic('check', 16) + '</button></div>' : '');
        }

        async drawPage() {
            const v = this.viewer;
            const stage = this.root.querySelector('#vstage');
            if (!v || !v.doc || !stage) return;
            const token = (v.drawToken = (v.drawToken || 0) + 1);
            const page = await v.doc.getPage(v.page);
            if (!this.viewer || v.drawToken !== token) return;
            const base = page.getViewport({ scale: 1 });
            const room = Math.max(240, stage.clientWidth - 60);
            const fit = Math.min(room / base.width, 620 / base.height);
            const scale = fit * v.zoom;
            const ratio = window.devicePixelRatio || 1;
            const vp = page.getViewport({ scale: scale * ratio });
            const canvas = document.createElement('canvas');
            canvas.width = vp.width;
            canvas.height = vp.height;
            canvas.style.width = Math.round(vp.width / ratio) + 'px';
            await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
            if (!this.viewer || v.drawToken !== token) return;
            stage.innerHTML = '';
            stage.appendChild(canvas);
        }

        askApprove() {
            const v = this.viewer;
            this.$layer.innerHTML = '<div class="layer"><div class="modal" role="dialog" aria-label="Approve the book"><h2>Approve version ' + v.version + '?</h2>' +
                '<p>Approving sends the book to print. It can\'t be changed after this.</p><p class="err" id="aperr"></p>' +
                '<div class="row"><button class="btn" data-act="approve">Yes, approve and print ' + ic('check', 16) + '</button><button class="btn ghost" data-act="closeLayer">Go back</button></div></div></div>';
        }

        async respond(action) {
            const v = this.viewer;
            const notes = action === 'changes' ? (this.root.querySelector('#chg') || {}).value || '' : '';
            const errEl = this.root.querySelector(action === 'changes' ? '#chgerr' : '#aperr');
            if (action === 'changes' && !notes.trim()) { errEl.textContent = 'Please type what you\'d like changed, then press Request Changes.'; return; }
            if (errEl) errEl.textContent = '';
            const buttons = Array.from(this.root.querySelectorAll('#vbar button, .modal button'));
            buttons.forEach(b => { b.disabled = true; });
            const r = await this.call('respondToProof', { proofId: v.proofId, action, notes });
            if (!r.ok) {
                buttons.forEach(b => { b.disabled = false; });
                if (errEl) errEl.textContent = r.message;
                return;
            }
            this.order = r.data;
            this.closeLayer();
            this.viewer = null;
            this.view = 'order';
            this.orderTab = 'overview';
            this.render();
            this.scrollTop();
            this.toast(action === 'approve' ? 'Thank you. The book is approved.' : 'Thank you. Your changes have been sent.');
            this.refreshList();
        }

        async refreshList() {
            const r = await this.call('listOrders');
            if (r.ok) this.d.orders = r.data;
        }

        // ---------- events ----------

        busyUploads() { return this.uploads.some(u => busyStates.includes(u.status)); }

        async onClick(e) {
            if (this.askDone && e.target.hasAttribute && e.target.hasAttribute('data-ask-bg')) return this.answerAsk(false);
            const el = e.target.closest('[data-act]');
            if (!el) return;
            const a = el.dataset.act;
            if (['pick', 'note', 'branch', 'delType', 'sizeType', 'pver', 'pg'].includes(a)) return;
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
                    if (this.busyUploads() && !(await this.ask('Leave this page?', 'Some files are still uploading. If you leave now, they may not finish.', 'Leave page', false))) return;
                    if (this.editingContent()) await this.flushNotes();
                    this.view = 'list'; this.order = null; this.uploads = []; this.viewer = null;
                    this.render();
                    this.refreshList().then(() => { if (this.view === 'list') this.render(); });
                    this.scrollTop();
                    break;
                case 'new':
                    if (this.busyUploads()) return this.toast('Please wait for the uploads to finish.');
                    this.view = 'wizard'; this.order = null; this.step = 1; this.uploads = []; this.viewer = null;
                    this.render(); this.scrollTop();
                    break;
                case 'open': this.openOrder(el.dataset.o); break;
                case 'save1': if (await this.saveStep1(el)) { this.step = 2; this.kindTab = 'photo'; this.render(); this.scrollTop(); } break;
                case 'saveLater': {
                    if (!(await this.saveStep1(null))) return;
                    this.toast('Draft ' + this.order.number + ' saved. You can find it in Book Orders.');
                    this.view = 'list'; this.order = null;
                    await this.refreshList();
                    this.render(); this.scrollTop();
                    break;
                }
                case 'step': this.goStep(Number(el.dataset.s)); break;
                case 'qty': {
                    const input = this.root.querySelector('#w_copies');
                    if (!input) return;
                    const maxCopies = this.d.limits.maxCopies || 20;
                    input.value = Math.min(maxCopies, Math.max(1, (parseInt(input.value, 10) || 1) + Number(el.dataset.d)));
                    break;
                }
                case 'ktab':
                    if (this.kindTab === el.dataset.k) return;
                    await this.flushNotes();
                    this.kindTab = el.dataset.k;
                    this.render();
                    break;
                case 'otab': this.kindTab = el.dataset.k; this.render(); break;
                case 'tab':
                    if (this.orderTab === el.dataset.t) return;
                    if (this.editingContent()) await this.flushNotes();
                    this.orderTab = el.dataset.t;
                    this.uploads = this.uploads.filter(u => u.status !== 'done');
                    this.render();
                    break;
                case 'deleteDraft': {
                    if (!(await this.ask('Delete this draft?', 'This deletes the draft and everything uploaded to it. This can\'t be undone.', 'Delete draft', true))) return;
                    const r = await this.call('deleteDraft', this.order.id);
                    if (!r.ok) return this.toast(r.message);
                    this.toast('Draft deleted');
                    this.view = 'list'; this.order = null;
                    await this.refreshList();
                    this.render();
                    break;
                }
                case 'delFile': {
                    if (!(await this.ask('Remove this file?', 'The file will be removed from this order.', 'Remove', true))) return;
                    el.disabled = true;
                    const r = await this.call('removeFile', el.dataset.f, this.visit);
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
                    const r = await this.call('addStory', { orderId: this.order.id, title: t.value, text: x.value, visit: this.visit });
                    el.disabled = false;
                    if (!r.ok) { err.textContent = r.message; return; }
                    this.order.stories.push(r.data);
                    this.render();
                    this.toast('Story added');
                    break;
                }
                case 'delStory': {
                    if (!(await this.ask('Remove this story?', 'The story will be removed from this order.', 'Remove', true))) return;
                    const r = await this.call('removeStory', el.dataset.id, this.visit);
                    if (!r.ok) return this.toast(r.message);
                    this.order.stories = this.order.stories.filter(s => s.id !== el.dataset.id);
                    this.render();
                    break;
                }
                case 'addLink': {
                    const url = this.root.querySelector('#lk_url'), note = this.root.querySelector('#lk_note'), err = this.root.querySelector('#lkerr');
                    err.textContent = '';
                    if (!url.value.trim()) { err.textContent = 'Please paste the link.'; url.focus(); return; }
                    el.disabled = true;
                    const r = await this.call('addLink', { orderId: this.order.id, url: url.value.trim(), note: note.value, visit: this.visit });
                    el.disabled = false;
                    if (!r.ok) { err.textContent = r.message; return; }
                    this.order.links = (this.order.links || []).concat(r.data);
                    this.render();
                    this.toast('Link added');
                    break;
                }
                case 'delLink': {
                    if (!(await this.ask('Remove this link?', 'The link will be removed from this order.', 'Remove', true))) return;
                    const r = await this.call('removeLink', el.dataset.id, this.visit);
                    if (!r.ok) return this.toast(r.message);
                    this.order.links = (this.order.links || []).filter(l => l.id !== el.dataset.id);
                    this.render();
                    break;
                }
                case 'cover': {
                    this.order.coverFileId = this.order.coverFileId === el.dataset.f ? '' : el.dataset.f;
                    this.order.coverNone = !this.order.coverFileId;
                    this.root.querySelectorAll('.cover').forEach(c => c.classList.toggle('on', c.dataset.f === this.order.coverFileId));
                    break;
                }
                case 'font': {
                    const input = this.root.querySelector('#w_font');
                    if (input) input.value = el.dataset.font;
                    this.root.querySelectorAll('.fontopt').forEach(b => b.classList.toggle('on', b === el));
                    break;
                }
                case 'submit': {
                    const box = this.root.querySelector('#ot'), err = this.root.querySelector('#w4err');
                    if (!box || !box.checked) { err.textContent = 'Please tick the box to accept the order terms.'; return; }
                    const label = el.innerHTML;
                    el.disabled = true; el.textContent = 'Submitting…';
                    const r = await this.call('submitOrder', { orderId: this.order.id, acceptedTerms: true, termsLink: this.d.orderTermsUrl });
                    if (!r.ok) { el.disabled = false; el.innerHTML = label; err.textContent = r.message; return; }
                    this.order = r.data;
                    this.view = 'order'; this.orderTab = 'overview'; this.kindTab = 'photo';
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
                case 'backOrder': this.viewer = null; this.closeLayer(); this.view = 'order'; this.render(); this.scrollTop(); break;
                case 'closeLayer': this.closeLayer(); break;
                case 'askYes': this.answerAsk(true); break;
                case 'askNo': this.answerAsk(false); break;
                case 'zoom':
                case 'fit': {
                    const v = this.viewer;
                    if (!v) return;
                    v.zoom = a === 'fit' ? 1 : Math.min(3, Math.max(0.5, Math.round((v.zoom + Number(el.dataset.z) * 0.25) * 100) / 100));
                    this.updateViewer();
                    this.drawPage();
                    break;
                }
                case 'pgo': {
                    const v = this.viewer;
                    if (!v || !v.pages) return;
                    v.page = Math.min(v.pages, Math.max(1, v.page + Number(el.dataset.d)));
                    this.updateViewer();
                    this.drawPage();
                    break;
                }
                case 'sendChanges': this.respond('changes'); break;
                case 'askApprove': this.askApprove(); break;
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
            if (a === 'delType' || a === 'sizeType') {
                this.root.querySelectorAll('input[name="' + el.name + '"]').forEach(i => { const box = i.closest('.opt'); if (box) box.classList.toggle('on', i.checked); });
            }
            if (a === 'delType') {
                const addr = this.root.querySelector('#w_addr');
                addr.hidden = el.value !== 'other';
                if (!addr.hidden) addr.focus();
            }
            if (a === 'pick' && el.files && el.files.length) {
                const files = Array.from(el.files);
                el.value = '';
                this.addFiles(el.dataset.kind, files);
            }
            if (a === 'pver' && el.value) this.openProof(el.value);
            if (a === 'pg' && this.viewer) { this.viewer.page = Number(el.value) || 1; this.updateViewer(); this.drawPage(); }
        }

        onInput(e) {
            const el = e.target;
            if (el.dataset && el.dataset.act === 'note') this.saveNote(el.dataset.f, el.value, false);
        }
    }

    customElements.define('funeral-portal', FuneralPortal);
})();
