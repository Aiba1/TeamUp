// 67
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.DB_FILE || 'teamup.db';
const SESSION_HOURS = 24;
const SPORTS = ['Basketball', 'Football', 'Volleyball', 'Tennis', 'Esports'];
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const TIMES = ['Mornings', 'Evenings', 'Weekends'];

const db = new DatabaseSync(DB_FILE);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    sport TEXT NOT NULL,
    date TEXT NOT NULL,
    location TEXT NOT NULL,
    max INTEGER NOT NULL,
    description TEXT DEFAULT '',
    owner_id INTEGER REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id),
    user_id INTEGER REFERENCES users(id),
    team TEXT NOT NULL,
    UNIQUE (event_id, team)
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    from_id INTEGER NOT NULL REFERENCES users(id),
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    read INTEGER DEFAULT 0
  );
`);

function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('sessions', 'created_at', 'INTEGER DEFAULT 0');
addColumn('events', 'bracket', 'TEXT');
addColumn('users', 'sport', "TEXT DEFAULT 'Basketball'");
addColumn('users', 'level', "TEXT DEFAULT 'Intermediate'");
addColumn('users', 'availability', "TEXT DEFAULT 'Weekends'");
addColumn('users', 'role', "TEXT DEFAULT ''");
addColumn('users', 'listed', 'INTEGER DEFAULT 0');
addColumn('notifications', 'event_id', 'INTEGER');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(password, salt, 64).toString('hex');
}
function checkPassword(password, stored) {
  const [salt] = stored.split(':');
  return hashPassword(password, salt) === stored;
}
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, Date.now());
  return token;
}
function currentUser(req) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const row = db.prepare(`SELECT s.created_at, u.id, u.name, u.email, u.sport, u.level, u.availability, u.role, u.listed
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
  if (!row) return null;
  if (Date.now() - row.created_at > SESSION_HOURS * 3600 * 1000) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  const { created_at, ...user } = row;
  return { ...user, listed: !!user.listed };
}

// если это читаешь, иди лучше в баскет поиграй
function makeBracket(teams) {
  let size = 2;
  while (size < teams.length) size *= 2;
  let order = [0];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap(s => [s, n - 1 - s]);
  }
  const rounds = [[]];
  for (let i = 0; i < size / 2; i++) {
    rounds[0].push({ a: teams[order[i * 2]] ?? null, b: teams[order[i * 2 + 1]] ?? null, sa: '', sb: '', w: null });
  }
  for (let n = size / 4; n >= 1; n /= 2) {
    rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, sa: '', sb: '', w: null })));
  }
  rounds[0].forEach((m, i) => {
    if (m.a && !m.b) setWinner(rounds, 0, i, m.a);
    if (!m.a && m.b) setWinner(rounds, 0, i, m.b);
  });
  return rounds;
}
function setWinner(rounds, r, i, w) {
  rounds[r][i].w = w;
  if (r + 1 < rounds.length) rounds[r + 1][Math.floor(i / 2)][i % 2 ? 'b' : 'a'] = w;
}

function eventWithTeams(e) {
  const regs = db.prepare('SELECT team, user_id FROM registrations WHERE event_id = ? ORDER BY id').all(e.id);
  return { ...e, bracket: e.bracket ? JSON.parse(e.bracket) : null, teams: regs.map(r => r.team), registrations: regs };
}
const getEvent = id => {
  const e = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  return e ? eventWithTeams(e) : null;
};
const saveBracket = (id, rounds) =>
  db.prepare('UPDATE events SET bracket = ? WHERE id = ?').run(rounds ? JSON.stringify(rounds) : null, id);

const today = () => new Date().toISOString().slice(0, 10);
function validateEvent({ name, sport, date, location, max }) {
  if (!name?.trim() || !sport || !date || !location?.trim() || !max) return 'Fill in all fields';
  if (name.trim().length > 50) return 'Name is too long (max 50 characters)';
  if (!SPORTS.includes(sport)) return 'Unknown sport';
  const n = Number(max);
  if (!Number.isInteger(n) || n < 2 || n > 64) return 'Max teams must be a whole number from 2 to 64';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date))) return 'Date is not valid';
  if (date < today()) return 'Date cannot be in the past';
  return '';
}

if (db.prepare('SELECT COUNT(*) AS n FROM events').get().n === 0) {
  const { lastInsertRowid: orgId } = db.prepare('INSERT INTO users (name, email, password) VALUES (?, ?, ?)')
    .run('Demo Organizer', 'organizer@teamup.sport', hashPassword('teamup123'));
  const seed = [
    ['Campus Basketball Cup', 'Basketball', '2026-12-18', 'Almaty Sports Arena', 8, 'Annual university basketball cup. 5v5, FIBA rules.',
      ['North Stars', 'Falcons', 'Wildcats', 'Titans', 'Raptors', 'Wolves', 'Eagles']],
    ['Almaty Amateur League', 'Football', '2026-12-12', 'Central Football Field', 8, 'Weekend 7-a-side league for amateur teams.',
      ['FC Steppe', 'Red Lions', 'Atlas', 'Dynamo', 'Kairat Fans', 'Blue Hawks', 'Sunrise', 'Old Boys']],
    ['Weekend Volleyball Open', 'Volleyball', '2026-12-20', 'University Sports Hall', 16, 'Mixed teams welcome. Best of 3 sets.',
      ['Spikers', 'Net Ninjas', 'Block Party', 'Aces', 'Sky High', 'Dig Deep']],
    ['Doubles Tennis Day', 'Tennis', '2027-01-10', 'City Tennis Club', 4, 'One-day doubles knockout.', ['Kim / Lee', 'Smith / Ono']],
  ];
  const addEvent = db.prepare('INSERT INTO events (name, sport, date, location, max, description, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const addTeam = db.prepare('INSERT INTO registrations (event_id, team) VALUES (?, ?)');
  for (const [name, sport, date, location, max, description, teams] of seed) {
    const { lastInsertRowid } = addEvent.run(name, sport, date, location, max, description, orgId);
    teams.forEach(t => addTeam.run(lastInsertRowid, t));
    if (name === 'Campus Basketball Cup') saveBracket(lastInsertRowid, makeBracket(teams));
  }
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 100_000) return {};
  }
  try { return JSON.parse(body || '{}'); } catch { return {}; }
}

// тут был express, но он ушёл за хлебом
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  const m = path.match(/^\/api\/events\/(\d+)(?:\/(join|bracket|result))?$/);

  try {
    if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync('teamup.html'));
    }
    if (req.method === 'GET' && path === '/teamup.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync('teamup.css'));
    }

    if (req.method === 'POST' && path === '/api/register') {
      const { name, email, password } = await readBody(req);
      if (!name?.trim() || !email?.trim() || !password) return send(res, 400, { error: 'Name, email and password are required' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return send(res, 400, { error: 'Email is not valid' });
      if (password.length < 8) return send(res, 400, { error: 'Password must be at least 8 characters' });
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim())) return send(res, 409, { error: 'Email already registered' });
      const { lastInsertRowid } = db.prepare('INSERT INTO users (name, email, password) VALUES (?, ?, ?)')
        .run(name.trim(), email.trim(), hashPassword(password));
      return send(res, 201, { token: createSession(lastInsertRowid), user: { id: Number(lastInsertRowid), name: name.trim(), email: email.trim() } });
    }

    if (req.method === 'POST' && path === '/api/login') {
      const { email, password } = await readBody(req);
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get((email || '').trim());
      if (!user || !checkPassword(password || '', user.password)) return send(res, 401, { error: 'Invalid email or password' });
      return send(res, 200, { token: createSession(user.id), user: { id: user.id, name: user.name, email: user.email } });
    }

    if (req.method === 'POST' && path === '/api/logout') {
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return send(res, 200, { ok: true });
    }

    if (req.method === 'GET' && path === '/api/me') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Not logged in' });
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0').get(user.id);
      return send(res, 200, { ...user, unread: n });
    }

    const um = path.match(/^\/api\/users\/(\d+)$/);
    if (req.method === 'GET' && um) {
      const u = db.prepare('SELECT id, name, sport FROM users WHERE id = ?').get(um[1]);
      return u ? send(res, 200, u) : send(res, 404, { error: 'User not found' });
    }

    if (req.method === 'POST' && path === '/api/invites') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const { to, from, event: eventId, link } = await readBody(req);
      const ev = getEvent(Number(eventId));
      if (!ev) return send(res, 404, { error: 'Tournament not found' });
      const inviterId = Number(link ? from : user.id);
      const target = Number(link ? from : to);
      if (target === user.id) return send(res, 400, { error: link ? 'This is your own invite link' : "You can't invite yourself" });
      if (!db.prepare('SELECT id FROM users WHERE id = ?').get(target)) return send(res, 404, { error: 'User not found' });
      if (ev.owner_id !== inviterId && !ev.registrations.some(r => r.user_id === inviterId))
        return send(res, 403, { error: 'You can only invite to a tournament you organize or play in' });
      const text = link ? `${user.name} accepted your invite to ${ev.name}` : `${user.name} invited you to ${ev.name}`;
      if (db.prepare('SELECT id FROM notifications WHERE user_id = ? AND from_id = ? AND text = ?').get(target, user.id, text))
        return send(res, 409, { error: link ? 'Already accepted' : 'Already invited to this tournament' });
      db.prepare('INSERT INTO notifications (user_id, from_id, text, created_at, event_id) VALUES (?, ?, ?, ?, ?)').run(target, user.id, text, Date.now(), ev.id);
      return send(res, 201, { ok: true });
    }

    if (req.method === 'GET' && path === '/api/notifications') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const rows = db.prepare('SELECT id, from_id, text, created_at, read, event_id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(user.id);
      db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(user.id);
      return send(res, 200, rows.map(r => ({ ...r, read: !!r.read })));
    }

    if (req.method === 'PUT' && path === '/api/profile') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const { sport, level, availability, role = '', listed } = await readBody(req);
      if (!SPORTS.includes(sport) || !LEVELS.includes(level) || !TIMES.includes(availability)) return send(res, 400, { error: 'Choose sport, level and availability' });
      db.prepare('UPDATE users SET sport = ?, level = ?, availability = ?, role = ?, listed = ? WHERE id = ?')
        .run(sport, level, availability, String(role).trim().slice(0, 40), listed ? 1 : 0, user.id);
      return send(res, 200, currentUser(req));
    }

    if (req.method === 'GET' && path === '/api/players') {
      const rows = db.prepare('SELECT id, name, sport, level, availability, role FROM users WHERE listed = 1 ORDER BY id DESC').all();
      return send(res, 200, rows.map(r => ({ ...r, type: 'Player' })));
    }

    if (req.method === 'GET' && path === '/api/events') {
      const events = db.prepare('SELECT * FROM events ORDER BY id DESC').all();
      return send(res, 200, events.map(eventWithTeams));
    }

    if (req.method === 'POST' && path === '/api/events') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const body = await readBody(req);
      const error = validateEvent(body);
      if (error) return send(res, 400, { error });
      const { name, sport, date, location, max, description = '' } = body;
      const { lastInsertRowid } = db.prepare('INSERT INTO events (name, sport, date, location, max, description, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(name.trim(), sport, date, location.trim(), Number(max), String(description).slice(0, 1000), user.id);
      return send(res, 201, getEvent(lastInsertRowid));
    }

    if (m) {
      const [, id, action] = m;
      const event = getEvent(id);
      if (!event) return send(res, 404, { error: 'Event not found' });

      if (req.method === 'GET' && !action) return send(res, 200, event);

      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const isOwner = event.owner_id === user.id;

      if (req.method === 'DELETE' && !action) {
        if (!isOwner) return send(res, 403, { error: 'Only the organizer can delete this tournament' });
        db.prepare('DELETE FROM registrations WHERE event_id = ?').run(id);
        db.prepare('DELETE FROM events WHERE id = ?').run(id);
        return send(res, 200, { ok: true });
      }

      if (req.method === 'POST' && action === 'join') {
        const { team } = await readBody(req);
        if (!team || !team.trim()) return send(res, 400, { error: 'Team name is required' });
        if (team.trim().length > 30) return send(res, 400, { error: 'Team name is too long (max 30 characters)' });
        if (event.bracket) return send(res, 400, { error: 'Registration is closed, the bracket is already generated' });
        if (event.teams.length >= event.max) return send(res, 400, { error: 'Event is full' });
        if (event.registrations.some(r => r.user_id === user.id)) return send(res, 409, { error: 'You are already registered' });
        if (event.teams.some(t => t.toLowerCase() === team.trim().toLowerCase())) return send(res, 409, { error: 'Team name already taken' });
        db.prepare('INSERT INTO registrations (event_id, user_id, team) VALUES (?, ?, ?)').run(event.id, user.id, team.trim());
        return send(res, 201, getEvent(id));
      }

      if (action === 'bracket' || action === 'result') {
        if (!isOwner) return send(res, 403, { error: 'Only the organizer can manage the bracket' });
      }

      if (req.method === 'POST' && action === 'bracket') {
        if (event.bracket) return send(res, 409, { error: 'Bracket already exists' });
        if (event.teams.length < 2) return send(res, 400, { error: 'Need at least 2 teams' });
        saveBracket(id, makeBracket(event.teams));
        return send(res, 201, getEvent(id));
      }

      if (req.method === 'DELETE' && action === 'bracket') {
        saveBracket(id, null);
        return send(res, 200, getEvent(id));
      }

      if (req.method === 'POST' && action === 'result') {
        const rounds = event.bracket;
        if (!rounds) return send(res, 400, { error: 'Generate the bracket first' });
        const { r, i, sa, sb } = await readBody(req);
        const match = rounds[r]?.[i];
        if (!match) return send(res, 400, { error: 'Match not found' });
        if (!match.a || !match.b || match.w) return send(res, 400, { error: 'This match cannot be played now' });
        if (!/^\d{1,3}$/.test(String(sa)) || !/^\d{1,3}$/.test(String(sb))) return send(res, 400, { error: 'Enter both scores' });
        if (Number(sa) === Number(sb)) return send(res, 400, { error: 'No draws in knockout' });
        match.sa = String(sa);
        match.sb = String(sb);
        setWinner(rounds, r, i, Number(sa) > Number(sb) ? match.a : match.b);
        saveBracket(id, rounds);
        return send(res, 200, getEvent(id));
      }
    }

    send(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => console.log(`TeamUp running on http://localhost:${PORT}`));
