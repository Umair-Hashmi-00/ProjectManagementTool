const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const sessionParser = session({
  secret: 'orbit-dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600 * 1000 }
});
app.use(express.json({ limit: '100kb' }));
app.use(sessionParser);
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
const uid = req => req.session.userId || 0;
const auth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: 'Please log in' });
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const fail = (res, msg, code = 400) => { res.status(code).json({ error: msg }); return null; };
const publicUser = u => ({ id: u.id, username: u.username, display_name: u.display_name, avatar: u.avatar, hue: u.hue, created_at: u.created_at });
const getUser = id => db.prepare('SELECT * FROM users WHERE id=?').get(id);
const memberRole = (pid, userId) => (db.prepare('SELECT role FROM project_members WHERE project_id=? AND user_id=?').get(pid, userId) || {}).role;
const memberIds = pid => db.prepare('SELECT user_id FROM project_members WHERE project_id=?').all(pid).map(r => r.user_id);
const q = (s, n = 60) => (s.length > n ? s.slice(0, n) + '…' : s);

function projectAccess(req, res, pid) {
  const role = memberRole(pid, uid(req));
  return role ? { role } : fail(res, 'Project not found or you are not a member', 404);
}
function cardAccess(req, res) {
  const card = db.prepare('SELECT * FROM cards WHERE id=?').get(req.params.id);
  if (!card) return fail(res, 'Task not found', 404);
  const role = memberRole(card.project_id, uid(req));
  return role ? { card, role } : fail(res, 'No access to this task', 403);
}
function cardJSON(id) {
  const c = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM comments m WHERE m.card_id = c.id) AS comments FROM cards c WHERE c.id=?`).get(id);
  c.assignees = db.prepare('SELECT user_id FROM card_assignees WHERE card_id=?').all(id).map(r => r.user_id);
  return c;
}

// ---------- real-time (WebSockets) ----------
const sockets = new Map(); // userId -> Set<ws>
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws')) return socket.destroy();
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return socket.destroy(); } catch (e) { return socket.destroy(); } }
  sessionParser(req, {}, () => {
    if (!req.session || !req.session.userId) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => { ws.userId = req.session.userId; wss.emit('connection', ws, req); });
  });
});

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function sendTo(userId, msg) { (sockets.get(userId) || []).forEach(ws => send(ws, msg)); }
function broadcast(pid, msg) { memberIds(pid).forEach(id => sendTo(id, msg)); }
function sendPresence(pid) {
  const online = new Set();
  wss.clients.forEach(c => { if (c.projectId === pid && c.readyState === 1) online.add(c.userId); });
  const msg = { type: 'presence', projectId: pid, online: [...online] };
  wss.clients.forEach(c => { if (c.projectId === pid) send(c, msg); });
}

wss.on('connection', ws => {
  if (!sockets.has(ws.userId)) sockets.set(ws.userId, new Set());
  sockets.get(ws.userId).add(ws);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    try {
      const m = JSON.parse(raw);
      if (m.type === 'join') {
        const prev = ws.projectId, pid = parseInt(m.projectId);
        ws.projectId = pid && memberRole(pid, ws.userId) ? pid : null;
        if (prev && prev !== ws.projectId) sendPresence(prev);
        if (ws.projectId) sendPresence(ws.projectId);
      }
    } catch (e) { /* ignore malformed messages */ }
  });
  ws.on('close', () => {
    const set = sockets.get(ws.userId); set && set.delete(ws);
    if (ws.projectId) sendPresence(ws.projectId);
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 30000);

function logActivity(pid, cardId, userId, text) {
  db.prepare('INSERT INTO activity (project_id, card_id, user_id, text) VALUES (?,?,?,?)').run(pid, cardId, userId, text);
}
function emit(pid, event, actorId, text, extra = {}) {
  broadcast(pid, { type: 'project', projectId: pid, event, actorId, text, ...extra });
}
function notify(userId, actorId, type, text, pid, cardId = null) {
  if (userId === actorId) return;
  const r = db.prepare('INSERT INTO notifications (user_id, actor_id, type, text, project_id, card_id) VALUES (?,?,?,?,?,?)').run(userId, actorId, type, text, pid, cardId);
  sendTo(userId, { type: 'notification', notification: notifRow(r.lastInsertRowid) });
}
const notifRow = id => db.prepare(`SELECT n.id, n.type, n.text, n.read, n.created_at, n.project_id, n.card_id,
  u.display_name, u.username, u.avatar, u.hue FROM notifications n JOIN users u ON u.id = n.actor_id WHERE n.id=?`).get(id);

// ---------- auth ----------
app.post('/api/register', (req, res) => {
  const username = clean(req.body.username, 20).toLowerCase();
  const display = clean(req.body.display_name, 40) || username;
  const email = clean(req.body.email, 100).toLowerCase();
  const pw = String(req.body.password || '');
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, 'Username: 3-20 letters, numbers or underscores');
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail(res, 'Please enter a valid email');
  if (pw.length < 6) return fail(res, 'Password must be at least 6 characters');
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) return fail(res, 'That username is taken');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return fail(res, 'That email is already registered');
  const r = db.prepare('INSERT INTO users (username, display_name, email, password_hash, hue) VALUES (?,?,?,?,?)')
    .run(username, display, email, bcrypt.hashSync(pw, 10), Math.floor(Math.random() * 360));
  req.session.userId = r.lastInsertRowid;
  res.json({ user: publicUser(getUser(r.lastInsertRowid)) });
});

app.post('/api/login', (req, res) => {
  const id = clean(req.body.identifier, 100).toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email=? OR username=?').get(id, id);
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) return fail(res, 'Wrong email/username or password', 401);
  req.session.userId = u.id;
  res.json({ user: publicUser(u) });
});

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get('/api/me', (req, res) => {
  const u = req.session.userId && getUser(req.session.userId);
  if (!u) return res.json({ user: null });
  res.json({ user: publicUser(u), unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0').get(u.id).c });
});

app.get('/api/users/search', auth, (req, res) => {
  const term = clean(req.query.q, 30).replace(/[\\%_]/g, '\\$&');
  const pid = parseInt(req.query.project) || 0;
  if (!term) return res.json([]);
  res.json(db.prepare(`SELECT id, username, display_name, avatar, hue FROM users
    WHERE (username LIKE @t ESCAPE '\\' OR display_name LIKE @t ESCAPE '\\')
    AND id NOT IN (SELECT user_id FROM project_members WHERE project_id = @pid) LIMIT 6`).all({ t: `%${term}%`, pid }));
});

// ---------- projects ----------
app.get('/api/projects', auth, (req, res) => {
  const rows = db.prepare(`SELECT p.*, pm.role,
    (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) AS member_count,
    (SELECT COUNT(*) FROM cards WHERE project_id = p.id) AS total,
    (SELECT COUNT(*) FROM cards c JOIN columns col ON col.id = c.column_id WHERE c.project_id = p.id
       AND col.position = (SELECT MAX(position) FROM columns WHERE project_id = p.id)) AS done
    FROM projects p JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ? ORDER BY p.id DESC`).all(uid(req));
  const mem = db.prepare(`SELECT u.id, u.username, u.display_name, u.avatar, u.hue FROM project_members pm
    JOIN users u ON u.id = pm.user_id WHERE pm.project_id = ? ORDER BY (pm.role = 'owner') DESC LIMIT 5`);
  res.json(rows.map(p => ({ ...p, members: mem.all(p.id) })));
});

app.post('/api/projects', auth, (req, res) => {
  const name = clean(req.body.name, 60);
  if (!name) return fail(res, 'Project name is required');
  const color = Math.min(7, Math.max(0, parseInt(req.body.color) || 0));
  const id = db.transaction(() => {
    const pid = db.prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?,?,?,?)').run(name, clean(req.body.description, 200), color, uid(req)).lastInsertRowid;
    db.prepare("INSERT INTO project_members VALUES (?,?, 'owner')").run(pid, uid(req));
    ['To Do', 'In Progress', 'In Review', 'Done'].forEach((c, i) => db.prepare('INSERT INTO columns (project_id, name, position) VALUES (?,?,?)').run(pid, c, i));
    logActivity(pid, null, uid(req), `created the project “${name}”`);
    return pid;
  })();
  res.json({ id });
});

app.get('/api/projects/:id/board', auth, (req, res) => {
  const pid = parseInt(req.params.id);
  const acc = projectAccess(req, res, pid); if (!acc) return;
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(pid);
  const members = db.prepare(`SELECT u.id, u.username, u.display_name, u.avatar, u.hue, pm.role FROM project_members pm
    JOIN users u ON u.id = pm.user_id WHERE pm.project_id=? ORDER BY (pm.role='owner') DESC, u.display_name`).all(pid);
  const cards = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM comments m WHERE m.card_id = c.id) AS comments
    FROM cards c WHERE c.project_id=? ORDER BY c.position, c.id`).all(pid);
  const asg = {};
  db.prepare('SELECT card_id, user_id FROM card_assignees WHERE card_id IN (SELECT id FROM cards WHERE project_id=?)').all(pid)
    .forEach(a => (asg[a.card_id] = asg[a.card_id] || []).push(a.user_id));
  cards.forEach(c => { c.assignees = asg[c.id] || []; });
  const columns = db.prepare('SELECT * FROM columns WHERE project_id=? ORDER BY position, id').all(pid)
    .map(col => ({ ...col, cards: cards.filter(c => c.column_id === col.id) }));
  const activity = db.prepare(`SELECT a.id, a.text, a.created_at, a.card_id, u.display_name FROM activity a
    JOIN users u ON u.id = a.user_id WHERE a.project_id=? ORDER BY a.id DESC LIMIT 30`).all(pid);
  res.json({ project, role: acc.role, members, columns, activity });
});

app.put('/api/projects/:id', auth, (req, res) => {
  const pid = parseInt(req.params.id), acc = projectAccess(req, res, pid); if (!acc) return;
  if (acc.role !== 'owner') return fail(res, 'Only the project owner can edit it', 403);
  const name = clean(req.body.name, 60);
  if (!name) return fail(res, 'Project name is required');
  db.prepare('UPDATE projects SET name=?, description=?, color=? WHERE id=?')
    .run(name, clean(req.body.description, 200), Math.min(7, Math.max(0, parseInt(req.body.color) || 0)), pid);
  emit(pid, 'project.updated', uid(req), null);
  res.json({ ok: true });
});

app.delete('/api/projects/:id', auth, (req, res) => {
  const pid = parseInt(req.params.id), acc = projectAccess(req, res, pid); if (!acc) return;
  if (acc.role !== 'owner') return fail(res, 'Only the project owner can delete it', 403);
  const name = db.prepare('SELECT name FROM projects WHERE id=?').get(pid).name;
  emit(pid, 'project.deleted', uid(req), `${getUser(uid(req)).display_name} deleted the project “${name}”`);
  db.prepare('DELETE FROM projects WHERE id=?').run(pid);
  res.json({ ok: true });
});

// ---------- members ----------
app.post('/api/projects/:id/members', auth, (req, res) => {
  const pid = parseInt(req.params.id), acc = projectAccess(req, res, pid); if (!acc) return;
  const ident = clean(req.body.identifier, 100).toLowerCase().replace(/^@/, '');
  const target = db.prepare('SELECT * FROM users WHERE username=? OR email=?').get(ident, ident);
  if (!target) return fail(res, 'No user found with that username or email');
  if (memberRole(pid, target.id)) return fail(res, `${target.display_name} is already in this project`);
  db.prepare("INSERT INTO project_members VALUES (?,?, 'member')").run(pid, target.id);
  const me = getUser(uid(req)), pname = db.prepare('SELECT name FROM projects WHERE id=?').get(pid).name;
  logActivity(pid, null, uid(req), `added ${target.display_name} to the project`);
  notify(target.id, uid(req), 'invite', `${me.display_name} added you to the project “${pname}”`, pid);
  emit(pid, 'member.added', uid(req), `${me.display_name} added ${target.display_name} to the team`);
  res.json({ ok: true });
});

app.delete('/api/projects/:id/members/:userId', auth, (req, res) => {
  const pid = parseInt(req.params.id), target = parseInt(req.params.userId);
  const acc = projectAccess(req, res, pid); if (!acc) return;
  const role = memberRole(pid, target);
  if (!role) return fail(res, 'User is not a member', 404);
  if (role === 'owner') return fail(res, "The owner can't leave. Delete the project instead.");
  if (target !== uid(req) && acc.role !== 'owner') return fail(res, 'Only the owner can remove members', 403);
  const t = getUser(target), me = getUser(uid(req));
  db.prepare('DELETE FROM project_members WHERE project_id=? AND user_id=?').run(pid, target);
  db.prepare(`DELETE FROM card_assignees WHERE user_id=? AND card_id IN (SELECT id FROM cards WHERE project_id=?)`).run(target, pid);
  logActivity(pid, null, uid(req), target === uid(req) ? 'left the project' : `removed ${t.display_name} from the project`);
  const msg = { type: 'project', projectId: pid, event: 'member.removed', actorId: uid(req), targetId: target,
    text: target === uid(req) ? `${me.display_name} left the project` : `${me.display_name} removed ${t.display_name}` };
  broadcast(pid, msg); sendTo(target, msg);
  res.json({ ok: true });
});

// ---------- columns ----------
app.post('/api/projects/:id/columns', auth, (req, res) => {
  const pid = parseInt(req.params.id), acc = projectAccess(req, res, pid); if (!acc) return;
  const name = clean(req.body.name, 40);
  if (!name) return fail(res, 'Column name is required');
  const pos = db.prepare('SELECT COUNT(*) c FROM columns WHERE project_id=?').get(pid).c;
  db.prepare('INSERT INTO columns (project_id, name, position) VALUES (?,?,?)').run(pid, name, pos);
  logActivity(pid, null, uid(req), `added the column “${name}”`);
  emit(pid, 'column.added', uid(req), null);
  res.json({ ok: true });
});

function colAccess(req, res) {
  const col = db.prepare('SELECT * FROM columns WHERE id=?').get(req.params.id);
  if (!col) return fail(res, 'Column not found', 404);
  return memberRole(col.project_id, uid(req)) ? col : fail(res, 'No access', 403);
}
app.put('/api/columns/:id', auth, (req, res) => {
  const col = colAccess(req, res); if (!col) return;
  const name = clean(req.body.name, 40);
  if (!name) return fail(res, 'Column name is required');
  db.prepare('UPDATE columns SET name=? WHERE id=?').run(name, col.id);
  emit(col.project_id, 'column.updated', uid(req), null);
  res.json({ ok: true });
});
app.delete('/api/columns/:id', auth, (req, res) => {
  const col = colAccess(req, res); if (!col) return;
  if (db.prepare('SELECT COUNT(*) c FROM columns WHERE project_id=?').get(col.project_id).c <= 1) return fail(res, 'A project needs at least one column');
  db.prepare('DELETE FROM columns WHERE id=?').run(col.id);
  db.prepare('SELECT id FROM columns WHERE project_id=? ORDER BY position, id').all(col.project_id)
    .forEach((c, i) => db.prepare('UPDATE columns SET position=? WHERE id=?').run(i, c.id));
  logActivity(col.project_id, null, uid(req), `deleted the column “${col.name}”`);
  emit(col.project_id, 'column.deleted', uid(req), `${getUser(uid(req)).display_name} deleted the column “${col.name}”`);
  res.json({ ok: true });
});

// ---------- cards (tasks) ----------
app.post('/api/columns/:id/cards', auth, (req, res) => {
  const col = colAccess(req, res); if (!col) return;
  const title = clean(req.body.title, 160);
  if (!title) return fail(res, 'Task title is required');
  const pos = db.prepare('SELECT COUNT(*) c FROM cards WHERE column_id=?').get(col.id).c;
  const r = db.prepare('INSERT INTO cards (project_id, column_id, title, position, created_by) VALUES (?,?,?,?,?)').run(col.project_id, col.id, title, pos, uid(req));
  logActivity(col.project_id, r.lastInsertRowid, uid(req), `created “${q(title)}” in ${col.name}`);
  emit(col.project_id, 'card.created', uid(req), `${getUser(uid(req)).display_name} created “${q(title)}”`, { cardId: r.lastInsertRowid });
  res.json(cardJSON(r.lastInsertRowid));
});

app.get('/api/cards/:id', auth, (req, res) => {
  const a = cardAccess(req, res); if (!a) return;
  const card = cardJSON(a.card.id);
  const comments = db.prepare(`SELECT m.id, m.content, m.created_at, m.user_id, u.username, u.display_name, u.avatar, u.hue
    FROM comments m JOIN users u ON u.id = m.user_id WHERE m.card_id=? ORDER BY m.id`).all(card.id)
    .map(m => ({ ...m, can_delete: m.user_id === uid(req) || a.role === 'owner' }));
  const activity = db.prepare(`SELECT a.text, a.created_at, u.display_name FROM activity a JOIN users u ON u.id = a.user_id
    WHERE a.card_id=? ORDER BY a.id DESC LIMIT 12`).all(card.id);
  res.json({ card, comments, activity });
});

app.put('/api/cards/:id', auth, (req, res) => {
  const a = cardAccess(req, res); if (!a) return;
  const { card } = a, b = req.body, me = getUser(uid(req));
  const next = { title: card.title, description: card.description, priority: card.priority, due_date: card.due_date };
  if ('title' in b) { next.title = clean(b.title, 160); if (!next.title) return fail(res, 'Title cannot be empty'); }
  if ('description' in b) next.description = clean(b.description, 4000);
  if ('priority' in b) next.priority = Math.min(3, Math.max(0, parseInt(b.priority) || 0));
  if ('due_date' in b) {
    if (b.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) return fail(res, 'Invalid date');
    next.due_date = b.due_date || null;
  }
  db.prepare('UPDATE cards SET title=?, description=?, priority=?, due_date=? WHERE id=?').run(next.title, next.description, next.priority, next.due_date, card.id);
  const P = ['Low', 'Medium', 'High', 'Urgent'];
  if (next.priority !== card.priority) logActivity(card.project_id, card.id, uid(req), `set priority of “${q(next.title)}” to ${P[next.priority]}`);
  if (next.due_date !== card.due_date) logActivity(card.project_id, card.id, uid(req), next.due_date ? `set the due date of “${q(next.title)}” to ${next.due_date}` : `cleared the due date of “${q(next.title)}”`);
  if (next.title !== card.title) logActivity(card.project_id, card.id, uid(req), `renamed “${q(card.title)}” to “${q(next.title)}”`);
  emit(card.project_id, 'card.updated', uid(req), null, { cardId: card.id });
  res.json(cardJSON(card.id));
});

app.delete('/api/cards/:id', auth, (req, res) => {
  const a = cardAccess(req, res); if (!a) return;
  const { card } = a;
  db.prepare('DELETE FROM cards WHERE id=?').run(card.id);
  logActivity(card.project_id, null, uid(req), `deleted “${q(card.title)}”`);
  emit(card.project_id, 'card.deleted', uid(req), `${getUser(uid(req)).display_name} deleted “${q(card.title)}”`, { cardId: card.id });
  res.json({ ok: true });
});

app.post('/api/cards/:id/move', auth, (req, res) => {
  const a = cardAccess(req, res); if (!a) return;
  const { card } = a;
  const target = db.prepare('SELECT * FROM columns WHERE id=? AND project_id=?').get(parseInt(req.body.column_id), card.project_id);
  if (!target) return fail(res, 'Column not found');
  const oldCol = db.prepare('SELECT name FROM columns WHERE id=?').get(card.column_id);
  db.transaction(() => {
    const others = db.prepare('SELECT id FROM cards WHERE column_id=? AND id!=? ORDER BY position, id').all(target.id, card.id).map(r => r.id);
    let idx = parseInt(req.body.index);
    idx = Math.min(Math.max(Number.isNaN(idx) ? others.length : idx, 0), others.length);
    others.splice(idx, 0, card.id);
    const upd = db.prepare('UPDATE cards SET column_id=?, position=? WHERE id=?');
    others.forEach((id, i) => upd.run(target.id, i, id));
    if (card.column_id !== target.id) {
      db.prepare('SELECT id FROM cards WHERE column_id=? ORDER BY position, id').all(card.column_id)
        .forEach((r, i) => db.prepare('UPDATE cards SET position=? WHERE id=?').run(i, r.id));
    }
  })();
  const me = getUser(uid(req));
  if (card.column_id !== target.id) {
    logActivity(card.project_id, card.id, uid(req), `moved “${q(card.title)}” from ${oldCol.name} to ${target.name}`);
    db.prepare('SELECT user_id FROM card_assignees WHERE card_id=?').all(card.id)
      .forEach(r => notify(r.user_id, uid(req), 'move', `${me.display_name} moved “${q(card.title)}” to ${target.name}`, card.project_id, card.id));
    emit(card.project_id, 'card.moved', uid(req), `${me.display_name} moved “${q(card.title)}” to ${target.name}`, { cardId: card.id });
  } else emit(card.project_id, 'card.reordered', uid(req), null, { cardId: card.id });
  res.json({ ok: true });
});

app.post('/api/cards/:id/assign', auth, (req, res) => {
  const a = cardAccess(req, res); if (!a) return;
  const { card } = a, target = parseInt(req.body.user_id);
  if (!memberRole(card.project_id, target)) return fail(res, 'That user is not a member of this project');
  const has = db.prepare('SELECT 1 FROM card_assignees WHERE card_id=? AND user_id=?').get(card.id, target);
  const me = getUser(uid(req)), t = getUser(target);
  if (has) {
    db.prepare('DELETE FROM card_assignees WHERE card_id=? AND user_id=?').run(card.id, target);
    logActivity(card.project_id, card.id, uid(req), `unassigned ${t.display_name} from “${q(card.title)}”`);
  } else {
    db.prepare('INSERT INTO card_assignees VALUES (?,?)').run(card.id, target);
    logActivity(card.project_id, card.id, uid(req), `assigned ${t.display_name} to “${q(card.title)}”`);
    notify(target, uid(req), 'assign', `${me.display_name} assigned you to “${q(card.title)}”`, card.project_id, card.id);
  }
  emit(card.project_id, 'card.assigned', uid(req), has ? null : `${me.display_name} assigned ${target === uid(req) ? 'themselves' : t.display_name} to “${q(card.title)}”`, { cardId: card.id });
  res.json(cardJSON(card.id));
});

// ---------- comments ----------
const commentRow = id => db.prepare(`SELECT m.id, m.content, m.created_at, m.user_id, u.username, u.display_name, u.avatar, u.hue
  FROM comments m JOIN users u ON u.id = m.user_id WHERE m.id=?`).get(id);

app.post('/api/cards/:id/comments', auth, (req, res) => {
  const a = cardAccess(req, res); if (!a) return;
  const { card } = a, content = clean(req.body.content, 1000);
  if (!content) return fail(res, 'Comment cannot be empty');
  const r = db.prepare('INSERT INTO comments (card_id, user_id, content) VALUES (?,?,?)').run(card.id, uid(req), content);
  const me = getUser(uid(req));
  const mentioned = new Set();
  (content.match(/@(\w{3,20})/g) || []).forEach(m => {
    const u = db.prepare('SELECT id FROM users WHERE username=?').get(m.slice(1).toLowerCase());
    if (u && memberRole(card.project_id, u.id)) mentioned.add(u.id);
  });
  mentioned.forEach(id => notify(id, uid(req), 'mention', `${me.display_name} mentioned you in “${q(card.title)}”`, card.project_id, card.id));
  const people = new Set(db.prepare('SELECT user_id FROM card_assignees WHERE card_id=?').all(card.id).map(x => x.user_id));
  if (card.created_by) people.add(card.created_by);
  people.forEach(id => { if (!mentioned.has(id)) notify(id, uid(req), 'comment', `${me.display_name} commented on “${q(card.title)}”`, card.project_id, card.id); });
  logActivity(card.project_id, card.id, uid(req), `commented on “${q(card.title)}”`);
  emit(card.project_id, 'comment.added', uid(req), `${me.display_name} commented on “${q(card.title)}”`, { cardId: card.id });
  res.json({ ...commentRow(r.lastInsertRowid), can_delete: true });
});

app.delete('/api/comments/:id', auth, (req, res) => {
  const c = db.prepare('SELECT m.*, c.project_id FROM comments m JOIN cards c ON c.id = m.card_id WHERE m.id=?').get(req.params.id);
  if (!c) return fail(res, 'Comment not found', 404);
  const role = memberRole(c.project_id, uid(req));
  if (!role || (c.user_id !== uid(req) && role !== 'owner')) return fail(res, 'Not allowed', 403);
  db.prepare('DELETE FROM comments WHERE id=?').run(c.id);
  emit(c.project_id, 'comment.deleted', uid(req), null, { cardId: c.card_id });
  res.json({ ok: true });
});

// ---------- my tasks & notifications ----------
app.get('/api/my-tasks', auth, (req, res) => {
  res.json(db.prepare(`SELECT c.id, c.title, c.priority, c.due_date, c.project_id, p.name AS project_name, p.color, col.name AS column_name,
    (col.position = (SELECT MAX(position) FROM columns WHERE project_id = c.project_id)) AS done
    FROM card_assignees ca JOIN cards c ON c.id = ca.card_id JOIN columns col ON col.id = c.column_id JOIN projects p ON p.id = c.project_id
    WHERE ca.user_id=? ORDER BY done, c.due_date IS NULL, c.due_date, c.id`).all(uid(req)));
});

app.get('/api/notifications', auth, (req, res) => {
  res.json(db.prepare(`SELECT n.id, n.type, n.text, n.read, n.created_at, n.project_id, n.card_id,
    u.display_name, u.username, u.avatar, u.hue FROM notifications n JOIN users u ON u.id = n.actor_id
    WHERE n.user_id=? ORDER BY n.id DESC LIMIT 50`).all(uid(req)));
});
app.post('/api/notifications/read', auth, (req, res) => {
  db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').run(uid(req));
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`\n  🪐 Orbit is live at http://localhost:${PORT}\n  Demo login: sara / demo1234\n`));
