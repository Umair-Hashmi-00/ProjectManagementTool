/* ================= Orbit — front-end (vanilla JS SPA + WebSockets) ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong'), { status: r.status });
  return d;
}

const ICONS = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  tasks: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  msg: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;

/* ---------- state & utilities ---------- */
let ME = null, rt = 0, B = null, curPid = null, onlineIds = new Set(), openCard = null, dragId = null, unread = 0;
let page = '';
const PRIO = ['Low', 'Medium', 'High', 'Urgent'];

function ago(s) {
  const t = new Date(s.replace(' ', 'T') + 'Z'), d = (Date.now() - t) / 1000;
  if (d < 45) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago';
  if (d < 604800) return Math.floor(d / 86400) + 'd ago';
  return t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
const mention = t => esc(t).replace(/(^|\s)@(\w{3,20})/g, '$1<span class="mention">@$2</span>');
const av = (u, size = '', extra = '') => `<span class="av ${size} ${extra}" style="--h:${u.hue}" title="${esc(u.display_name)}">${u.avatar ? esc(u.avatar) : esc((u.display_name || '?')[0].toUpperCase())}</span>`;
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function dueInfo(d, done) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d + 'T00:00:00'), diff = Math.round((x - t) / 864e5);
  const fmt = x.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (done) return { label: fmt, cls: 'ok' };
  if (diff < 0) return { label: 'Overdue · ' + fmt, cls: 'late' };
  if (diff === 0) return { label: 'Today', cls: 'soon' };
  if (diff === 1) return { label: 'Tomorrow', cls: 'soon' };
  return { label: fmt, cls: '' };
}
const dueChip = (d, done) => { const i = dueInfo(d, done); return `<span class="due ${i.cls}">${ic('clock')}${esc(i.label)}</span>`; };

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3000);
}
function modal(html, mount, cls = '', onClose) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="mcard glass ${cls}"><button class="icon-btn mx" aria-label="Close">${ic('x')}</button>${html}</div>`;
  $('#modals').append(m);
  const close = () => { m.classList.add('out'); setTimeout(() => m.remove(), 180); onClose && onClose(); };
  m.addEventListener('mousedown', e => { if (e.target === m) close(); });
  $('.mx', m).onclick = close;
  mount && mount(m, close);
  return close;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = $$('.modal').pop(); m && $('.mx', m).click(); } });
document.addEventListener('mousemove', e => {
  $('#glow').style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
  const c = e.target.closest && e.target.closest('.glass');
  if (c) { const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px'); }
});

/* ================= WEBSOCKET (real-time) ================= */
let ws = null;
function setLive(on) { $$('.live').forEach(l => { l.classList.toggle('on', on); $('span', l).textContent = on ? 'Live' : 'Reconnecting…'; }); }
function connectWS() {
  if (!ME || (ws && ws.readyState < 2)) return;
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { setLive(true); joinProject(); };
  ws.onclose = () => { setLive(false); if (ME) setTimeout(connectWS, 2000); };
  ws.onmessage = e => { try { handleWS(JSON.parse(e.data)); } catch (err) { console.error(err); } };
}
function joinProject() { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'join', projectId: curPid })); }

const refreshBoardSoon = debounce(async m => {
  if (page !== 'board') return;
  await loadBoard();
  if (openCard && (!m || !m.cardId || m.cardId === openCard.id)) loadCardDetail();
}, 120);
const refreshHomeSoon = debounce(() => { if (page === 'home') pageHome($('#view'), rt, true); else if (page === 'tasks') pageTasks($('#view'), rt); refreshProjectsNav(); }, 200);

function handleWS(m) {
  if (m.type === 'presence') { if (m.projectId === curPid) { onlineIds = new Set(m.online); renderPresence(); } return; }
  if (m.type === 'notification') {
    unread++; setBadge(); toast('🔔 ' + m.notification.text);
    if (page === 'notifications') pageNotifications($('#view'), rt);
    return;
  }
  if (m.type !== 'project') return;
  if (m.event === 'member.removed' && m.targetId === ME.id) { toast('You were removed from a project'); if (curPid === m.projectId) location.hash = '#/'; else refreshHomeSoon(); return; }
  if (m.event === 'project.deleted') { if (m.actorId !== ME.id) toast(m.text); if (curPid === m.projectId) location.hash = '#/'; else refreshHomeSoon(); return; }
  if (m.text && m.actorId !== ME.id) toast(m.text);
  if (m.event === 'project.updated') refreshProjectsNav();
  if (m.projectId === curPid && page === 'board') refreshBoardSoon(m); else refreshHomeSoon();
}

/* ================= AUTH SCREEN ================= */
function renderAuth() {
  $('#app').innerHTML = `
  <div class="auth">
    <section class="hero">
      <a class="logo" style="padding-left:0;margin-bottom:30px"><span class="logo-mark"></span><span class="grad">Orbit</span></a>
      <h1>Plan together.<br><span class="grad">Move as one.</span></h1>
      <p class="lead">Boards, tasks and conversations in a single workspace. See your team's changes the instant they happen.</p>
      <div class="chips"><span class="chip">📋 Project boards</span><span class="chip">👥 Team projects</span><span class="chip">✅ Task assignment</span><span class="chip">💬 Task comments</span><span class="chip">⚡ Real-time sync</span></div>
      <div class="mini">
        <div class="mk glass"><div class="bar g4"></div>Design new landing page<small><span>🎯 High</span><span>Sara, Hina</span></small></div>
        <div class="mk glass"><div class="bar g3"></div>Build responsive navbar<small><span>💬 3 comments</span><span>Omar</span></small></div>
        <div class="mk glass"><div class="bar g1"></div>Payment integration<small><span>🔥 Urgent</span><span>Bilal</span></small></div>
      </div>
    </section>
    <section class="authcard glass rise">
      <div class="tabs"><button class="on" data-tab="login">Log in</button><button data-tab="register">Sign up</button></div>
      <form id="loginForm">
        <h2>Welcome back</h2><p class="sub">Log in to your workspace.</p>
        <label class="field">Email or username<input name="identifier" required autocomplete="username"></label>
        <label class="field">Password<input name="password" type="password" required autocomplete="current-password"></label>
        <div class="err" hidden></div>
        <button class="btn primary wide" style="margin-top:20px">Log in</button>
        <div class="or">or</div>
        <button type="button" class="btn ghost wide" id="demoBtn">✨ Try the demo workspace</button>
      </form>
      <form id="regForm" hidden>
        <h2>Create your account</h2><p class="sub">Start collaborating in seconds.</p>
        <label class="field">Full name<input name="display_name" maxlength="40" required></label>
        <label class="field">Username<input name="username" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" title="3-20 letters, numbers or underscores" required></label>
        <label class="field">Email<input name="email" type="email" required></label>
        <label class="field">Password<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
        <div class="err" hidden></div>
        <button class="btn primary wide" style="margin-top:20px">Create account</button>
      </form>
    </section>
  </div>`;
  $$('.tabs button').forEach(b => b.onclick = () => {
    $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#loginForm').hidden = b.dataset.tab !== 'login'; $('#regForm').hidden = b.dataset.tab !== 'register';
  });
  const submit = (form, url) => form.addEventListener('submit', async e => {
    e.preventDefault(); const err = $('.err', form); err.hidden = true;
    try { ME = (await api(url, 'POST', Object.fromEntries(new FormData(form)))).user; location.hash = '#/'; start(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  submit($('#loginForm'), '/api/login'); submit($('#regForm'), '/api/register');
  $('#demoBtn').onclick = async () => {
    try { ME = (await api('/api/login', 'POST', { identifier: 'sara', password: 'demo1234' })).user; location.hash = '#/'; start(); }
    catch (ex) { toast(ex.message); }
  };
}

/* ================= SHELL ================= */
const navItem = (path, icon, label, extra = '') => `<a href="#${path}" data-path="${path}">${ic(icon)}<span>${label}</span>${extra}</a>`;
function renderShell() {
  $('#app').innerHTML = `
  <div class="shell">
    <aside class="side">
      <a class="logo" href="#/"><span class="logo-mark"></span><span class="grad">Orbit</span></a>
      <nav class="nav">
        ${navItem('/', 'home', 'Dashboard')}${navItem('/tasks', 'tasks', 'My tasks')}
        ${navItem('/notifications', 'bell', 'Notifications', '<i class="badge" data-badge hidden></i>')}
      </nav>
      <h4>Projects</h4><div class="plist" id="plist"></div>
      <div class="live"><i></i><span>Connecting…</span></div>
      <div class="me glass">${av(ME, 'sm')}<div class="who"><b>${esc(ME.display_name)}</b><span>@${esc(ME.username)}</span></div>
        <button class="icon-btn" id="logoutBtn" title="Log out">${ic('logout')}</button></div>
    </aside>
    <main class="main"><div id="view"></div></main>
    <nav class="bottom">
      <a href="#/" data-path="/">${ic('home')}</a><a href="#/tasks" data-path="/tasks">${ic('tasks')}</a>
      <a href="#/notifications" data-path="/notifications">${ic('bell')}<i class="badge" data-badge hidden></i></a>
      <button id="logoutBtn2">${ic('logout')}</button>
    </nav>
  </div>`;
  const out = async () => { ME = null; ws && ws.close(); await api('/api/logout', 'POST'); location.hash = ''; renderAuth(); };
  $('#logoutBtn').onclick = $('#logoutBtn2').onclick = out;
}
function setBadge() { $$('[data-badge]').forEach(b => { b.hidden = !unread; b.textContent = unread > 9 ? '9+' : unread; }); }
function setActive() {
  const h = location.hash.slice(1) || '/';
  $$('[data-path]').forEach(a => { const p = a.dataset.path; a.classList.toggle('on', p === '/' ? h === '/' : h === p); });
  $$('#plist a').forEach(a => a.classList.toggle('on', curPid && a.dataset.pid == curPid));
}
async function refreshProjectsNav() {
  try {
    const ps = await api('/api/projects');
    $('#plist').innerHTML = ps.map(p => `<a href="#/p/${p.id}" data-pid="${p.id}"><i class="g${p.color}"></i>${esc(p.name)}</a>`).join('');
    setActive();
  } catch (e) { /* ignore */ }
}

/* ================= DASHBOARD ================= */
const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const pcardHTML = p => {
  const pct = p.total ? Math.round(p.done / p.total * 100) : 0;
  return `<a class="pcard glass rise" href="#/p/${p.id}"><div class="pstrip g${p.color}"></div><div class="pbody">
    <h3>${esc(p.name)}</h3><p class="sub clamp">${esc(p.description || 'No description yet.')}</p>
    <div class="prog"><i style="width:${pct}%"></i></div>
    <div class="pmeta"><span>${p.done}/${p.total} tasks done</span><div class="stack">${p.members.map(m => av(m, 'xs')).join('')}</div></div></div></a>`;
};
const taskRowHTML = t => `<div class="trow glass ${t.done ? 'done' : ''} p${t.priority}" data-href="#/p/${t.project_id}/c/${t.id}">
  <span class="dot"></span><div class="tinfo"><b>${esc(t.title)}</b><span class="sub">${esc(t.project_name)} · ${esc(t.column_name)}</span></div>
  ${t.due_date ? dueChip(t.due_date, t.done) : ''}</div>`;

async function pageHome(v, tok, silent) {
  page = 'home'; curPid = null; joinProject();
  const [ps, tasks] = await Promise.all([api('/api/projects'), api('/api/my-tasks')]);
  if (tok !== rt) return;
  const open = tasks.filter(t => !t.done), late = open.filter(t => t.due_date && dueInfo(t.due_date).cls === 'late');
  v.innerHTML = `<div class="wrap">
    <header class="ph"><div><h1>${greeting()}, <span class="grad">${esc(ME.display_name.split(' ')[0])}</span></h1><p>Here is what's happening across your projects.</p></div>
      <button class="btn primary" id="newProj">${ic('plus')} New project</button></header>
    <div class="stats">
      <div class="stat glass"><b>${ps.length}</b><span>Projects</span></div>
      <div class="stat glass"><b>${open.length}</b><span>Open tasks for me</span></div>
      <div class="stat glass late"><b>${late.length}</b><span>Overdue</span></div>
      <div class="stat glass good"><b>${tasks.length - open.length}</b><span>Completed</span></div></div>
    <h2 class="sec">Your projects</h2>
    <div class="pgrid">${ps.map(pcardHTML).join('')}<button class="newp" id="newProj2"><span class="plus">+</span><b>Create a project</b><span class="sub">Invite your team and start planning</span></button></div>
    <h2 class="sec">Up next</h2>
    ${open.length ? open.slice(0, 5).map(taskRowHTML).join('') : '<div class="empty glass"><div class="emo">🎉</div><p>No open tasks. Enjoy the calm.</p></div>'}
  </div>`;
  $('#newProj').onclick = $('#newProj2').onclick = () => projectModal();
  if (!silent) refreshProjectsNav();
}

function projectModal(p) {
  let color = p ? p.color : 4;
  modal(`<h3>${p ? 'Project settings' : 'New project'}</h3><p class="sub">${p ? 'Update the details of your project.' : 'A board with To Do, In Progress, In Review and Done columns is created for you.'}</p>
    <label class="field">Project name<input id="pn" maxlength="60" value="${esc(p ? p.name : '')}" placeholder="e.g. Final Year Project"></label>
    <label class="field">Description<textarea id="pd" rows="3" maxlength="200" placeholder="What is this project about?">${esc(p ? p.description : '')}</textarea></label>
    <label class="field">Colour</label><div class="swatches">${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<button type="button" class="sw g${i} ${i === color ? 'on' : ''}" data-c="${i}"></button>`).join('')}</div>
    <button class="btn primary wide" id="ps" style="margin-top:22px">${p ? 'Save changes' : 'Create project'}</button>
    ${p ? '<button class="btn danger wide" id="pdel" style="margin-top:10px">Delete project</button>' : ''}`, (m, close) => {
    $$('.sw', m).forEach(s => s.onclick = () => { color = +s.dataset.c; $$('.sw', m).forEach(x => x.classList.toggle('on', x === s)); });
    $('#ps', m).onclick = async () => {
      try {
        const body = { name: $('#pn', m).value, description: $('#pd', m).value, color };
        if (p) { await api('/api/projects/' + p.id, 'PUT', body); close(); toast('Project updated'); }
        else { const r = await api('/api/projects', 'POST', body); close(); location.hash = '#/p/' + r.id; }
      } catch (e) { toast(e.message); }
    };
    if (p) $('#pdel', m).onclick = async () => {
      if (!confirm(`Delete “${p.name}” and all its tasks? This cannot be undone.`)) return;
      try { await api('/api/projects/' + p.id, 'DELETE'); close(); } catch (e) { toast(e.message); }
    };
    $('#pn', m).focus();
  });
}

/* ================= MY TASKS ================= */
async function pageTasks(v, tok) {
  page = 'tasks'; curPid = null; joinProject();
  const tasks = await api('/api/my-tasks');
  if (tok !== rt) return;
  const open = tasks.filter(t => !t.done), done = tasks.filter(t => t.done);
  v.innerHTML = `<div class="wrap"><header class="ph"><div><h1>My tasks</h1><p>Everything assigned to you, across all projects.</p></div></header>
    ${open.length ? open.map(taskRowHTML).join('') : '<div class="empty glass"><div class="emo">✨</div><p>Nothing assigned to you right now.</p></div>'}
    ${done.length ? `<h2 class="sec">Completed</h2>${done.map(taskRowHTML).join('')}` : ''}</div>`;
}

/* ================= NOTIFICATIONS ================= */
async function pageNotifications(v, tok) {
  page = 'notifications'; curPid = null; joinProject();
  const ns = await api('/api/notifications');
  if (tok !== rt) return;
  const icon = { assign: 'tasks', comment: 'msg', mention: 'msg', move: 'activity', invite: 'userplus' };
  v.innerHTML = `<div class="wrap"><header class="ph"><div><h1>Notifications</h1><p>Assignments, mentions and updates, delivered live.</p></div></header>` +
    (ns.length ? ns.map(n => `<div class="note glass rise ${n.read ? '' : 'unread'}" data-href="#/p/${n.project_id}${n.card_id ? '/c/' + n.card_id : ''}">
      <span class="nico ${n.type}">${ic(icon[n.type] || 'bell')}</span>${av(n, 'sm')}
      <div style="flex:1;min-width:0">${esc(n.text)}</div><span class="sub">${ago(n.created_at)}</span></div>`).join('')
      : '<div class="empty glass"><div class="emo">🔔</div><p>You are all caught up.</p></div>') + '</div>';
  api('/api/notifications/read', 'POST').then(() => { unread = 0; setBadge(); });
}

/* ================= BOARD ================= */
const memberById = id => B.members.find(m => m.id === id);
const lastColId = () => B.columns[B.columns.length - 1].id;

function cardHTML(c) {
  const done = c.column_id === lastColId();
  const asg = c.assignees.map(memberById).filter(Boolean);
  return `<div class="kcard p${c.priority}" draggable="true" data-id="${c.id}"><span class="pbar"></span>
    <div class="ktitle">${esc(c.title)}</div>
    <div class="kmeta">${c.due_date ? dueChip(c.due_date, done) : ''}${c.comments ? `<span class="mchip">${ic('msg')}${c.comments}</span>` : ''}${c.description ? `<span class="mchip" title="Has description">${ic('edit')}</span>` : ''}
    <span class="stack">${asg.map(u => av(u, 'xs')).join('')}</span></div></div>`;
}
function columnHTML(col, i) {
  const last = i === B.columns.length - 1;
  return `<section class="col glass ${last ? 'done-col' : ''}" data-col="${col.id}">
    <header><h3>${esc(col.name)}</h3><span class="cnt">${col.cards.length}</span>
      <div class="ch-act"><button class="icon-btn" data-colact="rename" title="Rename">${ic('edit')}</button><button class="icon-btn" data-colact="del" title="Delete column">${ic('trash')}</button></div></header>
    <div class="cards">${col.cards.map(cardHTML).join('')}</div>
    <div class="addwrap"><button class="addbtn" data-addcard="${col.id}">+ Add task</button></div></section>`;
}
function presenceHTML() {
  return `<div class="stack">${B.members.map(m => av(m, 'sm', onlineIds.has(m.id) ? 'online-dot' : '')).join('')}</div>`;
}
function renderPresence() { const el = $('#presence'); if (el && B) el.innerHTML = presenceHTML() + `<span class="sub">${onlineIds.size} online</span>`; }

function renderBoard() {
  const view = $('#view'); if (!B || !view) return;
  const scroll = $('.board') ? $('.board').scrollLeft : 0;
  const { project, columns } = B;
  view.innerHTML = `
    <header class="bhead glass rise"><div class="bcolor g${project.color}"></div>
      <div class="btitle"><h1>${esc(project.name)}</h1><p>${esc(project.description || '')}</p></div>
      <div class="bright"><div id="presence" style="display:flex;align-items:center;gap:10px"></div>
        <button class="btn ghost sm" id="inviteBtn">${ic('userplus')} Team</button>
        <button class="btn ghost sm" id="actBtn">${ic('activity')} Activity</button>
        ${B.role === 'owner' ? `<button class="icon-btn" id="setBtn" title="Project settings">${ic('settings')}</button>` : ''}</div></header>
    <div class="board">${columns.map(columnHTML).join('')}<button class="addcol" id="addCol">+ Add column</button></div>`;
  $('.board').scrollLeft = scroll;
  renderPresence();
  $('#inviteBtn').onclick = teamModal; $('#actBtn').onclick = activityModal;
  if (B.role === 'owner') $('#setBtn').onclick = () => projectModal(B.project);
  $('#addCol').onclick = e => {
    e.target.outerHTML = `<form class="addcol" id="colForm"><input class="inp" id="colName" maxlength="40" placeholder="Column name…" autocomplete="off"><div class="addform"><div class="row"><button class="btn primary sm">Add column</button><button type="button" class="btn ghost sm" id="colCancel">Cancel</button></div></div></form>`;
    $('#colName').focus(); $('#colCancel').onclick = renderBoard;
    $('#colForm').onsubmit = async ev => { ev.preventDefault(); try { await api(`/api/projects/${curPid}/columns`, 'POST', { name: $('#colName').value }); await loadBoard(); } catch (er) { toast(er.message); } };
  };
}

let renderPending = false;
async function loadBoard() {
  try {
    B = await api(`/api/projects/${curPid}/board`);
    const typing = document.activeElement && document.activeElement.closest('.addform,#colForm') && document.activeElement.value;
    if (dragId || typing) { renderPending = true; return; }
    renderPending = false; renderBoard();
  } catch (e) {
    if (e.status === 404 || e.status === 403) { toast('That project is no longer available'); location.hash = '#/'; }
  }
}
document.addEventListener('focusout', () => setTimeout(() => { if (renderPending && page === 'board' && !dragId && !(document.activeElement && document.activeElement.closest('.addform,#colForm'))) { renderPending = false; renderBoard(); } }, 150));

async function pageBoard(v, tok, pid, cardId) {
  page = 'board'; curPid = pid; onlineIds = new Set(); setActive(); joinProject();
  v.innerHTML = '<div class="sk"></div><div class="sk"></div>';
  B = await api(`/api/projects/${pid}/board`);
  if (tok !== rt) return;
  renderBoard(); refreshProjectsNav();
  if (cardId) openCardModal(+cardId);
}

/* ---------- board interactions ---------- */
document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-href]');
  if (nav && !e.target.closest('a,button')) { location.hash = nav.dataset.href; return; }
  if (page !== 'board') return;
  const kc = e.target.closest('.kcard');
  if (kc) { openCardModal(+kc.dataset.id); return; }
  const add = e.target.closest('[data-addcard]');
  if (add) {
    const colId = add.dataset.addcard, wrap = add.parentElement;
    wrap.innerHTML = `<form class="addform"><textarea placeholder="Task title…" maxlength="160"></textarea><div class="row"><button class="btn primary sm">Add task</button><button type="button" class="btn ghost sm" data-cancel>Cancel</button></div></form>`;
    const ta = $('textarea', wrap); ta.focus();
    ta.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); wrap.querySelector('form').requestSubmit(); } });
    $('[data-cancel]', wrap).onclick = () => { renderPending = false; renderBoard(); };
    wrap.querySelector('form').onsubmit = async ev => {
      ev.preventDefault(); const title = ta.value.trim(); if (!title) return;
      try { await api(`/api/columns/${colId}/cards`, 'POST', { title }); ta.value = ''; renderPending = false; await loadBoard(); setTimeout(() => { const b = $(`[data-addcard="${colId}"]`); b && b.click(); }, 30); }
      catch (er) { toast(er.message); }
    };
    return;
  }
  const ca = e.target.closest('[data-colact]');
  if (ca) {
    const colEl = ca.closest('.col'), id = colEl.dataset.col, col = B.columns.find(c => c.id == id);
    try {
      if (ca.dataset.colact === 'rename') { const n = prompt('Rename column', col.name); if (n && n.trim()) { await api('/api/columns/' + id, 'PUT', { name: n }); await loadBoard(); } }
      else if (confirm(`Delete column “${col.name}” and its ${col.cards.length} task(s)?`)) { await api('/api/columns/' + id, 'DELETE'); await loadBoard(); }
    } catch (er) { toast(er.message); }
  }
});

/* drag & drop (HTML5) */
const getPH = () => $('.drop-ph') || Object.assign(document.createElement('div'), { className: 'drop-ph' });
document.addEventListener('dragstart', e => {
  const k = e.target.closest && e.target.closest('.kcard'); if (!k) return;
  dragId = +k.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragId));
  setTimeout(() => k.classList.add('dragging'), 0);
});
document.addEventListener('dragover', e => {
  if (!dragId) return;
  const col = e.target.closest('.col'); if (!col) return;
  e.preventDefault();
  $$('.col.over').forEach(c => c !== col && c.classList.remove('over')); col.classList.add('over');
  const cards = $('.cards', col), ph = getPH();
  const after = [...cards.querySelectorAll('.kcard:not(.dragging)')].find(k => { const r = k.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  after ? cards.insertBefore(ph, after) : cards.appendChild(ph);
});
function endDrag() { $$('.drop-ph').forEach(p => p.remove()); $$('.dragging,.over').forEach(x => x.classList.remove('dragging', 'over')); dragId = null; }
document.addEventListener('dragend', () => { endDrag(); if (renderPending) loadBoard(); });
document.addEventListener('drop', async e => {
  const id = dragId, col = e.target.closest && e.target.closest('.col'); if (!id || !col) return;
  e.preventDefault();
  const cards = $('.cards', col), ph = $('.drop-ph'); let index = 0;
  for (const k of cards.children) { if (k === ph) break; if (k.classList.contains('kcard') && !k.classList.contains('dragging')) index++; }
  endDrag();
  try { await api(`/api/cards/${id}/move`, 'POST', { column_id: +col.dataset.col, index }); await loadBoard(); }
  catch (er) { toast(er.message); loadBoard(); }
});

/* ---------- team & activity modals ---------- */
function teamModal() {
  const render = m => {
    $('#tlist', m).innerHTML = B.members.map(u => `<div class="mrow">${av(u, 'sm', onlineIds.has(u.id) ? 'online-dot' : '')}
      <div class="uinfo"><b>${esc(u.display_name)}${u.id === ME.id ? ' (you)' : ''}</b><span>@${esc(u.username)}</span></div>
      <span class="role">${u.role}</span>
      ${u.role !== 'owner' && (B.role === 'owner' || u.id === ME.id) ? `<button class="btn ghost sm" data-rm="${u.id}">${u.id === ME.id ? 'Leave' : 'Remove'}</button>` : ''}</div>`).join('');
    $$('[data-rm]', m).forEach(b => b.onclick = async () => {
      const self = +b.dataset.rm === ME.id;
      if (!confirm(self ? 'Leave this project?' : 'Remove this member?')) return;
      try { await api(`/api/projects/${curPid}/members/${b.dataset.rm}`, 'DELETE'); if (!self) { await loadBoard(); render(m); } } catch (e) { toast(e.message); }
    });
  };
  modal(`<h3>Team</h3><p class="sub">Add people by username or email. They can see and edit everything in this project.</p>
    <form class="cform" id="invForm" style="margin-top:16px"><input class="inp" id="invIn" placeholder="Search name, username or email…" autocomplete="off"><button class="btn primary sm">${ic('userplus')} Add</button></form>
    <div class="sugg" id="sugg"></div><h4>Members</h4><div id="tlist"></div>`, (m, close) => {
    render(m);
    const search = debounce(async () => {
      const t = $('#invIn', m).value.trim();
      if (!t) { $('#sugg', m).innerHTML = ''; return; }
      try {
        const us = await api(`/api/users/search?q=${encodeURIComponent(t)}&project=${curPid}`);
        $('#sugg', m).innerHTML = us.map(u => `<button type="button" class="mem" data-u="${esc(u.username)}">${av(u, 'xs')}<span>${esc(u.display_name)} <small class="muted">@${esc(u.username)}</small></span></button>`).join('');
        $$('[data-u]', m).forEach(b => b.onclick = () => { $('#invIn', m).value = b.dataset.u; $('#invForm', m).requestSubmit(); });
      } catch (e) { /* ignore */ }
    }, 200);
    $('#invIn', m).oninput = search;
    $('#invForm', m).onsubmit = async ev => {
      ev.preventDefault();
      try { await api(`/api/projects/${curPid}/members`, 'POST', { identifier: $('#invIn', m).value }); $('#invIn', m).value = ''; $('#sugg', m).innerHTML = ''; toast('Member added 🎉'); await loadBoard(); render(m); }
      catch (e) { toast(e.message); }
    };
    m._render = () => render(m);
  });
}
function activityModal() {
  modal(`<h3>Activity</h3><p class="sub">Everything that happened in this project.</p><div style="margin-top:12px">${
    B.activity.length ? B.activity.map(a => `<div class="act-li"><b>${esc(a.display_name)}</b> ${esc(a.text)} <span style="float:right">${ago(a.created_at)}</span></div>`).join('') : '<p class="muted">Nothing yet.</p>'}</div>`);
}

/* ================= TASK MODAL ================= */
function openCardModal(id) {
  if (openCard) return;
  history.replaceState(null, '', `#/p/${curPid}/c/${id}`);
  const cols = B.columns;
  openCard = { id, el: null };
  modal(`<input class="ctitle" id="ct" maxlength="160">
    <div class="sub" style="margin:2px 0 0">in <b id="ccol"></b></div>
    <div class="cgrid"><div>
      <label class="lbl" style="margin-top:14px">Description</label>
      <textarea class="inp" id="cd" rows="5" maxlength="4000" placeholder="Add more details about this task…" style="margin:0"></textarea>
      <h4>Comments <span class="muted" id="ccnt"></span></h4>
      <div id="cmlist"></div>
      <form class="cform" id="cmform">${av(ME, 'sm')}<input class="inp" id="cmin" maxlength="1000" placeholder="Write a comment… use @username to mention" autocomplete="off"><button class="btn primary sm" aria-label="Send">${ic('send')}</button></form>
    </div><aside class="cside">
      <div><span class="lbl">Status</span><select class="inp" id="cs" style="margin:0">${cols.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
      <div><span class="lbl">Priority</span><div class="prio">${PRIO.map((p, i) => `<button type="button" class="p${i}" data-pr="${i}">${p}</button>`).join('')}</div></div>
      <div><span class="lbl">Due date</span><input type="date" class="inp" id="cdue" style="margin:0"></div>
      <div><span class="lbl">Assignees</span><div id="cmem"></div></div>
      <div><span class="lbl">History</span><div id="cact"></div></div>
      <button class="btn danger sm wide" id="cdel">${ic('trash')} Delete task</button>
    </aside></div>`, (m, close) => {
    openCard.el = m; openCard.close = close;
    const save = async patch => { try { await api('/api/cards/' + id, 'PUT', patch); } catch (e) { toast(e.message); loadCardDetail(); } };
    $('#ct', m).onblur = () => { const v = $('#ct', m).value.trim(); if (v && openCard.data && v !== openCard.data.card.title) save({ title: v }); };
    $('#ct', m).onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
    $('#cd', m).onblur = () => { if (openCard.data && $('#cd', m).value !== openCard.data.card.description) save({ description: $('#cd', m).value }); };
    $$('[data-pr]', m).forEach(b => b.onclick = () => { $$('[data-pr]', m).forEach(x => x.classList.toggle('on', x === b)); save({ priority: +b.dataset.pr }); });
    $('#cdue', m).onchange = e => save({ due_date: e.target.value || null });
    $('#cs', m).onchange = async e => { try { await api(`/api/cards/${id}/move`, 'POST', { column_id: +e.target.value }); } catch (er) { toast(er.message); } };
    $('#cmform', m).onsubmit = async e => {
      e.preventDefault(); const inp = $('#cmin', m), text = inp.value.trim(); if (!text) return;
      try { await api(`/api/cards/${id}/comments`, 'POST', { content: text }); inp.value = ''; } catch (er) { toast(er.message); }
    };
    $('#cdel', m).onclick = async () => {
      if (!confirm('Delete this task permanently?')) return;
      try { await api('/api/cards/' + id, 'DELETE'); close(); toast('Task deleted'); } catch (er) { toast(er.message); }
    };
    m.addEventListener('click', async e => {
      const mb = e.target.closest('[data-asg]');
      if (mb) { try { await api(`/api/cards/${id}/assign`, 'POST', { user_id: +mb.dataset.asg }); } catch (er) { toast(er.message); } }
      const dc = e.target.closest('[data-delc]');
      if (dc) { try { await api('/api/comments/' + dc.dataset.delc, 'DELETE'); } catch (er) { toast(er.message); } }
    });
    loadCardDetail();
  }, 'wide', () => { openCard = null; if (curPid && page === 'board' && /^#\/p\/\d+\/c\//.test(location.hash)) history.replaceState(null, '', '#/p/' + curPid); });
}

async function loadCardDetail() {
  if (!openCard) return;
  const m = openCard.el, id = openCard.id;
  try {
    const d = await api('/api/cards/' + id);
    if (!openCard || openCard.id !== id) return;
    openCard.data = d;
    const c = d.card, focused = document.activeElement;
    if (focused !== $('#ct', m)) $('#ct', m).value = c.title;
    if (focused !== $('#cd', m)) $('#cd', m).value = c.description;
    if (focused !== $('#cdue', m)) $('#cdue', m).value = c.due_date || '';
    $('#cs', m).value = c.column_id;
    $('#ccol', m).textContent = (B.columns.find(x => x.id === c.column_id) || {}).name || '';
    $$('[data-pr]', m).forEach(b => b.classList.toggle('on', +b.dataset.pr === c.priority));
    $('#cmem', m).innerHTML = B.members.map(u => { const on = c.assignees.includes(u.id); return `<button type="button" class="mem ${on ? 'on' : ''}" data-asg="${u.id}">${av(u, 'xs')}<span>${esc(u.display_name)}</span>${on ? '<b class="tick">✓</b>' : ''}</button>`; }).join('');
    $('#ccnt', m).textContent = d.comments.length ? `(${d.comments.length})` : '';
    $('#cmlist', m).innerHTML = d.comments.length ? d.comments.map(x => `<div class="cm">${av(x, 'sm')}<div class="cmb"><div><b>${esc(x.display_name)}</b><span class="sub">${ago(x.created_at)}</span>${x.can_delete ? `<button class="icon-btn" data-delc="${x.id}" title="Delete">${ic('x')}</button>` : ''}</div><p>${mention(x.content)}</p></div></div>`).join('') : '<p class="sub" style="margin-bottom:10px">No comments yet. Start the conversation!</p>';
    $('#cact', m).innerHTML = d.activity.length ? d.activity.map(a => `<div class="act-li"><b>${esc(a.display_name)}</b> ${esc(a.text)}</div>`).join('') : '<p class="sub">No history yet.</p>';
  } catch (e) {
    if (e.status === 404 || e.status === 403) { toast('This task was deleted'); openCard && openCard.close(); }
  }
}

/* ================= ROUTER ================= */
async function route() {
  if (!ME) return;
  const tok = ++rt, v = $('#view');
  const parts = (location.hash.slice(1) || '/').split('/').filter(Boolean);
  $$('.modal .mx').forEach(b => b.click());
  setActive(); window.scrollTo(0, 0);
  v.innerHTML = '<div class="wrap"><div class="sk"></div><div class="sk"></div></div>';
  try {
    const [a, b, , d] = parts;
    if (!a) await pageHome(v, tok);
    else if (a === 'tasks') await pageTasks(v, tok);
    else if (a === 'notifications') await pageNotifications(v, tok);
    else if (a === 'p' && b) await pageBoard(v, tok, +b, d);
    else location.replace('#/');
  } catch (e) {
    if (tok !== rt) return;
    if (e.status === 404 || e.status === 403) { toast('Project not found'); location.replace('#/'); return; }
    v.innerHTML = `<div class="empty glass"><div class="emo">⚠️</div><p>${esc(e.message)}</p><a class="btn primary" href="#/">Back to dashboard</a></div>`;
  }
}
window.addEventListener('hashchange', route);

function start() {
  renderShell(); connectWS(); refreshProjectsNav();
  api('/api/me').then(r => { unread = r.unread || 0; setBadge(); });
  route();
}
(async () => {
  try { const r = await api('/api/me'); if (r.user) { ME = r.user; unread = r.unread; start(); setBadge(); } else renderAuth(); }
  catch (e) { renderAuth(); }
})();
