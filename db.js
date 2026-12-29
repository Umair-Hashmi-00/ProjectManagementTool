const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new Database(path.join(__dirname, 'orbit.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  hue INTEGER NOT NULL DEFAULT 250,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color INTEGER NOT NULL DEFAULT 0,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  column_id INTEGER NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 1,
  due_date TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS card_assignees (
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  card_id INTEGER REFERENCES cards(id) ON DELETE SET NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cards_col ON cards(column_id);
CREATE INDEX IF NOT EXISTS idx_cards_proj ON cards(project_id);
CREATE INDEX IF NOT EXISTS idx_comments_card ON comments(card_id);
`);

// ---------- Seed demo workspace on first run ----------
if (db.prepare('SELECT COUNT(*) c FROM users').get().c === 0) {
  const hash = bcrypt.hashSync('demo1234', 10);
  const insU = db.prepare('INSERT INTO users (username, display_name, email, password_hash, avatar, hue) VALUES (?,?,?,?,?,?)');
  [['sara', 'Sara Khan', '🚀', 250], ['omar', 'Omar Farooq', '⚡', 190], ['zain', 'Zain Ali', '🎯', 150],
   ['hina', 'Hina Malik', '🌸', 330], ['bilal', 'Bilal Ahmed', '🛠️', 30]]
    .forEach(u => insU.run(u[0], u[1], u[0] + '@orbit.demo', hash, u[2], u[3]));
  const uid = n => db.prepare('SELECT id FROM users WHERE username=?').get(n).id;

  const addProject = (name, desc, color, owner, members, cols, cards) => {
    const pid = db.prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?,?,?,?)').run(name, desc, color, uid(owner)).lastInsertRowid;
    db.prepare("INSERT INTO project_members VALUES (?,?, 'owner')").run(pid, uid(owner));
    members.forEach(m => db.prepare("INSERT INTO project_members VALUES (?,?, 'member')").run(pid, uid(m)));
    const colIds = cols.map((c, i) => db.prepare('INSERT INTO columns (project_id, name, position) VALUES (?,?,?)').run(pid, c, i).lastInsertRowid);
    const pos = {};
    cards.forEach(([ci, title, desc, pr, due, who, by]) => {
      pos[ci] = pos[ci] || 0;
      const cid = db.prepare(`INSERT INTO cards (project_id, column_id, title, description, priority, due_date, position, created_by)
        VALUES (?,?,?,?,?,?,?,?)`).run(pid, colIds[ci], title, desc, pr, due === null ? null : db.prepare("SELECT date('now', ?) d").get(`${due} days`).d, pos[ci]++, uid(by || owner)).lastInsertRowid;
      who.forEach(w => db.prepare('INSERT INTO card_assignees VALUES (?,?)').run(cid, uid(w)));
    });
    return pid;
  };
  const cardId = t => db.prepare('SELECT id, project_id FROM cards WHERE title=?').get(t);
  const comment = (title, who, text, minsAgo) => {
    const c = cardId(title);
    db.prepare("INSERT INTO comments (card_id, user_id, content, created_at) VALUES (?,?,?,datetime('now', ?))").run(c.id, uid(who), text, `-${minsAgo} minutes`);
  };

  addProject('Website Redesign', 'Revamp the company website with a fresh, modern look and better conversion.', 4, 'sara', ['omar', 'zain', 'hina'],
    ['To Do', 'In Progress', 'In Review', 'Done'], [
      [0, 'Collect competitor references', 'Gather 10 competitor sites and note what works.', 1, 6, ['hina']],
      [0, 'Write homepage copy', 'Headline, subheading and three feature blurbs.', 2, 4, ['hina', 'sara']],
      [0, 'Set up analytics dashboard', 'Track visits, sign-ups and bounce rate.', 0, 10, ['zain']],
      [1, 'Design new landing page', 'Hero section, pricing, testimonials and footer in Figma.', 3, 2, ['sara', 'hina']],
      [1, 'Build responsive navbar', 'Sticky navbar with mobile hamburger menu.', 2, 3, ['omar']],
      [2, 'Logo animation prototype', 'Subtle intro animation for the logo.', 1, 1, ['zain']],
      [2, 'Accessibility audit', 'Check colour contrast and keyboard navigation.', 2, -1, ['omar']],
      [3, 'Define brand colors', 'Final palette and typography approved.', 1, -5, ['sara']],
      [3, 'Kickoff meeting notes', 'Goals, timeline and responsibilities.', 0, -7, ['sara']],
    ]);
  addProject('Mobile App Launch', 'Everything we need to ship v1.0 to the app stores.', 1, 'omar', ['sara', 'bilal'],
    ['Backlog', 'Doing', 'Testing', 'Launched'], [
      [0, 'Push notification service', 'Integrate FCM for Android and iOS.', 2, 14, ['bilal']],
      [0, 'Dark mode support', 'Follow the system theme.', 0, 20, ['sara']],
      [1, 'Onboarding screens', 'Three-step intro with illustrations.', 2, 3, ['sara', 'omar']],
      [1, 'Payment integration', 'Stripe checkout and receipts.', 3, 5, ['bilal', 'omar']],
      [2, 'Login & signup flow QA', 'Test on 5 devices.', 1, 2, ['bilal']],
      [3, 'App store listing', 'Screenshots, description and keywords.', 1, -3, ['sara']],
    ]);
  addProject('SDA Semester Project', 'Software Design & Architecture group project: library management system.', 6, 'sara', ['hina', 'bilal'],
    ['To Do', 'In Progress', 'Done'], [
      [0, 'Prepare presentation slides', 'Max 12 slides, include architecture diagram.', 1, 12, ['hina']],
      [0, 'Write test cases', 'Unit tests for the borrowing module.', 2, 9, ['bilal']],
      [1, 'Draw UML class diagram', 'Classes for Book, Member, Loan and Librarian.', 3, 2, ['sara', 'hina']],
      [1, 'Implement login module', 'Role-based login for members and librarians.', 2, 5, ['bilal']],
      [2, 'Write SRS document', 'Functional and non-functional requirements.', 1, -4, ['sara']],
    ]);

  comment('Design new landing page', 'hina', 'I added three hero options in Figma, please review 🎨', 95);
  comment('Design new landing page', 'sara', 'Option 2 looks great. Can we make the CTA button bigger?', 60);
  comment('Design new landing page', 'omar', 'Whichever you pick, I can start the HTML tomorrow.', 25);
  comment('Accessibility audit', 'zain', 'Contrast on the footer links is too low, I will fix it.', 140);
  comment('Payment integration', 'bilal', 'Sandbox keys are working. Webhooks next.', 80);
  comment('Draw UML class diagram', 'hina', 'Added the Loan class with due date and fine fields.', 45);

  const insN = db.prepare('INSERT INTO notifications (user_id, actor_id, type, text, project_id, card_id) VALUES (?,?,?,?,?,?)');
  const n = (t, who, type, text) => { const c = cardId(t); insN.run(uid('sara'), uid(who), type, text, c.project_id, c.id); };
  n('Design new landing page', 'hina', 'comment', 'Hina Malik commented on “Design new landing page”');
  n('Write homepage copy', 'omar', 'assign', 'Omar Farooq assigned you to “Write homepage copy”');
  n('Onboarding screens', 'omar', 'assign', 'Omar Farooq assigned you to “Onboarding screens”');
  n('Draw UML class diagram', 'hina', 'comment', 'Hina Malik commented on “Draw UML class diagram”');

  const log = db.prepare("INSERT INTO activity (project_id, card_id, user_id, text, created_at) VALUES (?,?,?,?,datetime('now', ?))");
  [['Design new landing page', 'hina', 'moved “Design new landing page” to In Progress', 200], ['Accessibility audit', 'omar', 'moved “Accessibility audit” to In Review', 150],
   ['Logo animation prototype', 'zain', 'moved “Logo animation prototype” to In Review', 120]]
    .forEach(([t, w, txt, m]) => log.run(cardId(t).project_id, cardId(t).id, uid(w), txt, `-${m} minutes`));
}

module.exports = db;
