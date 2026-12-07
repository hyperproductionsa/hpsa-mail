// ============================================================
//  Mein-Mail – Frontend-Logik
// ============================================================

const $ = (sel) => document.querySelector(sel);
// Sitzungs-Token: vom Server bei jedem Start neu erzeugt und in index.html eingebettet.
// Ohne dieses Token beantwortet der Server keine /api-Anfrage.
// HPSA Mail compatibility layer: retain the upstream UI, route all mail
// operations through the authenticated Cloudflare Worker API.
const HPSA_TOKEN_KEY = 'hpsa_mail_token';
let hpsaToken = sessionStorage.getItem(HPSA_TOKEN_KEY) || '';
let hpsaMailboxes = [];
let hpsaPrimaryMailboxId = '';
let hpsaNextBefore = null;
const hpsaHeaders = (extra = {}) => ({ ...extra, ...(hpsaToken ? { Authorization: 'Bearer ' + hpsaToken } : {}) });
const hpsaJson = async (path, opts = {}) => {
  const headers = hpsaHeaders({ ...(opts.headers || {}) });
  if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...opts, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || ('HTTP ' + response.status));
  return data;
};
const hpsaFolderKey = value => {
  const v = String(value || 'inbox').toLowerCase();
  if (v.includes('sent') || v.includes('gesendet')) return 'sent';
  if (v.includes('trash') || v.includes('papierkorb')) return 'trash';
  if (v.includes('spam') || v.includes('junk')) return 'spam';
  if (v.includes('starred') || v.includes('flagged') || v.includes('markiert')) return 'starred';
  if (v.includes('important') || v.includes('wichtig')) return 'important';
  return 'inbox';
};
const hpsaAddresses = value => String(value || '').split(/[;,]+/).map(x => x.trim()).filter(Boolean);
const hpsaUploadAttachments = async list => {
  const ids = [];
  for (const item of (list || [])) {
    if (item.id) { ids.push(item.id); continue; }
    const raw = atob(item.dataBase64 || '');
    const bytes = new Uint8Array(raw.length);
    for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
    const form = new FormData();
    form.append('file', new Blob([bytes], {type:item.contentType || 'application/octet-stream'}), item.filename || 'attachment');
    const uploaded = await hpsaJson('/api/attachments', {method:'POST', body:form});
    ids.push(uploaded.id);
  }
  return ids;
};
const api = async (path, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? (typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body) : {};
  if (path === '/api/status' && method === 'GET') {
    try {
      const me = await hpsaJson('/api/me');
      hpsaMailboxes = await hpsaJson('/api/mailboxes');
      hpsaPrimaryMailboxId = hpsaMailboxes.find(x=>x.is_primary)?.id || hpsaMailboxes[0]?.id || '';
      myEmail = me.email || '';
      return {email:me.email, gmail:true, claude:false, accounts:hpsaMailboxes.map(x=>x.email)};
    } catch { return {email:'',gmail:false,claude:false,accounts:[]}; }
  }
  if (path.startsWith('/api/login') && method === 'POST') {
    const result = await hpsaJson('/api/auth/login', {method:'POST', body:JSON.stringify({email:body.gmailUser,password:body.gmailPassword})});
    hpsaToken = result.token || '';
    sessionStorage.setItem(HPSA_TOKEN_KEY,hpsaToken);
    hpsaMailboxes = await hpsaJson('/api/mailboxes');
    hpsaPrimaryMailboxId = hpsaMailboxes.find(x=>x.is_primary)?.id || hpsaMailboxes[0]?.id || '';
    return result;
  }
  if (path === '/api/logout' && method === 'POST') {
    hpsaToken=''; sessionStorage.removeItem(HPSA_TOKEN_KEY); hpsaMailboxes=[]; hpsaPrimaryMailboxId='';
    return {ok:true};
  }
  if (path.startsWith('/api/mails?')) {
    const q = new URLSearchParams(path.split('?')[1]);
    const folder = hpsaFolderKey(q.get('folder'));
    const offset = Number(q.get('offset')||0);
    if(offset===0) hpsaNextBefore=null;
    if(offset>0 && !hpsaNextBefore) return {mails:[]};
    const params = new URLSearchParams({folder,mailboxId:hpsaPrimaryMailboxId,limit:q.get('limit')||'30'});
    if(q.get('q')) params.set('q',q.get('q'));
    if(offset>0) params.set('before',hpsaNextBefore);
    const result = await hpsaJson('/api/threads?'+params);
    hpsaNextBefore=result.nextBefore||null;
    return {mails:(result.threads||[]).map(t=>({uid:t.id,fromName:t.participants||'',from:t.participants||'',subject:t.subject||'(no subject)',date:t.last_message_at,seen:!!t.is_read,flagged:!!t.is_starred,account:hpsaMailboxes.find(m=>m.id===hpsaPrimaryMailboxId)?.email||''}))};
  }
  if (path.startsWith('/api/mail/')) {
    const id = decodeURIComponent(path.split('/api/mail/')[1].split('?')[0]);
    const result = await hpsaJson('/api/threads/'+encodeURIComponent(id)+'?mailboxId='+encodeURIComponent(hpsaPrimaryMailboxId));
    const messages = result.messages || [];
    const m = messages[messages.length-1] || {};
    const parseList = value => { try { const v=JSON.parse(value||'[]'); return Array.isArray(v)?v:[]; } catch { return []; } };
    const toAddresses=parseList(m.to_json), ccAddresses=parseList(m.cc_json);
    return {uid:id,threadId:id,messageId:m.provider_message_id||'',from:m.from_name?m.from_name+' <'+m.from_email+'>':m.from_email,fromAddress:m.from_email||'',toAddresses,ccAddresses,subject:m.subject||result.thread?.subject||'',date:m.sent_at||m.received_at,text:m.body_text||'',html:m.body_html||'',seen:!!m.is_read,flagged:!!result.thread?.is_starred,attachments:parseList(m.attachment_json).map(a=>({id:a.id,filename:a.name,size:a.size}))};
  }
  if (path.startsWith('/api/folders?') && method === 'GET') {
    const rows=await hpsaJson('/api/folders');
    const names={inbox:'INBOX',sent:'Sent',drafts:'Drafts',trash:'Trash',spam:'Spam',starred:'Starred',important:'Important'};
    const supported = new Set(['inbox','sent','trash','spam','starred','important']);
    return {folders:(rows||[]).filter(f=>supported.has(f.system_key)).map(f=>({id:f.id,path:names[f.system_key]||f.system_key,special:f.system_key==='inbox'?'\\Inbox':f.system_key==='sent'?'\\Sent':f.system_key==='trash'?'\\Trash':f.system_key==='spam'?'\\Junk':f.system_key==='starred'?'\\Flagged':f.system_key==='important'?'\\Important':null,name:f.name}))};
  }
  if (path === '/api/contacts' && method === 'GET') return {contacts:await hpsaJson('/api/contacts')};
  if (path === '/api/send' && method === 'POST') {
    const attachmentIds=await hpsaUploadAttachments(body.attachments);
    return hpsaJson('/api/send',{method:'POST',body:JSON.stringify({mailboxId:hpsaPrimaryMailboxId,to:hpsaAddresses(body.to),cc:hpsaAddresses(body.cc),bcc:hpsaAddresses(body.bcc),subject:body.subject||'',bodyText:body.text||'',bodyHtml:(body.text||'').split('\n').map(x=>x.replace(/&/g,'&amp;').replace(/</g,'&lt;')).join('<br>'),attachmentIds,threadId:body.threadId||undefined})});
  }
  const match=path.match(/^\/api\/(flag|seen|archive)\/?$/);
  if(match && method==='POST'){
    const b=body, id=b.uid;
    const patch=match[1]==='flag'?{isStarred:!!b.flagged}:match[1]==='seen'?{isRead:!!b.seen}:{isArchived:true};
    return hpsaJson('/api/threads/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(patch)});
  }
  if(path==='/api/move' && method==='POST'){
    const key=hpsaFolderKey(body.toFolder);
    return hpsaJson('/api/threads/'+encodeURIComponent(body.uid),{method:'PATCH',body:JSON.stringify({folderKey:key,isArchived:false,isTrashed:key==='trash'})});
  }
  if(path==='/api/folders' && method!=='GET') throw new Error('Custom folder management is not available in the HPSA Mail Worker yet.');
  if(path.startsWith('/api/attachment/')) throw new Error('This legacy attachment URL is not supported.');
  throw new Error('This feature belongs to the upstream Node server and has not been ported to HPSA Mail: '+path.split('?')[0]);
};

// ============================================================
//  Icon-Set (SVG, Lucide-Stil – erbt Farbe & Größe vom Eltern-Element)
// ============================================================
const ICON_PATHS = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  important: '<path d="M4 3L18 12L4 21"/>',
  send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.02l6.5-19a.5.5 0 0 0-.64-.64l-19 6.5a.5.5 0 0 0-.02.94l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>',
  drafts: '<path d="M12.5 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8.5L20 7.5V12"/><path d="M14 2v6h6"/><path d="M21.4 13.6a2 2 0 0 1 0 2.83l-4.24 4.24-2.83.7.71-2.83 4.24-4.24a2 2 0 0 1 2.12-.7z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>',
  news: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8M15 18h-5M10 6h8v4h-8z"/>',
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  compose: '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.37 2.63a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M3 21v-5h5"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".7" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".7" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r=".7" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".7" fill="currentColor" stroke="none"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.43-.18-.83-.44-1.12-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.66h1.99A5.55 5.55 0 0 0 22 10.55C22 6.01 17.46 2 12 2z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  sparkles: '<path d="M9.94 14.5A2 2 0 0 0 8.5 13.06l-5.14-1.32a.5.5 0 0 1 0-.96L8.5 9.44A2 2 0 0 0 9.94 8L11.26 2.86a.5.5 0 0 1 .96 0L13.54 8A2 2 0 0 0 15 9.44l5.14 1.32a.5.5 0 0 1 0 .96L15 13.06a2 2 0 0 0-1.46 1.44l-1.32 5.14a.5.5 0 0 1-.96 0z"/><path d="M19 3v4M21 5h-4M4 17v2M5 18H3"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"/><path d="M12 9v4M12 17h.01"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
  folderPlus: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/><path d="M12 10v6M9 13h6"/>',
  panel: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
  chevronsRight: '<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>',
  chevronsLeft: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  calendar: '<path d="M8 2v4M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>',
  star: '<path d="M11.5 2.6a.5.5 0 0 1 .9 0l2.5 5.1 5.6.8a.5.5 0 0 1 .3.85l-4 4 1 5.6a.5.5 0 0 1-.75.5L12 17l-5 2.6a.5.5 0 0 1-.73-.53l1-5.6-4-4a.5.5 0 0 1 .28-.84l5.6-.8z"/>',
  bell: '<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.36a1 1 0 0 0 .73 1.64h16a1 1 0 0 0 .74-1.64C19.4 13.98 18 12.5 18 8a6 6 0 0 0-12 0c0 4.5-1.4 5.98-2.74 7.36"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  paperclip: '<path d="M13.234 20.252 21 12.3a4.243 4.243 0 0 0-6-6L4.31 17.04a2.83 2.83 0 0 0 4 4L18.83 10.3a1.414 1.414 0 0 0-2-2L7 18.13"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
};
const HPSA_ICON_ASSETS = {
  chevronLeft:'arrow-left', calendar:'calendar-clock', check:'check', chevronDown:'chevron-down',
  alert:'circle-exclamation-point', clock:'clock', moreVertical:'ellipsis-vertical', more:'ellipsis',
  externalLink:'external-link', compose:'file-pen-line', flag:'flag', inbox:'inbox', mail:'mail',
  menu:'menu', paperclip:'paperclip', plus:'plus', refresh:'refresh-cw', replyAll:'reply-all',
  reply:'reply', send:'send', star:'star', folder:'tag', trash:'trash', warning:'triangle-exclamation-point',
  upload:'upload'
};
function icon(name, size = 18) {
  const asset = HPSA_ICON_ASSETS[name];
  if (asset) return `<img src="/icons/${asset}.svg" width="${size}" height="${size}" class="icon-svg" alt="" aria-hidden="true">`;
  const p = ICON_PATHS[name];
  if (!p) return '';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="icon-svg">${p}</svg>`;
}
function renderIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const size = Number(el.dataset.iconSize) || 18;
    el.innerHTML = icon(el.dataset.icon, size);
  });
}

let currentMail = null;      // aktuell geöffnete Mail (für Chat-Kontext)
let currentFolder = 'INBOX'; // aktuell gewählter Ordner
let currentQuery = '';       // aktuelle Suche
let foldersCache = [];       // geladene Ordner (für Verschieben-Menü)
let contactsCache = [];      // gemerkte Kontakte (für Vorschläge)
let myEmail = '';            // eigene Mailadresse (für „Allen antworten")
let claudeConfigured = false;
let accountsList = [];       // alle angemeldeten Konten (E-Mails)
let currentAccount = '';     // gewähltes Konto ('' = erstes, 'all' = alle)
let currentMailAccount = ''; // Konto der gerade geöffneten Mail

// ---------- Status oben anzeigen ----------
async function loadStatus() {
  try {
    const s = await api('/api/status');
    myEmail = s.email || '';
    claudeConfigured = !!s.claude;
    accountsList = s.accounts || (s.email ? [s.email] : []);
    renderAccountSelect();
    const pill = (ok, label) => `<span class="pill ${ok ? 'ok' : 'err'}">${label}${ok ? '' : ' unavailable'}</span>`;
    $('#status').innerHTML = (s.email ? `<span class="pill ok">${escapeHtml(s.email)}</span>` : '') + pill(s.gmail, 'HPSA Mail');
    const logoutBtn = $('#logoutBtn');
    if (logoutBtn) logoutBtn.style.display = s.gmail ? '' : 'none';
    return s;
  } catch (err) {
    $('#status').innerHTML = err.code === 'bad_token'
      ? '<span class="pill err">Server neu gestartet – Seite neu laden</span>'
      : '<span class="pill err">Server offline</span>';
    return { gmail: false, claude: false };
  }
}

// ---------- Avatar: Initialen + stabile Farbe aus dem Namen ----------
function avatarInitials(name) {
  const parts = String(name || '?').trim().split(/[\s@.]+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}
function avatarColor(name) {
  // Flach, im Akzent-Ton: nur die Helligkeit variiert je Absender (bleibt im Farbschema)
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 100;
  const pct = 55 + (h % 41); // 55–95 % Akzent, Rest Fläche
  return `color-mix(in srgb, var(--accent) ${pct}%, var(--surface))`;
}

// ---------- Datum hübsch formatieren ----------
function fmtDate(d) {
  if (!d) return '';
  const date = new Date(d);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

// ---------- Mailliste laden (Ordner + Suche, mit Nachladen) ----------
const PAGE = 30;
let loadedCount = 0;
let loadingMore = false;
let noMoreMails = false;

function appendMailItem(m, list) {
  const el = document.createElement('div');
  el.className = 'mailitem' + (m.seen ? '' : ' unread');
  const name = m.fromName || m.from;
  const acctBadge = (currentAccount === 'all' && m.account) ? `<span class="acct-badge">${escapeHtml(m.account.split('@')[0])}</span>` : '';
  el.innerHTML = `
    <div class="avatar" style="background:${avatarColor(name)}">${escapeHtml(avatarInitials(name))}</div>
    <div class="content">
      <div class="row1">
        <span class="from">${escapeHtml(name)}</span>
        <span class="date">${fmtDate(m.date)}</span>
      </div>
      <div class="subject">${acctBadge}${escapeHtml(m.subject)}</div>
    </div>
    <button class="star-btn${m.flagged ? ' on' : ''}" title="Mit Stern markieren" data-icon="star" data-icon-size="16"></button>`;
  const mailAcct = m.account || currentAccount;
  el.draggable = true;
  el.dataset.uid = m.uid;
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', String(m.uid) + '|' + (mailAcct || ''));
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  el.addEventListener('click', () => openMail(m.uid, el, mailAcct));
  const star = el.querySelector('.star-btn');
  star.addEventListener('click', (e) => {
    e.stopPropagation();
    const now = !star.classList.contains('on');
    star.classList.toggle('on', now);
    toggleStar(m.uid, now, mailAcct);
  });
  list.appendChild(el);
}

async function loadMails() {
  const list = $('#mailList');
  loadedCount = 0; noMoreMails = false;
  list.innerHTML = `<div class="placeholder">${currentQuery ? 'Suche …' : 'Lade …'}</div>`;
  const params = new URLSearchParams({ limit: String(PAGE), folder: currentFolder, account: currentAccount || '', offset: '0' });
  if (currentQuery) params.set('q', currentQuery);
  try {
    const { mails } = await api('/api/mails?' + params.toString());
    if (!mails.length) {
      const msg = currentQuery ? `Keine Treffer für „${escapeHtml(currentQuery)}".` : 'Keine Mails in diesem Ordner.';
      list.innerHTML = `<div class="placeholder"><span class="big">${icon(currentQuery ? 'search' : 'inbox', 38)}</span>${msg}</div>`;
      return;
    }
    list.innerHTML = '';
    for (const m of mails) appendMailItem(m, list);
    loadedCount = mails.length;
    if (mails.length < PAGE) noMoreMails = true;
    renderLoadMore();
  } catch (err) {
    list.innerHTML = `<div class="placeholder"><span class="big">${icon('alert', 38)}</span>${escapeHtml(err.message)}</div>`;
  }
}

function renderLoadMore() {
  const list = $('#mailList');
  const old = $('#loadMoreBtn'); if (old) old.remove();
  // Bei „Alle Postfächer" gibt es kein sinnvolles Nachladen
  if (noMoreMails || currentAccount === 'all') return;
  const btn = document.createElement('button');
  btn.id = 'loadMoreBtn';
  btn.className = 'load-more';
  btn.textContent = 'Mehr laden';
  btn.addEventListener('click', loadMoreMails);
  list.appendChild(btn);
}

async function loadMoreMails() {
  if (loadingMore || noMoreMails) return;
  loadingMore = true;
  const btn = $('#loadMoreBtn'); if (btn) btn.textContent = 'Lädt …';
  const list = $('#mailList');
  const params = new URLSearchParams({ limit: String(PAGE), folder: currentFolder, account: currentAccount || '', offset: String(loadedCount) });
  if (currentQuery) params.set('q', currentQuery);
  try {
    const { mails } = await api('/api/mails?' + params.toString());
    for (const m of mails) appendMailItem(m, list);
    loadedCount += mails.length;
    if (mails.length < PAGE) noMoreMails = true;
  } catch { /* nichts */ }
  loadingMore = false;
  renderLoadMore();
}

// Auto-Nachladen beim Scrollen ans Ende
$('#mailList').addEventListener('scroll', (e) => {
  const el = e.target;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) loadMoreMails();
});

// ---------- Einzelne Mail öffnen ----------
async function openMail(uid, el, account) {
  document.querySelectorAll('.mailitem.active').forEach((n) => n.classList.remove('active'));
  if (el) el.classList.add('active');
  currentMailAccount = account || currentAccount || '';
  const view = $('#mailView');
  view.innerHTML = '<div class="placeholder">Lade Mail …</div>';
  try {
    const acctQ = '&account=' + encodeURIComponent(currentMailAccount);
    const mail = await api('/api/mail/' + uid + '?folder=' + encodeURIComponent(currentFolder) + acctQ);
    currentMail = mail;
    if (!mail.seen) { await hpsaJson('/api/threads/' + encodeURIComponent(uid), {method:'PATCH', body:JSON.stringify({isRead:true})}); mail.seen = true; }
    const unsubBtn = mail.unsubscribe
      ? `<button class="btn-ghost" id="unsubBtn">${icon('trash', 16)} Newsletter abbestellen</button>`
      : '';
    // Verschieben-Menü mit allen Ordnern außer dem aktuellen
    const moveOpts = foldersCache
      .filter((f) => f.path !== currentFolder)
      .map((f) => `<option value="${escapeHtml(f.path)}">${escapeHtml(f.label)}</option>`)
      .join('');
    const moveSel = moveOpts
      ? `<select id="moveSelect" class="move-select"><option value="">${'📁'} In Ordner verschieben …</option>${moveOpts}</select>`
      : '';
    const calBtn = mail.calendarEvent
      ? `<button class="btn-ghost" id="calBtn">${icon('calendar', 16)} Termin übernehmen</button>`
      : `<button class="btn-ghost" id="calAiBtn">${icon('calendar', 16)} Termin aus Mail (KI)</button>`;
    view.innerHTML = `
      <div class="mv-actions">
        <button class="btn-primary" id="replyBtn">${icon('reply', 16)} Antworten</button>
        <button class="btn-ghost" id="replyAllBtn" title="Allen antworten">${icon('reply', 16)} Allen</button>
        <button class="btn-ghost" id="forwardBtn" title="Weiterleiten">${icon('send', 16)} Weiterleiten</button>
        <button class="btn-ghost" id="seenBtn">${icon('check', 16)} ${mail.seen === false ? 'Als gelesen' : 'Als ungelesen'}</button>
        <button class="btn-ghost" id="archiveBtn">${icon('folder', 16)} Archivieren</button>
        <button class="btn-ghost" id="deleteBtn">${icon('trash', 16)} Löschen</button>\n        <button class="btn-ghost" id="spamBtn">${icon('flag', 16)} Report spam</button>
        <button class="btn-ghost" id="summarizeBtn">${icon('sparkles', 16)} Zusammenfassen</button>
        <button class="btn-ghost" id="replyAiBtn">${icon('sparkles', 16)} Schnellantwort</button>
        ${calBtn}
        ${unsubBtn}
        ${moveSel}
      </div>
      <h2>${escapeHtml(mail.subject)}
        <button class="star-btn star-lg${mail.flagged ? ' on' : ''}" id="mvStar" title="Mit Stern markieren" data-icon="star" data-icon-size="20"></button>
      </h2>
      <div class="meta">
        <div class="avatar" style="background:${avatarColor(mail.from)}">${escapeHtml(avatarInitials(mail.from))}</div>
        <span>${escapeHtml(mail.from)} · ${fmtDate(mail.date)}</span>
      </div>
      ${(mail.attachments && mail.attachments.length) ? `<div class="mail-attachments">${
        mail.attachments.map((a) =>
          `<button type="button" class="att-chip" data-attachment-id="${escapeHtml(a.id)}" data-filename="${escapeHtml(a.filename)}">` +
          `${icon('paperclip', 13)} ${escapeHtml(a.filename)} <span class="att-size">${fmtSize(a.size)}</span></button>`).join('')
      }</div>` : ''}
      <div id="mailSummary" class="mail-summary" style="display:none"></div>
      <div id="mailBody" class="body"></div>`;
    renderMailBody(mail);
    renderIcons(view);
    view.querySelectorAll('[data-attachment-id]').forEach(button => button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const response = await fetch('/api/attachments/' + encodeURIComponent(button.dataset.attachmentId), {headers:hpsaHeaders()});
        if (!response.ok) throw new Error('Attachment download failed');
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl; link.download = button.dataset.filename || 'attachment';
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
      } catch (error) { alert(error.message); }
      finally { button.disabled = false; }
    }));
    $('#replyBtn').addEventListener('click', () => openReply('reply'));
    $('#replyAllBtn').addEventListener('click', () => openReply('replyAll'));
    $('#forwardBtn').addEventListener('click', () => openReply('forward'));
    $('#seenBtn').addEventListener('click', () => toggleSeen(uid, mail.seen === false, currentMailAccount));
    $('#archiveBtn').addEventListener('click', () => archiveMail(uid, currentMailAccount));
    $('#deleteBtn').addEventListener('click', () => deleteMail(uid, currentMailAccount));\n    $('#spamBtn').addEventListener('click', async () => { await moveMail(uid, 'Spam', false, currentMailAccount); $('#mailView').innerHTML = '<div class="placeholder">Reported as spam.</div>'; });
    $('#summarizeBtn').addEventListener('click', summarizeCurrent);
    $('#replyAiBtn').addEventListener('click', () => {
      switchTab('chat');
      sendChat('Schlage eine freundliche, kurze Antwort auf diese E-Mail vor.');
    });
    if (mail.unsubscribe) $('#unsubBtn').addEventListener('click', () => unsubscribeCurrent(mail.unsubscribe));
    if (mail.calendarEvent) $('#calBtn').addEventListener('click', () => adoptEvent(mail.calendarEvent));
    else $('#calAiBtn').addEventListener('click', () => {
      switchTab('chat');
      sendChat('Suche in dieser E-Mail nach einem Termin (Datum/Uhrzeit) und trage ihn in den Kalender ein.');
    });
    const mvStar = $('#mvStar');
    mvStar.addEventListener('click', () => {
      const now = !mvStar.classList.contains('on');
      mvStar.classList.toggle('on', now);
      toggleStar(uid, now, currentMailAccount);
    });
    const moveSelEl = $('#moveSelect');
    if (moveSelEl) moveSelEl.addEventListener('change', () => moveMail(uid, moveSelEl.value, false, currentMailAccount));
  } catch (err) {
    view.innerHTML = `<div class="placeholder"><span class="big">${icon('alert', 38)}</span>${escapeHtml(err.message)}</div>`;
  }
}

// ---------- Mail-Inhalt anzeigen (neueste Nachricht + einklappbarer Verlauf) ----------
function makeHtmlFrame(html) {
  const iframe = document.createElement('iframe');
  iframe.className = 'mail-html';
  iframe.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  iframe.srcdoc = `<!DOCTYPE html><html><head><base target="_blank"><meta charset="utf-8">` +
    `<style>html,body{margin:0;padding:4px 2px;background:#fff;color:#111;` +
    `font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.6;}` +
    `img{max-width:100%;height:auto;}a{color:#2563eb;}table{max-width:100%;}` +
    `blockquote,.gmail_quote{border-left:3px solid #c7d2e8;margin:6px 0 6px 2px;padding:2px 0 2px 14px;color:#5a6577;background:#f7f9fc;border-radius:0 8px 8px 0;}` +
    `</style></head><body>${html}</body></html>`;
  iframe.addEventListener('load', () => {
    try { iframe.style.height = Math.min(iframe.contentDocument.body.scrollHeight + 28, 6000) + 'px'; }
    catch { iframe.style.height = '500px'; }
  });
  return iframe;
}
// HTML am ersten Zitat-Anfang in "neueste Nachricht" + "Verlauf" teilen
function splitHtmlThread(html) {
  const m = html.match(/<blockquote|<div[^>]*class="[^"]*gmail_quote/i);
  if (!m || m.index < 20) return { latest: html, history: null };
  return { latest: html.slice(0, m.index), history: html.slice(m.index) };
}
function buildHistoryToggle(container, fillFn) {
  const toggle = document.createElement('button');
  toggle.className = 'thread-toggle';
  toggle.innerHTML = `${icon('reply', 14)} <span>Älteren Verlauf anzeigen</span>`;
  const hist = document.createElement('div');
  hist.className = 'thread-history';
  hist.style.display = 'none';
  toggle.addEventListener('click', () => {
    const show = hist.style.display === 'none';
    hist.style.display = show ? '' : 'none';
    toggle.classList.toggle('open', show);
    toggle.querySelector('span').textContent = show ? 'Verlauf ausblenden' : 'Älteren Verlauf anzeigen';
    if (show && !hist.dataset.loaded) { fillFn(hist); hist.dataset.loaded = '1'; }
  });
  container.appendChild(toggle);
  container.appendChild(hist);
}

function renderMailBody(mail) {
  const container = $('#mailBody');
  container.innerHTML = '';
  container.style.whiteSpace = '';
  if (mail.html && mail.html.trim()) {
    const { latest, history } = splitHtmlThread(mail.html);
    const card = document.createElement('div');
    card.className = 'thread-card latest';
    card.appendChild(makeHtmlFrame(latest));
    container.appendChild(card);
    if (history) buildHistoryToggle(container, (hist) => {
      const c = document.createElement('div'); c.className = 'thread-card';
      c.appendChild(makeHtmlFrame(history)); hist.appendChild(c);
    });
  } else {
    renderTextThread(container, mail.text || '(kein Textinhalt)');
  }
}

// Text-Mail in einzelne Verlaufs-Karten aufteilen
function parseTextSegments(text) {
  const headerRe = /^(Am\s.+\sschrieb.*:|On\s.+\swrote:|Le\s.+\sa écrit\s*:|Von:\s.+|From:\s.+|Gesendet von .*|-{2,}\s*(Ursprüngliche|Original|Weitergeleitete|Forwarded).*|_{5,}.*)$/i;
  const lines = text.split('\n');
  const segs = [];
  let cur = { header: null, lines: [] };
  for (const ln of lines) {
    const t = ln.trim();
    if (headerRe.test(t)) {
      if (cur.lines.length || cur.header) segs.push(cur);
      cur = { header: t, lines: [] };
    } else cur.lines.push(ln);
  }
  segs.push(cur);
  const clean = (a) => a.join('\n').replace(/^>+\s?/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return segs.map((s) => ({ header: s.header, body: clean(s.lines) })).filter((s) => s.header || s.body);
}
function renderTextThread(container, text) {
  const segs = parseTextSegments(text);
  if (segs.length <= 1) {
    container.style.whiteSpace = 'pre-wrap';
    container.textContent = text;
    return;
  }
  container.innerHTML = '';
  // erste = neueste Nachricht
  const first = document.createElement('div');
  first.className = 'thread-card latest';
  first.innerHTML = `<div class="thread-body">${escapeHtml(segs[0].body || '')}</div>`;
  container.appendChild(first);
  // Rest = einklappbarer Verlauf
  const older = segs.slice(1);
  buildHistoryToggle(container, (hist) => {
    older.forEach((s) => {
      const card = document.createElement('div');
      card.className = 'thread-card quoted';
      card.innerHTML = (s.header ? `<div class="thread-head">${icon('reply', 13)} ${escapeHtml(s.header)}</div>` : '') +
        `<div class="thread-body">${escapeHtml(s.body || '')}</div>`;
      hist.appendChild(card);
    });
  });
}

// ---------- Mail zusammenfassen (Claude, direkt in der Mail) ----------
async function summarizeCurrent() {
  if (!currentMail) return;
  const box = $('#mailSummary');
  box.style.display = '';
  box.innerHTML = `<div class="summary-head">${icon('sparkles', 15)} Zusammenfassung</div>` +
    `<div class="summary-body">… fasse zusammen …</div>`;
  const text = currentMail.text || (currentMail.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  try {
    const { summary } = await api('/api/summarize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: currentMail.subject, from: currentMail.from, text }),
    });
    box.querySelector('.summary-body').textContent = summary;
  } catch (err) {
    box.querySelector('.summary-body').textContent = '⚠️ ' + err.message;
  }
}

// ---------- Newsletter abbestellen ----------
async function unsubscribeCurrent(unsub) {
  const btn = $('#unsubBtn');
  const orig = btn.innerHTML;
  const sender = currentMail?.fromAddress || '';
  if (unsub.mailto) {
    if (!confirm('Eine Abmelde-Mail an den Absender senden? Damit wirst du aus dem Newsletter entfernt.')) return;
    btn.disabled = true;
    btn.textContent = 'Sende Abmeldung …';
    try {
      await api('/api/unsubscribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mailto: unsub.mailto, account: currentMailAccount }),
      });
      btn.textContent = '✓ Abgemeldet';
      promptCleanup(sender);
    } catch (err) {
      btn.disabled = false; btn.innerHTML = orig;
      if (unsub.http && confirm('Abmelde-Mail fehlgeschlagen. Stattdessen die Abmelde-Seite öffnen?')) {
        window.open(unsub.http, '_blank', 'noopener');
      } else {
        alert('Abbestellen fehlgeschlagen: ' + err.message);
      }
    }
  } else if (unsub.http) {
    window.open(unsub.http, '_blank', 'noopener');
    btn.textContent = '↗ Abmelde-Seite geöffnet';
    promptCleanup(sender);
  }
}

// ---------- Alle Mails eines Absenders aufräumen (sicher) ----------
async function promptCleanup(sender) {
  if (!sender) return;
  const dlg = $('#cleanupDialog');
  const txt = $('#cleanupText');
  const st = $('#cleanupStatus');
  st.textContent = '';
  txt.innerHTML = `Zähle bestehende Mails von <b>${escapeHtml(sender)}</b> …`;
  dlg.showModal();
  let count = 0;
  try {
    const r = await api('/api/bulk-from', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender, folder: currentFolder, action: 'count', account: currentMailAccount }),
    });
    count = r.count;
  } catch (err) { txt.textContent = '⚠️ ' + err.message; return; }
  if (!count) { txt.innerHTML = `Keine weiteren Mails von <b>${escapeHtml(sender)}</b> im Posteingang gefunden.`; return; }
  txt.innerHTML = `<b>${count}</b> Mail(s) von <b>${escapeHtml(sender)}</b> im Posteingang gefunden.<br>` +
    `Was möchtest du damit tun? <span style="color:var(--muted-2)">(Wichtige Mails desselben Absenders – z.B. von der Bank – würden mit erfasst, deshalb ist Archivieren empfohlen.)</span>`;

  const run = async (action) => {
    st.textContent = action === 'archive' ? 'Archiviere …' : 'Verschiebe in Papierkorb …';
    try {
      const r = await api('/api/bulk-from', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sender, folder: currentFolder, action, account: currentMailAccount }),
      });
      st.textContent = `✓ ${r.count} Mail(s) ${action === 'archive' ? 'in den Newsletter-Ordner verschoben' : 'in den Papierkorb verschoben'}.`;
      await loadFolders();
      loadMails();
      setTimeout(() => dlg.close(), 1300);
    } catch (err) { st.textContent = '⚠️ ' + err.message; }
  };
  $('#cleanupArchive').onclick = () => run('archive');
  $('#cleanupTrash').onclick = () => { if (confirm(`Wirklich ${count} Mail(s) von ${sender} in den Papierkorb verschieben?`)) run('trash'); };
}

// ---------- Tabs ----------
function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tabpanel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

// ---------- Chatbot mit mehreren Sitzungen ----------
const CHAT_WELCOME = 'Hallo! 👋 Ich bin HPSA Mail. Ich kann dein Postfach für dich bedienen – sag mir z.B.:\n' +
  '• „Such alle Newsletter und archiviere sie"\n' +
  '• „Schreib an max@firma.de eine Zusage für morgen"\n' +
  '• „Finde Mails von der Bank"\n' +
  '• „Erstelle morgen 15 Uhr Termin Zahnarzt"';
let chats = [];
let activeChatId = null;

function newId() { return 'c' + Date.now() + Math.floor(Math.random() * 1000); }
function activeChat() { return chats.find((c) => c.id === activeChatId); }
function saveChats() {
  localStorage.setItem('xeo-chats', JSON.stringify(chats));
  localStorage.setItem('xeo-active-chat', activeChatId || '');
}
function loadChats() {
  try { chats = JSON.parse(localStorage.getItem('xeo-chats') || '[]'); } catch { chats = []; }
  activeChatId = localStorage.getItem('xeo-active-chat') || null;
  if (!chats.length) { newChat(); return; }
  if (!activeChat()) activeChatId = chats[0].id;
  renderChatList();
  renderChatLog();
}
function newChat() {
  const c = { id: newId(), title: 'Neuer Chat', messages: [] };
  chats.unshift(c);
  activeChatId = c.id;
  saveChats();
  renderChatList();
  renderChatLog();
}
function switchChat(id) {
  activeChatId = id;
  saveChats();
  renderChatLog();
}
function deleteChat(id) {
  chats = chats.filter((c) => c.id !== id);
  if (!chats.length) { newChat(); return; }
  if (activeChatId === id) activeChatId = chats[0].id;
  saveChats();
  renderChatList();
  renderChatLog();
}
function renderChatList() {
  const sel = $('#chatSelect');
  sel.innerHTML = chats.map((c) =>
    `<option value="${c.id}"${c.id === activeChatId ? ' selected' : ''}>${escapeHtml(c.title)}</option>`).join('');
}
function renderChatLog() {
  const log = $('#chatLog');
  log.innerHTML = '';
  const c = activeChat();
  if (!c || !c.messages.length) { addMsg('bot', CHAT_WELCOME); return; }
  for (const m of c.messages) addMsg(m.role === 'user' ? 'user' : 'bot', m.content);
}

function addMsg(role, text) {
  const log = $('#chatLog');
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'user' ? 'user' : 'bot');
  el.textContent = text;
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

async function sendChat(text) {
  if (!text || !text.trim()) return;
  const c = activeChat();
  if (!c) return;
  addMsg('user', text);
  c.messages.push({ role: 'user', content: text });
  if (c.title === 'Neuer Chat') { c.title = text.slice(0, 30) + (text.length > 30 ? '…' : ''); renderChatList(); }
  saveChats();
  const thinking = addMsg('bot', '…');
  try {
    const { reply, changed, mailChanged } = await api('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: c.messages,
        account: currentMailAccount || currentAccount,
        mailContext: currentMail ? { subject: currentMail.subject, from: currentMail.from, text: currentMail.text } : null,
      }),
    });
    thinking.textContent = reply;
    c.messages.push({ role: 'assistant', content: reply });
    saveChats();
    if (changed) { loadEvents(); loadTodos(); } // Kalender/Aufgaben aktualisieren
    if (mailChanged) { loadFolders(); loadMails(); } // Postfach hat sich geändert
  } catch (err) {
    thinking.textContent = '⚠️ ' + err.message;
  }
}

$('#chatSend').addEventListener('click', () => {
  const text = $('#chatText').value;
  $('#chatText').value = '';
  sendChat(text);
});
$('#chatText').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('#chatSend').click();
  }
});
$('#chatSelect').addEventListener('change', (e) => switchChat(e.target.value));
$('#newChatBtn').addEventListener('click', newChat);
$('#deleteChatBtn').addEventListener('click', () => {
  if (confirm('Diesen Chat löschen?')) deleteChat(activeChatId);
});

// ---------- News ----------
async function loadNews() {
  const box = $('#newsList');
  box.innerHTML = '<div class="placeholder">Lade News …</div>';
  try {
    const { items } = await api('/api/news');
    box.innerHTML = '';
    for (const it of items) {
      const el = document.createElement('div');
      el.className = 'newsitem';
      el.innerHTML = `<a href="${safeUrl(it.link)}" target="_blank" rel="noopener">${escapeHtml(it.title)}</a>
        <div class="src"><span class="dot">●</span> ${escapeHtml(it.source)} · ${fmtDate(it.date)}</div>`;
      box.appendChild(el);
    }
  } catch (err) {
    box.innerHTML = `<div class="placeholder"><span class="big">${icon('alert', 38)}</span>${escapeHtml(err.message)}</div>`;
  }
}
$('#newsRefresh').addEventListener('click', loadNews);

// ---------- Wikipedia ----------
async function searchWiki(term) {
  const q = (term ?? $('#wikiQuery').value).trim();
  if (!q) return;
  $('#wikiQuery').value = q;
  const box = $('#wikiResult');
  box.innerHTML = '<div class="placeholder">Suche …</div>';
  try {
    const data = await api('/api/wikipedia?q=' + encodeURIComponent(q));
    const alts = (data.alternatives || []).length
      ? `<div class="wiki-alts"><div class="wiki-alts-title">Weitere Treffer:</div>${
          data.alternatives.map((a) => `<button class="wiki-alt" data-title="${escapeHtml(a)}">${escapeHtml(a)}</button>`).join('')
        }</div>`
      : '';
    box.innerHTML = `
      ${data.thumbnail ? `<img src="${safeUrl(data.thumbnail)}" alt="" />` : ''}
      <h3>${escapeHtml(data.title)}</h3>
      <p>${escapeHtml(data.extract || '')}</p>
      ${data.link ? `<a href="${safeUrl(data.link)}" target="_blank" rel="noopener">Ganzen Artikel öffnen →</a>` : ''}
      ${alts}`;
    box.querySelectorAll('.wiki-alt').forEach((b) =>
      b.addEventListener('click', () => searchWiki(b.dataset.title)));
  } catch (err) {
    box.innerHTML = `<div class="placeholder"><span class="big">${icon('search', 38)}</span>${escapeHtml(err.message)}</div>`;
  }
}
$('#wikiBtn').addEventListener('click', () => searchWiki());
$('#wikiQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchWiki(); });

// ---------- Theme (5 Farben, im Browser gespeichert) ----------
const THEME_VARS = ['--bg', '--surface', '--border', '--text', '--accent'];
const THEME_PRESETS = {
  dark:     { '--bg': '#11151c', '--surface': '#1a1f2b', '--border': '#2b3442', '--text': '#e6eaf0', '--accent': '#5b8def' },
  midnight: { '--bg': '#0c0e1a', '--surface': '#161a2e', '--border': '#2a2f4a', '--text': '#e7e9f5', '--accent': '#8b7cff' },
  forest:   { '--bg': '#0f1714', '--surface': '#172420', '--border': '#264034', '--text': '#e4efe8', '--accent': '#46c08a' },
  light:    { '--bg': '#f4f6fb', '--surface': '#ffffff', '--border': '#dbe1ec', '--text': '#1c2230', '--accent': '#3b6fe0' },
};

function applyTheme(theme) {
  for (const v of THEME_VARS) {
    if (theme[v]) document.documentElement.style.setProperty(v, theme[v]);
  }
  // Farbwähler auf aktuelle Werte setzen
  for (const v of THEME_VARS) {
    const input = document.querySelector(`input[data-var="${v}"]`);
    if (input && theme[v]) input.value = theme[v];
  }
}
function currentTheme() {
  const t = {};
  for (const v of THEME_VARS) {
    t[v] = getComputedStyle(document.documentElement).getPropertyValue(v).trim() || THEME_PRESETS.dark[v];
  }
  return t;
}
function saveTheme(theme) { localStorage.setItem('meinmail-theme', JSON.stringify(theme)); }
function loadSavedTheme() {
  try {
    const saved = JSON.parse(localStorage.getItem('meinmail-theme') || 'null');
    if (saved) applyTheme(saved);
    else applyTheme(THEME_PRESETS.dark);
  } catch { applyTheme(THEME_PRESETS.dark); }
}

const themeDialog = $('#themeDialog');
$('#themeBtn').addEventListener('click', () => { applyTheme(currentTheme()); $('#sigInput').value = getSignature(); themeDialog.showModal(); });
$('#sigInput').addEventListener('input', (e) => localStorage.setItem('xeo-signature', e.target.value));
document.querySelectorAll('input[data-var]').forEach((input) => {
  input.addEventListener('input', () => {
    document.documentElement.style.setProperty(input.dataset.var, input.value);
    saveTheme(currentTheme());
  });
});
document.querySelectorAll('.theme-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = THEME_PRESETS[btn.dataset.preset];
    if (preset) { applyTheme(preset); saveTheme(preset); }
  });
});
$('#themeReset').addEventListener('click', () => { applyTheme(THEME_PRESETS.dark); saveTheme(THEME_PRESETS.dark); });

// ============================================================
//  KONTEN (mehrere Postfächer)
// ============================================================
function renderAccountSelect() {
  const sel = $('#accountSelect');
  if (!sel) return;
  if (accountsList.length <= 1) {
    sel.style.display = 'none';
    currentAccount = accountsList[0] || '';
    return;
  }
  sel.style.display = '';
  sel.innerHTML = ['<option value="all">📥 Alle Postfächer</option>']
    .concat(accountsList.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`)).join('');
  if (!currentAccount || (currentAccount !== 'all' && !accountsList.includes(currentAccount))) currentAccount = 'all';
  sel.value = currentAccount;
}
$('#accountSelect').addEventListener('change', (e) => {
  currentAccount = e.target.value;
  currentFolder = 'INBOX'; currentQuery = ''; $('#searchInput').value = '';
  $('#mailView').innerHTML = `<div class="placeholder"><span class="big">${icon('mail', 38)}</span>Wähle eine Mail aus der Liste.</div>`;
  loadFolders(); loadMails();
});
$('#addAccountBtn').addEventListener('click', () => {
  $('#loginEmail').value = ''; $('#loginPass').value = ''; $('#loginKey').value = '';
  $('#loginStatus').textContent = '';
  $('.login-sub') && ($('.login-sub').textContent = 'Weiteres Gmail-Konto hinzufügen');
  showLogin();
});

// ============================================================
//  ORDNER
// ============================================================
const FOLDER_META = {
  '\\Inbox':     { name: 'Posteingang', icon: 'inbox' },
  '\\Sent':      { name: 'Gesendet', icon: 'send' },
  '\\Drafts':    { name: 'Entwürfe', icon: 'drafts' },
  '\\Trash':     { name: 'Papierkorb', icon: 'trash' },
  '\\Junk':      { name: 'Spam', icon: 'alert' },
  '\\All':       { name: 'Alle Nachrichten', icon: 'inbox' },
  '\\Flagged':   { name: 'Markiert', icon: 'sparkles' },
  '\\Important': { name: 'Wichtig', icon: 'important' },
};
function folderLabel(f) {
  return FOLDER_META[f.special]?.name || f.name.replace(/^\[Gmail\]\//, '');
}
async function loadFolders() {
  let folders = [];
  try { ({ folders } = await api('/api/folders?account=' + encodeURIComponent(currentAccount || ''))); } catch { return; }
  folders.sort((a, b) => (a.path === 'INBOX' ? -1 : b.path === 'INBOX' ? 1 : 0));
  foldersCache = folders.map((f) => ({ ...f, label: folderLabel(f) }));
  const ul = $('#folderList');
  ul.innerHTML = '';
  const NAME_ICONS = { 'Newsletter': 'news', 'Archiviert': 'folder' };
  for (const f of foldersCache) {
    const meta = FOLDER_META[f.special] || { icon: NAME_ICONS[f.label] || 'folder' };
    const isCustom = !f.special; // nur selbst angelegte Ordner darf man löschen
    const li = document.createElement('li');
    li.className = f.path === currentFolder ? 'active' : '';
    li.innerHTML = `<span data-icon="${meta.icon}"></span> <span class="fname">${escapeHtml(f.label)}</span>` +
      (isCustom ? `<button class="folder-del icon-btn" title="Ordner löschen" data-icon="x" data-icon-size="14"></button>` : '');
    li.addEventListener('click', () => selectFolder(f.path, li));
    if (isCustom) {
      li.querySelector('.folder-del').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteFolder(f.path, f.label);
      });
    }
    // Drag & Drop: Mail auf diesen Ordner ziehen = verschieben
    li.addEventListener('dragover', (e) => {
      if (f.path === currentFolder) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      li.classList.add('drop-target');
    });
    li.addEventListener('dragleave', () => li.classList.remove('drop-target'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.classList.remove('drop-target');
      const [uid, acct] = e.dataTransfer.getData('text/plain').split('|');
      if (uid && f.path !== currentFolder) moveMail(uid, f.path, true, acct);
    });
    ul.appendChild(li);
  }
  renderSmartFolders(ul);
  renderIcons(ul);
}

// ---------- Smarte Postfächer (gespeicherte Suchen) ----------
function loadSmartFolders() {
  try { return JSON.parse(localStorage.getItem('xeo-smart') || '[]'); } catch { return []; }
}
function saveSmartFolders(list) { localStorage.setItem('xeo-smart', JSON.stringify(list)); }
function renderSmartFolders(ul) {
  const sf = loadSmartFolders();
  if (!sf.length) return;
  const head = document.createElement('li');
  head.className = 'folder-section';
  head.textContent = 'Smarte Postfächer';
  ul.appendChild(head);
  for (const s of sf) {
    const li = document.createElement('li');
    li.innerHTML = `<span data-icon="search"></span> <span class="fname">${escapeHtml(s.name)}</span>` +
      `<button class="folder-del icon-btn" title="Löschen" data-icon="x" data-icon-size="14"></button>`;
    li.addEventListener('click', () => openSmartFolder(s, li));
    li.querySelector('.folder-del').addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm(`Smartes Postfach „${s.name}" löschen?`)) { saveSmartFolders(loadSmartFolders().filter((x) => x.id !== s.id)); loadFolders(); }
    });
    ul.appendChild(li);
  }
}
function openSmartFolder(s, li) {
  // Suche über „Alle Nachrichten" (findet auch alte Mails), sonst Posteingang
  const all = foldersCache.find((f) => f.special === '\\All');
  currentFolder = all ? all.path : 'INBOX';
  currentQuery = s.query;
  $('#searchInput').value = s.query;
  document.querySelectorAll('#folderList li').forEach((n) => n.classList.remove('active'));
  if (li) li.classList.add('active');
  $('#mailView').innerHTML = `<div class="placeholder"><span class="big">${icon('search', 38)}</span>Smartes Postfach „${escapeHtml(s.name)}"</div>`;
  loadMails();
}
$('#smartFolderBtn').addEventListener('click', () => {
  const name = prompt('Name des smarten Postfachs (z.B. „Rechnungen"):');
  if (!name || !name.trim()) return;
  const query = prompt('Wonach soll gesucht werden? (Absender, Betreff oder Stichwort, z.B. „rechnung" oder „chef@firma.de")');
  if (!query || !query.trim()) return;
  const list = loadSmartFolders();
  list.push({ id: 'sf' + Date.now(), name: name.trim(), query: query.trim() });
  saveSmartFolders(list);
  loadFolders();
});

function selectFolder(path, li) {
  currentFolder = path;
  currentQuery = '';
  $('#searchInput').value = '';
  document.querySelectorAll('#folderList li').forEach((n) => n.classList.remove('active'));
  if (li) li.classList.add('active');
  $('#mailView').innerHTML = `<div class="placeholder"><span class="big">${icon('mail', 38)}</span>Wähle eine Mail aus der Liste.</div>`;
  loadMails();
}
$('#newFolderBtn').addEventListener('click', async () => {
  const name = prompt('Name des neuen Ordners:');
  if (!name || !name.trim()) return;
  try {
    await api('/api/folders', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() }),
    });
    await loadFolders();
  } catch (err) { alert('Ordner anlegen fehlgeschlagen: ' + err.message); }
});
async function deleteFolder(path, label) {
  if (!confirm(`Ordner „${label}" wirklich löschen?\n(Mails darin gehen bei Gmail in „Alle Nachrichten" nicht verloren.)`)) return;
  try {
    await api('/api/folders', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    if (currentFolder === path) { currentFolder = 'INBOX'; loadMails(); }
    await loadFolders();
  } catch (err) { alert('Ordner löschen fehlgeschlagen: ' + err.message); }
}
async function moveMail(uid, toFolder, fromDrag, account) {
  if (!toFolder) return;
  // Beim Ziehen sofort optisch aus der Liste entfernen (fühlt sich flott an)
  if (fromDrag) {
    const item = document.querySelector(`.mailitem[data-uid="${uid}"]`);
    if (item) { item.style.transition = 'opacity .15s, transform .15s'; item.style.opacity = '0'; item.style.transform = 'translateX(20px)'; }
  }
  try {
    await api('/api/move', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, fromFolder: currentFolder, toFolder, account: account || currentAccount }),
    });
    // Nur die Mailansicht leeren, wenn genau diese Mail offen war (oder per Dropdown verschoben)
    if (!fromDrag && currentMail) {
      $('#mailView').innerHTML = `<div class="placeholder"><span class="big">${icon('folder', 38)}</span>Mail verschoben.</div>`;
    }
    loadMails();
  } catch (err) {
    alert('Verschieben fehlgeschlagen: ' + err.message);
    loadMails();
  }
}

// ============================================================
//  TRENNER: Mailliste / Mailansicht verschiebbar machen
// ============================================================
(function setupResizer() {
  const resizer = $('#mailResizer');
  const pane = document.querySelector('.mailpane');
  if (!resizer || !pane) return;
  const saved = localStorage.getItem('xeo-listh');
  if (saved) pane.style.setProperty('--list-h', saved);
  let dragging = false;
  resizer.addEventListener('mousedown', (e) => { dragging = true; e.preventDefault(); document.body.style.userSelect = 'none'; });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const rect = pane.getBoundingClientRect();
    const searchH = $('.mailsearch')?.offsetHeight || 0;
    let h = e.clientY - rect.top - searchH;
    h = Math.max(80, Math.min(h, rect.height - 160)); // Grenzen
    pane.style.setProperty('--list-h', h + 'px');
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.userSelect = '';
    const v = getComputedStyle(pane).getPropertyValue('--list-h').trim();
    if (v) localStorage.setItem('xeo-listh', v);
  });
})();

// ============================================================
//  SUCHE
// ============================================================
let searchTimer;
$('#searchInput').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  searchTimer = setTimeout(() => { currentQuery = q; loadMails(); }, 450);
});

// ============================================================
//  KONTAKTE (Vorschläge beim Schreiben)
// ============================================================
async function loadContactsCache() {
  try { ({ contacts: contactsCache } = await api('/api/contacts')); } catch { /* egal */ }
}
(function setupContactAutocomplete() {
  const cTo = $('#cTo');
  const sug = $('#cToSuggest');
  if (!cTo || !sug) return;
  cTo.addEventListener('input', () => {
    const q = cTo.value.toLowerCase().trim();
    if (!q) { sug.style.display = 'none'; return; }
    const matches = contactsCache.filter((c) =>
      c.address.toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q)).slice(0, 6);
    if (!matches.length) { sug.style.display = 'none'; return; }
    sug.innerHTML = matches.map((c) =>
      `<div class="suggest-item" data-addr="${escapeHtml(c.address)}">` +
      `<b>${escapeHtml(c.name || c.address)}</b>${c.name ? `<span>${escapeHtml(c.address)}</span>` : ''}</div>`).join('');
    sug.style.display = '';
    sug.querySelectorAll('.suggest-item').forEach((it) =>
      it.addEventListener('mousedown', () => { cTo.value = it.dataset.addr; sug.style.display = 'none'; }));
  });
  cTo.addEventListener('blur', () => setTimeout(() => { sug.style.display = 'none'; }, 150));
})();

// ============================================================
//  SEITENLEISTE BREITE ZIEHEN (vertikaler Trenner)
// ============================================================
(function setupSidebarResizer() {
  const resizer = $('#sidebarResizer');
  const layout = document.querySelector('.layout');
  if (!resizer || !layout) return;
  const saved = localStorage.getItem('xeo-sidebar-w');
  if (saved) layout.style.setProperty('--sidebar-w', saved);
  let dragging = false;
  resizer.addEventListener('mousedown', (e) => { dragging = true; e.preventDefault(); document.body.style.userSelect = 'none'; });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    // Breite = Abstand vom rechten Fensterrand
    let w = window.innerWidth - e.clientX;
    w = Math.max(0, Math.min(w, window.innerWidth - 420)); // 0 = ganz zu
    layout.style.setProperty('--sidebar-w', w + 'px');
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.userSelect = '';
    localStorage.setItem('xeo-sidebar-w', getComputedStyle(layout).getPropertyValue('--sidebar-w').trim());
  });
  // Doppelklick setzt zurück
  resizer.addEventListener('dblclick', () => {
    layout.style.setProperty('--sidebar-w', '360px');
    localStorage.setItem('xeo-sidebar-w', '360px');
  });
})();

// ---------- Compose (frei bewegliches Fenster) ----------
const composeWin = $('#composeWindow');
let composeAttachments = []; // [{filename, contentType, dataBase64, size}]
let replyContext = null;     // beim Antworten: { subject, from, text, messageId }
let cwChat = [];             // Mini-Chat-Verlauf im Schreibfenster
let composeAccount = '';     // von welchem Konto gesendet wird

function showComposeTab(show) {
  const tab = $('#composeTab');
  if (show) {
    $('#composeTabLabel').textContent = $('#cSubject').value.trim() || $('#composeTitle').textContent || 'Neue Mail';
    tab.classList.add('show');
  } else {
    tab.classList.remove('show');
  }
}
function openComposeWindow() {
  composeWin.classList.add('open');
  showComposeTab(false);
  // Mini-Chat zurücksetzen
  cwChat = [];
  $('#cwChatLog').innerHTML = '';
  $('#cwAssistPanel').style.display = 'none';
}
function closeComposeWindow() { composeWin.classList.remove('open'); showComposeTab(false); }
function minimizeCompose(min) {
  if (min) { composeWin.classList.remove('open'); showComposeTab(true); }
  else { composeWin.classList.add('open'); showComposeTab(false); }
}
$('#cwClose').addEventListener('click', closeComposeWindow);
$('#cwMin').addEventListener('click', () => minimizeCompose(true));
$('#composeTab').addEventListener('click', () => minimizeCompose(false));
$('#composeTabClose').addEventListener('click', (e) => { e.stopPropagation(); closeComposeWindow(); });
// Fenster über den Kopf ziehen
(function makeComposeDraggable() {
  const header = $('#cwHeader');
  let dragging = false, ox = 0, oy = 0;
  header.addEventListener('mousedown', (e) => {
    if (e.target.closest('.cw-btn')) return;
    dragging = true;
    const r = composeWin.getBoundingClientRect();
    ox = e.clientX - r.left; oy = e.clientY - r.top;
    document.body.style.userSelect = 'none';
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    let left = e.clientX - ox, top = e.clientY - oy;
    left = Math.max(0, Math.min(left, window.innerWidth - 120));
    top = Math.max(0, Math.min(top, window.innerHeight - 50));
    composeWin.style.left = left + 'px';
    composeWin.style.top = top + 'px';
  });
  window.addEventListener('mouseup', () => { dragging = false; document.body.style.userSelect = ''; });
})();

// ---------- Entwurf automatisch speichern + Status anzeigen ----------
let draftSaveTimer = null;
function setSaveState(state) {
  const el = $('#cwSaveState');
  if (state === 'saving') { el.textContent = '● nicht gespeichert'; el.className = 'cw-savestate unsaved'; }
  else if (state === 'saved') {
    const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    el.textContent = '✓ gespeichert ' + t; el.className = 'cw-savestate';
  } else { el.textContent = ''; el.className = 'cw-savestate'; }
}
function saveDraftNow() {
  const d = { to: $('#cTo').value, subject: $('#cSubject').value, text: $('#cText').value, reply: !!replyContext };
  if (!d.to && !d.subject && !d.text) { localStorage.removeItem('xeo-draft'); setSaveState(''); return; }
  localStorage.setItem('xeo-draft', JSON.stringify(d));
  setSaveState('saved');
}
function markDraftUnsaved() {
  setSaveState('saving');
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(saveDraftNow, 800);
}
function clearDraft() { localStorage.removeItem('xeo-draft'); clearTimeout(draftSaveTimer); setSaveState(''); }
['#cTo', '#cSubject', '#cText'].forEach((sel) => $(sel).addEventListener('input', markDraftUnsaved));

// Antworten / Allen antworten / Weiterleiten
function openReply(mode = 'reply') {
  if (!currentMail) return;
  const m = currentMail;
  const sender = m.fromAddress || m.from;
  const subj = m.subject || '';
  const plain = m.text || (m.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const isMine = (a) => myEmail && a && a.toLowerCase() === myEmail.toLowerCase();

  let to = '', cc = '', subject = subj, title = '', body = '';
  replyContext = null;
  if (mode === 'forward') {
    title = 'Weiterleiten';
    subject = /^fwd:/i.test(subj) ? subj : 'Fwd: ' + subj;
    body = `\n\n---------- Weitergeleitete Nachricht ----------\nVon: ${m.from}\n` +
      `Datum: ${m.date ? new Date(m.date).toLocaleString('de-DE') : ''}\nBetreff: ${subj}\n\n${plain}`;
    $('#cText').placeholder = '';
  } else {
    replyContext = { subject: subj, from: m.from, text: plain, messageId: m.messageId || '', threadId: m.threadId || m.uid || '' };
    subject = /^re:/i.test(subj) ? subj : 'Re: ' + subj;
    to = sender;
    if (mode === 'replyAll') {
      const others = [...(m.toAddresses || []), ...(m.ccAddresses || [])]
        .filter((a) => a && !isMine(a) && a.toLowerCase() !== sender.toLowerCase());
      cc = [...new Set(others)].join(', ');
      title = 'Allen antworten';
    } else {
      title = 'Antwort an ' + sender;
    }
    $('#cText').placeholder = 'Antwort schreiben – oder Stichworte eingeben und „✨ KI-Entwurf" klicken …';
  }

  $('#composeTitle').textContent = title;
  $('#cTo').value = to;
  $('#cCc').value = cc;
  $('#cBcc').value = '';
  $('#ccBccRow').style.display = cc ? 'flex' : 'none';
  $('#cSubject').value = subject;
  $('#cText').value = body + (getSignature() ? '\n\n' + getSignature() : '');
  $('#cStatus').textContent = '';
  $('#cToSuggest').style.display = 'none';
  composeAttachments = [];
  renderComposeAttachments();
  setSaveState('');
  composeAccount = currentMailAccount || (currentAccount === 'all' ? accountsList[0] : currentAccount) || '';
  loadContactsCache();
  openComposeWindow();
}

function fmtSize(b) {
  if (!b) return '';
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(0) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}
function renderComposeAttachments() {
  const box = $('#cAttachList');
  box.innerHTML = composeAttachments.map((a, i) =>
    `<span class="att-chip">${icon('paperclip', 13)} ${escapeHtml(a.filename)} <span class="att-size">${fmtSize(a.size)}</span>` +
    `<button class="att-x" data-i="${i}" title="Entfernen">${icon('x', 12)}</button></span>`).join('');
  const total = composeAttachments.reduce((s, a) => s + a.size, 0);
  $('#cAttachInfo').textContent = composeAttachments.length ? `${composeAttachments.length} Anhang/Anhänge · ${fmtSize(total)}` : '';
  box.querySelectorAll('.att-x').forEach((b) => b.addEventListener('click', () => {
    composeAttachments.splice(+b.dataset.i, 1);
    renderComposeAttachments();
  }));
}
$('#cAttachBtn').addEventListener('click', () => $('#cFile').click());
$('#cFile').addEventListener('change', (e) => {
  const files = [...e.target.files];
  for (const f of files) {
    const reader = new FileReader();
    reader.onload = () => {
      const dataBase64 = String(reader.result).split(',')[1] || '';
      composeAttachments.push({ filename: f.name, contentType: f.type || 'application/octet-stream', dataBase64, size: f.size });
      const total = composeAttachments.reduce((s, a) => s + a.size, 0);
      if (total > 24 * 1048576) {
        composeAttachments.pop();
        $('#cAttachInfo').textContent = '⚠️ Zu groß – Gmail erlaubt max. ~25 MB.';
      }
      renderComposeAttachments();
    };
    reader.readAsDataURL(f);
  }
  e.target.value = '';
});

$('#ccBccToggle').addEventListener('click', (e) => {
  e.stopPropagation();
  const row = $('#ccBccRow');
  row.style.display = row.style.display === 'none' ? 'flex' : 'none';
});
$('#composeBtn').addEventListener('click', () => {
  replyContext = null;
  composeAccount = (currentAccount === 'all' ? accountsList[0] : currentAccount) || accountsList[0] || '';
  $('#composeTitle').textContent = 'Neue Mail' + (accountsList.length > 1 && composeAccount ? ' (von ' + composeAccount + ')' : '');
  $('#cText').placeholder = '';
  $('#cStatus').textContent = '';
  $('#cToSuggest').style.display = 'none';
  $('#cCc').value = ''; $('#cBcc').value = ''; $('#ccBccRow').style.display = 'none';
  composeAttachments = [];
  renderComposeAttachments();
  // Gespeicherten Entwurf wiederherstellen (falls vorhanden und kein Antwort-Entwurf)
  let restored = false;
  try {
    const d = JSON.parse(localStorage.getItem('xeo-draft') || 'null');
    if (d && !d.reply && (d.to || d.subject || d.text)) {
      $('#cTo').value = d.to || ''; $('#cSubject').value = d.subject || ''; $('#cText').value = d.text || '';
      setSaveState('saved'); restored = true;
    }
  } catch { /* egal */ }
  if (!restored) {
    const sig = getSignature();
    $('#cTo').value = ''; $('#cSubject').value = ''; $('#cText').value = sig ? '\n\n' + sig : '';
    setSaveState('');
  }
  loadContactsCache();
  openComposeWindow();
});
$('#cSend').addEventListener('click', async () => {
  $('#cStatus').textContent = 'Sende …';
  try {
    const body = {
      to: $('#cTo').value, cc: $('#cCc').value, bcc: $('#cBcc').value,
      subject: $('#cSubject').value, text: $('#cText').value, attachments: composeAttachments,
      account: composeAccount,
    };
    if (replyContext?.messageId) { body.inReplyTo = replyContext.messageId; body.references = replyContext.messageId; body.threadId = replyContext.threadId; }
    await api('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    $('#cStatus').textContent = '✅ Gesendet!';
    clearDraft();
    setTimeout(() => closeComposeWindow(), 900);
  } catch (err) {
    $('#cStatus').textContent = '⚠️ ' + err.message;
  }
});
$('#cAiDraft').addEventListener('click', async () => {
  const intent = $('#cText').value.trim();
  let prompt;
  if (replyContext) {
    // Geführte Antwort: nutzt die Originalmail + (optional) deine Stichworte
    prompt = 'Schreibe eine passende, freundliche E-Mail-ANTWORT auf die unten stehende Nachricht. ' +
      (intent ? `Berücksichtige unbedingt, was ich antworten möchte: „${intent}". ` : '') +
      'Gib NUR den Antwort-Text aus (keinen Betreff). Schreibe auf Deutsch, natürlich und höflich.\n\n' +
      `--- Ursprüngliche E-Mail von ${replyContext.from} ---\nBetreff: ${replyContext.subject}\n\n${(replyContext.text || '').slice(0, 3000)}`;
  } else {
    if (!intent && !$('#cSubject').value.trim()) {
      $('#cStatus').textContent = 'Schreib erst ein Stichwort, woraus die KI den Entwurf macht.'; return;
    }
    prompt = `Schreibe eine freundliche, professionelle E-Mail zu folgendem Stichwort. Gib NUR den E-Mail-Text aus, ohne Betreff:\n\n${intent || $('#cSubject').value}`;
  }
  $('#cStatus').textContent = '✨ KI schreibt …';
  try {
    const { reply } = await api('/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }] }),
    });
    $('#cText').value = reply;
    $('#cStatus').textContent = '✨ Entwurf eingefügt – du kannst ihn anpassen, dann „Senden".';
  } catch (err) {
    $('#cStatus').textContent = '⚠️ ' + err.message;
  }
});

// ---------- Mini-Chat im Schreibfenster (mit HPSA Mail besprechen) ----------
$('#cwAssistToggle').addEventListener('click', () => {
  const p = $('#cwAssistPanel');
  p.style.display = p.style.display === 'none' ? '' : 'none';
  if (p.style.display !== 'none') $('#cwChatText').focus();
});
function cwAddMsg(role, text) {
  const log = $('#cwChatLog');
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'user' ? 'user' : 'bot');
  el.textContent = text;
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}
async function cwSend() {
  const text = $('#cwChatText').value.trim();
  if (!text) return;
  $('#cwChatText').value = '';
  cwAddMsg('user', text);
  cwChat.push({ role: 'user', content: text });
  const thinking = cwAddMsg('bot', '…');
  try {
    const { reply, draft, changed, mailChanged } = await api('/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: cwChat,
        account: composeAccount || currentAccount,
        draftMode: true,
        draft: $('#cText').value,
        originalMail: replyContext ? { subject: replyContext.subject, from: replyContext.from, text: replyContext.text } : null,
      }),
    });
    thinking.textContent = reply;
    cwChat.push({ role: 'assistant', content: reply });
    if (typeof draft === 'string' && draft) {
      $('#cText').value = draft; // HPSA Mail hat den Entwurf angepasst
    }
    if (changed) { loadEvents(); loadTodos(); }
    if (mailChanged) { loadFolders(); loadMails(); }
  } catch (err) {
    thinking.textContent = '⚠️ ' + err.message;
  }
}
$('#cwChatSend').addEventListener('click', cwSend);
$('#cwChatText').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cwSend(); } });

// ---------- Login / Logout ----------
function showLogin(prefillEmail) {
  if (prefillEmail) $('#loginEmail').value = prefillEmail;
  // Claude-Schlüssel nicht erneut abfragen, wenn schon eingerichtet
  $('#loginKeyLabel').style.display = 'none';
  $('#loginScreen').classList.remove('hidden');
}
function hideLogin() { $('#loginScreen').classList.add('hidden'); }

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginSubmit');
  const status = $('#loginStatus');
  btn.disabled = true;
  status.className = 'login-status';
  status.textContent = 'Melde an … (kann ein paar Sekunden dauern)';
  try {
    await api('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gmailUser: $('#loginEmail').value.trim(),
        gmailPassword: $('#loginPass').value,
        anthropicKey: $('#loginKey').value.trim(),
      }),
    });
    status.className = 'login-status ok';
    status.textContent = '✓ Angemeldet!';
    currentAccount = $('#loginEmail').value.trim(); // gerade hinzugefügtes/angemeldetes Konto zeigen
    $('#loginPass').value = '';
    hideLogin();
    await loadStatus();
    loadFolders();
    loadContactsCache();
    loadMails();
  } catch (err) {
    status.className = 'login-status err';
    status.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST' }); } catch { /* egal */ }
  currentMail = null;
  await loadStatus();
  showLogin();
});

// ============================================================
//  STERN (Mail markieren)
// ============================================================
async function toggleStar(uid, flagged, account) {
  try {
    await api('/api/flag', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, folder: currentFolder, flagged, account: account || currentAccount }),
    });
  } catch (err) { alert('Markieren fehlgeschlagen: ' + err.message); }
}

// ---------- gelesen/ungelesen ----------
async function toggleSeen(uid, seen, account) {
  try {
    await api('/api/seen', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, folder: currentFolder, seen, account: account || currentAccount }),
    });
    if (currentMail) currentMail.seen = seen;
    const b = $('#seenBtn');
    if (b) b.innerHTML = `${icon('check', 16)} ${seen ? 'Als ungelesen' : 'Als gelesen'}`;
    loadMails();
  } catch (err) { alert('Fehlgeschlagen: ' + err.message); }
}

// ---------- Mail löschen (in den Papierkorb verschieben) ----------
async function deleteMail(uid, account) {
  const trash = foldersCache.find((f) => f.special === '\\Trash');
  if (!trash) { alert('Papierkorb-Ordner nicht gefunden.'); return; }
  if (!confirm('Mail in den Papierkorb verschieben?')) return;
  await moveMail(uid, trash.path, true, account);
  $('#mailView').innerHTML = `<div class="placeholder"><span class="big">${icon('trash', 38)}</span>Mail in den Papierkorb verschoben.</div>`;
}

// ---------- Mail archivieren (in „Archiviert"-Ordner) ----------
async function archiveMail(uid, account) {
  const item = document.querySelector(`.mailitem[data-uid="${uid}"]`);
  if (item) { item.style.transition = 'opacity .15s'; item.style.opacity = '0'; }
  try {
    await api('/api/archive', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, fromFolder: currentFolder, account: account || currentAccount, folderName: 'Archiviert' }),
    });
    $('#mailView').innerHTML = `<div class="placeholder"><span class="big">${icon('folder', 38)}</span>Mail archiviert (Ordner „Archiviert").</div>`;
    await loadFolders();
    loadMails();
  } catch (err) { alert('Archivieren fehlgeschlagen: ' + err.message); loadMails(); }
}

// ---------- Signatur ----------
function getSignature() { return localStorage.getItem('xeo-signature') || ''; }

// ============================================================
//  KALENDER
// ============================================================
let eventsCache = [];
async function loadEvents() {
  try { ({ events: eventsCache } = await api('/api/events')); } catch { return; }
  renderEvents();
  renderCalendar();
}
function eventWhen(ev) {
  const d = ev.date ? new Date(ev.date + 'T' + (ev.time || '00:00')) : null;
  const datePart = d ? d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) : ev.date;
  return (ev.repeat === 'daily' ? 'täglich' : datePart) + (ev.time ? ' · ' + ev.time : '');
}
function renderEvents() {
  const box = $('#eventList');
  if (!box) return;
  const sorted = [...eventsCache].sort((a, b) =>
    (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  if (!sorted.length) {
    box.innerHTML = `<div class="placeholder"><span class="big">${icon('calendar', 36)}</span>Noch keine Termine.<br>Leg einen an oder sag HPSA Mail im Chat „erstelle morgen 15 Uhr Termin …".</div>`;
    return;
  }
  box.innerHTML = '';
  for (const ev of sorted) {
    const el = document.createElement('div');
    el.className = 'event-item';
    el.innerHTML = `<div class="event-when">${icon(ev.repeat === 'daily' ? 'bell' : 'calendar', 15)} ${escapeHtml(eventWhen(ev))}</div>
      <div class="event-title">${escapeHtml(ev.title)}</div>
      ${ev.note ? `<div class="event-note">${escapeHtml(ev.note)}</div>` : ''}
      <button class="event-del icon-btn" title="Termin löschen" data-icon="x" data-icon-size="14"></button>`;
    el.querySelector('.event-del').addEventListener('click', () => deleteEvent(ev.id));
    box.appendChild(el);
  }
  renderIcons(box);
}
async function addEventManual() {
  const title = $('#evTitle').value.trim();
  const date = $('#evDate').value;
  if (!title || !date) { alert('Bitte Titel und Datum eingeben.'); return; }
  try {
    await api('/api/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, date, time: $('#evTime').value, repeat: $('#evDaily').checked ? 'daily' : 'none' }),
    });
    $('#evTitle').value = ''; $('#evTime').value = ''; $('#evDaily').checked = false;
    loadEvents();
  } catch (err) { alert('Termin anlegen fehlgeschlagen: ' + err.message); }
}
async function deleteEvent(id) {
  try { await api('/api/events/' + id, { method: 'DELETE' }); loadEvents(); }
  catch (err) { alert('Löschen fehlgeschlagen: ' + err.message); }
}
async function adoptEvent(ev) {
  try {
    await api('/api/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ev),
    });
    await loadEvents();
    switchTab('cal');
  } catch (err) { alert('Termin übernehmen fehlgeschlagen: ' + err.message); }
}
$('#evAdd').addEventListener('click', addEventManual);
$('#evTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') addEventManual(); });

// ============================================================
//  GROSSE KALENDER-ANSICHT (Monatsraster, Apple-Stil)
// ============================================================
let calYear, calMonth;
function initCalDate() { const n = new Date(); calYear = n.getFullYear(); calMonth = n.getMonth(); }
function ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function eventsForDate(iso) {
  return eventsCache
    .filter((e) => e.repeat === 'daily' || e.date === iso)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}
function renderCalendar() {
  const grid = $('#calGrid');
  if (!grid) return;
  if (calYear === undefined) initCalDate();
  $('#calMonthLabel').textContent =
    new Date(calYear, calMonth, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const first = new Date(calYear, calMonth, 1);
  const startDow = (first.getDay() + 6) % 7; // Montag = 0
  const start = new Date(calYear, calMonth, 1 - startDow);
  const todayIso = ymd(new Date());
  grid.innerHTML = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = ymd(d);
    const cell = document.createElement('div');
    cell.className = 'cal-cell' + (d.getMonth() === calMonth ? '' : ' other') + (iso === todayIso ? ' today' : '');
    const evs = eventsForDate(iso);
    cell.innerHTML = `<div class="cal-daynum">${d.getDate()}</div>` +
      evs.slice(0, 3).map((e) =>
        `<div class="cal-chip${e.repeat === 'daily' ? ' daily' : ''}" data-id="${e.id}">${e.time ? `<b>${escapeHtml(e.time)}</b> ` : ''}${escapeHtml(e.title)}</div>`).join('') +
      (evs.length > 3 ? `<div class="cal-more">+${evs.length - 3} mehr</div>` : '');
    cell.addEventListener('click', () => quickAddEvent(iso));
    cell.querySelectorAll('.cal-chip').forEach((ch) => ch.addEventListener('click', (e) => {
      e.stopPropagation();
      const ev = eventsCache.find((x) => x.id === ch.dataset.id);
      if (ev && confirm(`„${ev.title}"${ev.time ? ' um ' + ev.time : ''}${ev.repeat === 'daily' ? ' (täglich)' : ''}\n\nDiesen Termin löschen?`)) deleteEvent(ev.id);
    }));
    grid.appendChild(cell);
  }
}
function calNav(delta) {
  calMonth += delta;
  if (calMonth < 0) { calMonth = 11; calYear--; }
  if (calMonth > 11) { calMonth = 0; calYear++; }
  renderCalendar();
}
async function quickAddEvent(iso) {
  const input = prompt('Neuer Termin am ' + iso + '\nTitel (Uhrzeit voranstellen möglich, z.B. "14:00 Zahnarzt"):');
  if (!input || !input.trim()) return;
  let title = input.trim();
  let time = '';
  const m = title.match(/^(\d{1,2})[:.](\d{2})\s+(.+)/);
  if (m) { time = m[1].padStart(2, '0') + ':' + m[2]; title = m[3]; }
  try {
    await api('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, date: iso, time }) });
    loadEvents();
  } catch (err) { alert('Anlegen fehlgeschlagen: ' + err.message); }
}
function showView(view) {
  document.querySelector('.layout').classList.toggle('cal-mode', view === 'cal');
  document.querySelectorAll('.vbtn').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'cal') renderCalendar();
}
document.querySelectorAll('.vbtn').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
$('#calPrev').addEventListener('click', () => calNav(-1));
$('#calNext').addEventListener('click', () => calNav(1));
$('#calToday').addEventListener('click', () => { initCalDate(); renderCalendar(); });

// ============================================================
//  AUFGABEN (To-do)
// ============================================================
let todosCache = [];
async function loadTodos() {
  try { ({ todos: todosCache } = await api('/api/todos')); } catch { return; }
  renderTodos();
}
function renderTodos() {
  const box = $('#todoList');
  if (!box) return;
  if (!todosCache.length) {
    box.innerHTML = `<div class="placeholder"><span class="big">${icon('checkCircle', 36)}</span>Keine Aufgaben.<br>Sag HPSA Mail „setz X auf die Liste" oder tipp oben.</div>`;
    return;
  }
  box.innerHTML = '';
  for (const t of todosCache) {
    const el = document.createElement('div');
    el.className = 'todo-item' + (t.done ? ' done' : '');
    el.innerHTML = `<button class="todo-check" title="Abhaken">${t.done ? icon('check', 14) : ''}</button>
      <span class="todo-txt">${escapeHtml(t.text)}</span>
      <button class="todo-del icon-btn" title="Löschen" data-icon="x" data-icon-size="14"></button>`;
    el.querySelector('.todo-check').addEventListener('click', () => toggleTodo(t.id, !t.done));
    el.querySelector('.todo-del').addEventListener('click', () => deleteTodo(t.id));
    box.appendChild(el);
  }
  renderIcons(box);
}
async function addTodoManual() {
  const text = $('#todoText').value.trim();
  if (!text) return;
  try {
    await api('/api/todos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    $('#todoText').value = '';
    loadTodos();
  } catch (err) { alert('Aufgabe anlegen fehlgeschlagen: ' + err.message); }
}
async function toggleTodo(id, done) {
  try { await api('/api/todos/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done }) }); loadTodos(); }
  catch (err) { alert(err.message); }
}
async function deleteTodo(id) {
  try { await api('/api/todos/' + id, { method: 'DELETE' }); loadTodos(); }
  catch (err) { alert(err.message); }
}
$('#todoAdd').addEventListener('click', addTodoManual);
$('#todoText').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTodoManual(); });

// ============================================================
//  ERINNERUNGEN (Browser-Benachrichtigungen)
// ============================================================
const notified = new Set(JSON.parse(localStorage.getItem('xeo-notified') || '[]'));
function setupReminders() {
  const hint = $('#notifyHint');
  if (!('Notification' in window)) { if (hint) hint.textContent = 'Dein Browser unterstützt keine Erinnerungen.'; return; }
  if (Notification.permission === 'granted') { if (hint) hint.textContent = '🔔 Erinnerungen sind aktiv.'; }
  else if (Notification.permission !== 'denied' && hint) {
    hint.innerHTML = '<button id="notifyAsk" class="btn-ghost">🔔 Erinnerungen aktivieren</button>';
    $('#notifyAsk').addEventListener('click', () => Notification.requestPermission().then(setupReminders));
  } else if (hint) { hint.textContent = 'Erinnerungen sind im Browser blockiert.'; }
  checkReminders();
  setInterval(checkReminders, 30000);
}
function checkReminders() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  for (const ev of eventsCache) {
    const date = ev.repeat === 'daily' ? todayIso : ev.date;
    if (!date) continue;
    const start = new Date(date + 'T' + (ev.time || '09:00'));
    const trigger = new Date(start.getTime() - (ev.remind || 10) * 60000);
    const key = ev.id + '@' + date;
    if (now >= trigger && now < new Date(start.getTime() + 60000) && !notified.has(key)) {
      notified.add(key);
      localStorage.setItem('xeo-notified', JSON.stringify([...notified].slice(-200)));
      const when = ev.time ? ' um ' + ev.time : '';
      new Notification('📅 ' + ev.title, { body: 'Termin' + when + (ev.note ? ' · ' + ev.note : '') });
    }
  }
}

// ---------- Buttons & Start ----------
$('#refreshBtn').addEventListener('click', () => { loadFolders(); loadMails(); });

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// Links aus fremden Quellen (RSS, Wikipedia): nur http(s), immer escaped
function safeUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) ? escapeHtml(u) : '#';
}

(async function init() {
  loadSavedTheme();
  renderIcons();
  const s = await loadStatus();
  if (s.gmail) {
    hideLogin();
    loadFolders();
    loadContactsCache();
    loadMails();
  } else {
    showLogin(s.email);
  }
  loadChats();
  loadEvents();
  loadTodos();
  setupReminders();
})();
