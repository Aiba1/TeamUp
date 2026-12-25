// 67
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.DB_FILE || 'teamup.db';
const SESSION_HOURS = 24;
const LOCK_HOURS = 5;
const MAX_MEMBERS = 15;
const TEAM_LOGOS = 10;
const MAX_LOGIN_ATTEMPTS = 10;
const MVP_VOTE_DAYS = 3;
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
  CREATE TABLE IF NOT EXISTS members (
    registration_id INTEGER NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (registration_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS predictions (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    slot INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    side TEXT NOT NULL,
    PRIMARY KEY (event_id, round, slot, user_id)
  );
  CREATE TABLE IF NOT EXISTS mvp_votes (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    player_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (event_id, user_id)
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
addColumn('notifications', 'kind', "TEXT DEFAULT 'info'");
addColumn('events', 'time', "TEXT DEFAULT '10:00'");
addColumn('registrations', 'code', 'TEXT');
addColumn('users', 'avatar', 'TEXT');
addColumn('registrations', 'logo', 'INTEGER');

db.exec(`
  UPDATE OR IGNORE users SET email = lower(email);
  UPDATE registrations SET code = lower(hex(randomblob(6))) WHERE code IS NULL;
  UPDATE registrations SET logo = (id - 1) % 10 + 1 WHERE logo IS NULL;
  INSERT OR IGNORE INTO members SELECT id, user_id FROM registrations WHERE user_id IS NOT NULL;
`);

const str = value => typeof value === 'string' ? value.trim() : '';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AVATAR = /^(\/avatars\/([1-9]|1[0-2])\.svg|data:image\/jpeg;base64,[A-Za-z0-9+/]+=*)$/;
const AVATAR_SQL = "COALESCE(avatar, '/avatars/' || ((id - 1) % 12 + 1) || '.svg') AS avatar";
const newCode = () => crypto.randomBytes(6).toString('hex');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(password, salt, 64).toString('hex');
}
function checkPassword(password, stored) {
  const [salt] = stored.split(':');
  return hashPassword(password, salt) === stored;
}

const loginAttempts = new Map();
setInterval(() => loginAttempts.clear(), 60_000).unref();

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, Date.now());
  return token;
}
function currentUser(req) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const session = db.prepare('SELECT user_id, created_at FROM sessions WHERE token = ?').get(token);
  if (!session) return null;
  if (Date.now() - session.created_at > SESSION_HOURS * 3600 * 1000) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  const user = db.prepare(`SELECT id, name, email, sport, level, availability, role, listed, ${AVATAR_SQL} FROM users WHERE id = ?`).get(session.user_id);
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

const startsAt = e => Date.parse(`${e.date}T${e.time}:00+05:00`);
const champion = rounds => rounds?.at(-1)[0].w;

function getTeams(eventId, viewer) {
  const teams = db.prepare('SELECT id, team, user_id, code, logo FROM registrations WHERE event_id = ? ORDER BY id').all(eventId);
  const members = db.prepare('SELECT u.id, u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.registration_id = ? ORDER BY m.rowid');
  return teams.map(({ code, ...t }) => ({
    ...t,
    members: members.all(t.id),
    ...(viewer && viewer.id === t.user_id ? { code } : {}),
  }));
}
function getPredictions(eventId, rounds, viewer) {
  const rows = db.prepare('SELECT p.*, u.name FROM predictions p JOIN users u ON u.id = p.user_id WHERE p.event_id = ?').all(eventId);
  const votes = {}, mine = {}, leaders = {};
  for (const p of rows) {
    const match = rounds[p.round][p.slot];
    const key = `${p.round}-${p.slot}`;
    votes[key] ??= { a: 0, b: 0 };
    votes[key][p.side]++;
    if (p.user_id === viewer?.id) mine[key] = p.side;
    if (!match.w) continue;
    const leader = leaders[p.user_id] ??= { id: p.user_id, name: p.name, correct: 0, total: 0 };
    leader.total++;
    if (match[p.side] === match.w) leader.correct++;
  }
  return { votes, mine, leaders: Object.values(leaders).sort((x, y) => y.correct - x.correct || x.total - y.total).slice(0, 5) };
}
function getMvp(event, viewer) {
  const votes = db.prepare(`SELECT u.id, u.name, COUNT(*) AS votes FROM mvp_votes v JOIN users u ON u.id = v.player_id
    WHERE v.event_id = ? GROUP BY u.id ORDER BY votes DESC, MIN(v.rowid)`).all(event.id);
  const mine = viewer && db.prepare('SELECT player_id FROM mvp_votes WHERE event_id = ? AND user_id = ?').get(event.id, viewer.id);
  return { votes, mine: mine?.player_id ?? null, open: Date.now() < startsAt(event) + MVP_VOTE_DAYS * 24 * 3600 * 1000 };
}
function playerStats(userId) {
  const games = db.prepare(`SELECT e.id, e.date, e.time, e.bracket, r.team FROM members m
    JOIN registrations r ON r.id = m.registration_id JOIN events e ON e.id = r.event_id WHERE m.user_id = ? AND e.bracket IS NOT NULL`).all(userId)
    .map(g => ({ ...g, winner: champion(JSON.parse(g.bracket)) }))
    .filter(g => g.winner);
  const guesses = db.prepare('SELECT p.round, p.slot, p.side, e.bracket FROM predictions p JOIN events e ON e.id = p.event_id WHERE p.user_id = ?').all(userId);
  return {
    played: games.length,
    won: games.filter(g => g.winner === g.team).length,
    mvp: games.filter(g => getMvp(g).votes[0]?.id === userId).length,
    predicted: guesses.filter(p => {
      const match = JSON.parse(p.bracket)[p.round][p.slot];
      return match.w && match.w === match[p.side];
    }).length,
  };
}
function clearVotes(eventId) {
  db.prepare('DELETE FROM predictions WHERE event_id = ?').run(eventId);
  db.prepare('DELETE FROM mvp_votes WHERE event_id = ?').run(eventId);
}
function eventWithTeams(e, viewer) {
  const bracket = e.bracket ? JSON.parse(e.bracket) : null;
  const registrations = getTeams(e.id, viewer);
  const start = startsAt(e);
  return {
    ...e,
    bracket,
    predictions: bracket ? getPredictions(e.id, bracket, viewer) : null,
    mvp: champion(bracket) ? getMvp(e, viewer) : null,
    teams: registrations.map(r => r.team),
    registrations,
    started: Date.now() >= start,
    locked: Date.now() >= start - LOCK_HOURS * 3600 * 1000,
  };
}
const getEvent = (id, viewer) => {
  const e = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  return e ? eventWithTeams(e, viewer) : null;
};
const teamOf = (event, userId) => event.registrations.find(r => r.members.some(p => p.id === userId));

function addTeam(eventId, team, captainId = null) {
  const { lastInsertRowid } = db.prepare('INSERT INTO registrations (event_id, user_id, team, code) VALUES (?, ?, ?, ?)')
    .run(eventId, captainId, team, newCode());
  const known = db.prepare('SELECT logo FROM registrations WHERE team = ? AND logo IS NOT NULL ORDER BY id DESC').get(team);
  db.prepare('UPDATE registrations SET logo = ? WHERE id = ?').run(known?.logo ?? (Number(lastInsertRowid) - 1) % TEAM_LOGOS + 1, lastInsertRowid);
  if (captainId) addMember(lastInsertRowid, captainId);
  return lastInsertRowid;
}
const addMember = (teamId, userId) =>
  db.prepare('INSERT INTO members (registration_id, user_id) VALUES (?, ?)').run(teamId, userId);

function notify(userId, fromId, eventId, text, kind = 'info') {
  db.prepare('INSERT INTO notifications (user_id, from_id, event_id, text, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, fromId, eventId, text, kind, Date.now());
}
function notifyPlayers(event, fromId, text, kind) {
  event.registrations.flatMap(r => r.members).filter(p => p.id !== fromId || kind === 'award')
    .forEach(p => notify(p.id, fromId, event.id, text, kind));
}
const saveBracket = (id, rounds) =>
  db.prepare('UPDATE events SET bracket = ? WHERE id = ?').run(rounds ? JSON.stringify(rounds) : null, id);

function validateEvent(body) {
  const event = {
    name: str(body.name),
    sport: body.sport,
    date: str(body.date),
    time: str(body.time) || '10:00',
    location: str(body.location),
    max: Number(body.max),
    description: str(body.description).slice(0, 1000),
  };
  const { name, sport, date, time, location, max } = event;
  const day = new Date(date);
  let error = '';
  if (!name || !sport || !date || !location || !body.max) error = 'Fill in all fields';
  else if (name.length > 50) error = 'Name is too long (max 50 characters)';
  else if (location.length > 80) error = 'Venue is too long (max 80 characters)';
  else if (!SPORTS.includes(sport)) error = 'Unknown sport';
  else if (!Number.isInteger(max) || max < 2 || max > 64) error = 'Max teams must be a whole number from 2 to 64';
  else if (isNaN(day) || day.toISOString().slice(0, 10) !== date) error = 'Date is not valid';
  else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) error = 'Time is not valid';
  else if (startsAt(event) <= Date.now()) error = 'The start cannot be in the past';
  return { event, error };
}
function insertEvent(e, ownerId) {
  return db.prepare('INSERT INTO events (name, sport, date, time, location, max, description, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(e.name, e.sport, e.date, e.time, e.location, e.max, e.description, ownerId).lastInsertRowid;
}

function seedDemo() {
  const password = hashPassword('teamup123');
  const addUser = (name, login, sport, level, availability, role) =>
    db.prepare('INSERT INTO users (name, email, password, sport, level, availability, role, listed) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
      .run(name, `${login}@teamup.sport`, password, sport, level, availability, role).lastInsertRowid;

  const organizer = addUser('Demo Organizer', 'organizer', 'Basketball', 'Intermediate', 'Weekends', '');
  const player = addUser('Abzal M.', 'player', 'Basketball', 'Intermediate', 'Weekends', 'Shooting guard');
  db.prepare("UPDATE users SET avatar = '/avatars/abzal.jpg' WHERE id = ?").run(player);
  const aruzhan = addUser('Aruzhan K.', 'aruzhan', 'Basketball', 'Intermediate', 'Weekends', 'Point guard');
  const daniyar = addUser('Daniyar S.', 'daniyar', 'Football', 'Advanced', 'Evenings', 'Striker');
  const madina = addUser('Madina T.', 'madina', 'Volleyball', 'Beginner', 'Weekends', 'Libero');
  const timur = addUser('Timur A.', 'timur', 'Basketball', 'Advanced', 'Evenings', 'Center');
  addUser('Alina R.', 'alina', 'Tennis', 'Intermediate', 'Mornings', 'Doubles');

  const dateIn = days => new Date(Date.now() + (days * 24 + 5) * 3600 * 1000).toISOString().slice(0, 10);
  const scores = { Basketball: [64, 58], Football: [3, 1], Volleyball: [3, 2], Tennis: [2, 0], Esports: [2, 1] };

  function addTournament({ name, sport, days, time = '10:00', location, max = 8, description, teams, rosters = {}, played = 0 }) {
    const id = insertEvent({ name, sport, date: dateIn(days), time, location, max, description }, organizer);
    for (const team of teams) {
      const [captain, ...others] = rosters[team] || [];
      const teamId = addTeam(id, team, captain);
      others.forEach(p => addMember(teamId, p));
    }
    if (!played) return id;
    const rounds = makeBracket(teams);
    rounds.slice(0, played).forEach((round, r) => round.forEach((match, i) => {
      if (match.w) return;
      [match.sa, match.sb] = scores[sport].map(String);
      setWinner(rounds, r, i, match.a);
    }));
    saveBracket(id, rounds);
    return id;
  }
  function addPredictions(eventId, userId, picks) {
    for (const [key, side] of Object.entries(picks))
      db.prepare('INSERT INTO predictions (event_id, round, slot, user_id, side) VALUES (?, ?, ?, ?, ?)').run(eventId, ...key.split('-').map(Number), userId, side);
  }
  const addMvpVote = (eventId, userId, playerId) =>
    db.prepare('INSERT INTO mvp_votes (event_id, user_id, player_id) VALUES (?, ?, ?)').run(eventId, userId, playerId);

  const cup = addTournament({ name: 'Campus Basketball Cup', sport: 'Basketball', days: 0, location: 'Almaty Sports Arena', description: 'Annual university basketball cup. 5v5, FIBA rules.',
    teams: ['North Stars', 'Falcons', 'Wildcats', 'Titans', 'Raptors', 'Wolves', 'Eagles'],
    rosters: { 'North Stars': [player, aruzhan, timur], Falcons: [daniyar] }, played: 2 });
  addTournament({ name: 'Almaty Amateur League', sport: 'Football', days: 5, time: '12:00', location: 'Central Football Field', description: 'Weekend 7-a-side league for amateur teams.',
    teams: ['FC Steppe', 'Red Lions', 'Atlas', 'Dynamo', 'Kairat Fans', 'Blue Hawks', 'Sunrise', 'Old Boys'],
    rosters: { 'FC Steppe': [daniyar, timur] } });
  addTournament({ name: 'Weekend Volleyball Open', sport: 'Volleyball', days: 9, location: 'University Sports Hall', max: 16, description: 'Mixed teams welcome. Best of 3 sets.',
    teams: ['Spikers', 'Net Ninjas', 'Block Party', 'Aces', 'Sky High', 'Dig Deep'],
    rosters: { Spikers: [player, madina], 'Net Ninjas': [aruzhan] } });
  addTournament({ name: 'Doubles Tennis Day', sport: 'Tennis', days: 16, time: '09:00', location: 'City Tennis Club', max: 4, description: 'One-day doubles knockout.',
    teams: ['Kim / Lee', 'Smith / Ono'] });

  const streetball = addTournament({ name: 'Streetball Night', sport: 'Basketball', days: -14, time: '18:00', location: 'Dostyk Court', max: 4, description: 'Open air 3v3 under the lights.',
    teams: ['North Stars', 'Wolves', 'Eagles', 'Titans'], rosters: { 'North Stars': [player, aruzhan, timur] }, played: 2 });
  const volleyball = addTournament({ name: 'Autumn Volleyball Cup', sport: 'Volleyball', days: -30, location: 'University Sports Hall', max: 4, description: 'Mixed teams, one day.',
    teams: ['Net Ninjas', 'Spikers', 'Aces', 'Sky High'], rosters: { Spikers: [player, madina], 'Net Ninjas': [aruzhan] }, played: 2 });
  addTournament({ name: 'City Futsal Cup', sport: 'Football', days: -45, location: 'Central Football Field', max: 4, description: 'Indoor 5-a-side.',
    teams: ['FC Steppe', 'Red Lions', 'Atlas', 'Dynamo'], rosters: { 'FC Steppe': [daniyar], 'Red Lions': [player, timur] }, played: 2 });
  addTournament({ name: 'Campus Esports Night', sport: 'Esports', days: -60, time: '19:00', location: 'Student Center', max: 4, description: 'Best of 3, team of five.',
    teams: ['Pixel Squad', 'Lag Legends', 'Respawn', 'Night Owls'], rosters: { 'Lag Legends': [player, daniyar] }, played: 2 });

  addPredictions(cup, aruzhan, { '0-1': 'a', '0-2': 'a', '0-3': 'a', '1-0': 'a', '1-1': 'b', '2-0': 'a' });
  addPredictions(cup, madina, { '0-1': 'a', '0-2': 'b', '0-3': 'a', '1-0': 'a', '2-0': 'a' });
  addPredictions(cup, daniyar, { '0-1': 'b', '0-2': 'a', '1-1': 'a', '2-0': 'b' });
  addMvpVote(streetball, aruzhan, player);
  addMvpVote(streetball, timur, player);
  addMvpVote(streetball, player, aruzhan);
  addMvpVote(volleyball, madina, aruzhan);
  addMvpVote(volleyball, player, aruzhan);
}

if (db.prepare('SELECT COUNT(*) AS n FROM events').get().n === 0) seedDemo();

const LOCKED = `Teams can only be changed until ${LOCK_HOURS} hours before the start`;
const findInvite = (userId, fromId, eventId) =>
  db.prepare("SELECT id FROM notifications WHERE user_id = ? AND from_id = ? AND event_id = ? AND kind = 'invite'").get(userId, fromId, eventId);

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
const viewers = new Set();
const tellViewers = text => viewers.forEach(res => res.write(text));
setInterval(() => tellViewers(': still here\n\n'), 25_000).unref();

async function readBody(req) {
  req.setEncoding('utf8');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 100_000) return {};
  }
  try { return Object(JSON.parse(body || '{}')); } catch { return {}; }
}

// тут был express, но он ушёл за хлебом
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const m = path.match(/^\/api\/events\/(\d+)(?:\/(join|bracket|result|predict|mvp))?$/);

  try {
    const body = await readBody(req);

    if (req.method === 'GET' && path === '/api/live') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      res.write(': hello\n\n');
      viewers.add(res);
      return res.on('close', () => viewers.delete(res));
    }
    if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 300) tellViewers('data: changed\n\n'); });

    if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync('teamup.html'));
    }
    if (req.method === 'GET' && path === '/teamup.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync('teamup.css'));
    }
    const image = path.match(/^\/((?:badges|avatars|logos)\/[a-z0-9-]+\.(svg|jpg))$/);
    if (req.method === 'GET' && image && fs.existsSync(image[1])) {
      res.writeHead(200, { 'Content-Type': image[2] === 'jpg' ? 'image/jpeg' : 'image/svg+xml' });
      return res.end(fs.readFileSync(image[1]));
    }

    if (req.method === 'POST' && path === '/api/register') {
      const name = str(body.name), email = str(body.email).toLowerCase(), { password } = body;
      if (!name || !email || !password) return send(res, 400, { error: 'Name, email and password are required' });
      if (!EMAIL.test(email)) return send(res, 400, { error: 'Email is not valid' });
      if (typeof password !== 'string' || password.length < 8) return send(res, 400, { error: 'Password must be at least 8 characters' });
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return send(res, 409, { error: 'Email already registered' });
      const { lastInsertRowid } = db.prepare('INSERT INTO users (name, email, password, listed) VALUES (?, ?, ?, 1)')
        .run(name, email, hashPassword(password));
      return send(res, 201, { token: createSession(lastInsertRowid), user: { id: Number(lastInsertRowid), name, email } });
    }

    if (req.method === 'POST' && path === '/api/login') {
      const email = str(body.email).toLowerCase();
      const attempts = loginAttempts.get(email) || 0;
      if (attempts >= MAX_LOGIN_ATTEMPTS) return send(res, 429, { error: 'Too many attempts, try again in a minute' });
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!user || !checkPassword(String(body.password ?? ''), user.password)) {
        loginAttempts.set(email, attempts + 1);
        return send(res, 401, { error: 'Invalid email or password' });
      }
      loginAttempts.delete(email);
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

    const cm = path.match(/^\/api\/users\/(\d+)\/card$/);
    if (req.method === 'GET' && cm) {
      const player = db.prepare(`SELECT id, name, sport, level, role, listed, ${AVATAR_SQL} FROM users WHERE id = ?`).get(cm[1]);
      if (!player || (!player.listed && currentUser(req)?.id !== player.id)) return send(res, 404, { error: 'Player not found' });
      return send(res, 200, { ...player, ...playerStats(player.id) });
    }

    if (req.method === 'POST' && path === '/api/invites') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const event = getEvent(Number(body.event));
      const to = Number(body.to);
      if (!event) return send(res, 404, { error: 'Tournament not found' });
      if (to === user.id) return send(res, 400, { error: "You can't invite yourself" });
      if (!db.prepare('SELECT id FROM users WHERE id = ?').get(to)) return send(res, 404, { error: 'User not found' });
      const team = event.registrations.find(r => r.user_id === user.id);
      if (!team && event.owner_id !== user.id) return send(res, 403, { error: 'You can only invite to a tournament you organize or captain a team in' });
      if (event.started) return send(res, 400, { error: 'This tournament has already started' });
      if (findInvite(to, user.id, event.id)) return send(res, 409, { error: 'Already invited to this tournament' });
      notify(to, user.id, event.id, `${user.name} invited you to ${team ? `join ${team.team} at ` : ''}${event.name}`, 'invite');
      return send(res, 201, { ok: true });
    }

    if (req.method === 'POST' && path === '/api/invites/accept') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const event = getEvent(Number(body.event));
      const from = Number(body.from);
      if (!event) return send(res, 404, { error: 'Tournament not found' });
      if (from === user.id) return send(res, 400, { error: 'This is your own invite link' });
      const team = event.registrations.find(r => r.user_id === from);
      if (!team && event.owner_id !== from) return send(res, 403, { error: 'This invite is no longer valid' });

      if (team) {
        const { code } = db.prepare('SELECT code FROM registrations WHERE id = ?').get(team.id);
        if (body.code !== code && !findInvite(user.id, from, event.id)) return send(res, 403, { error: 'This invite is no longer valid' });
        if (teamOf(event, user.id)) return send(res, 409, { error: 'You are already in a team in this tournament' });
        if (event.locked) return send(res, 400, { error: LOCKED });
        if (team.members.length >= MAX_MEMBERS) return send(res, 400, { error: `The team is full (max ${MAX_MEMBERS} players)` });
        addMember(team.id, user.id);
        notify(from, user.id, event.id, `${user.name} joined ${team.team} at ${event.name}`);
        return send(res, 201, { team: team.team });
      }

      const text = `${user.name} accepted your invite to ${event.name}`;
      if (!db.prepare('SELECT id FROM notifications WHERE user_id = ? AND from_id = ? AND event_id = ? AND text = ?').get(from, user.id, event.id, text))
        notify(from, user.id, event.id, text);
      return send(res, 201, { team: null });
    }

    if (req.method === 'GET' && path === '/api/notifications') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const rows = db.prepare('SELECT id, from_id, text, created_at, read, event_id, kind FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(user.id);
      db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(user.id);
      return send(res, 200, rows.map(r => ({ ...r, read: !!r.read })));
    }

    if (req.method === 'PUT' && path === '/api/profile') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const { sport, level, availability, role = '', listed } = body;
      if (!SPORTS.includes(sport) || !LEVELS.includes(level) || !TIMES.includes(availability)) return send(res, 400, { error: 'Choose sport, level and availability' });
      db.prepare('UPDATE users SET sport = ?, level = ?, availability = ?, role = ?, listed = ? WHERE id = ?')
        .run(sport, level, availability, String(role).trim().slice(0, 40), listed ? 1 : 0, user.id);
      return send(res, 200, currentUser(req));
    }

    if (req.method === 'PUT' && path === '/api/avatar') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const avatar = str(body.avatar);
      if (!AVATAR.test(avatar)) return send(res, 400, { error: 'Choose a picture from the list or upload a smaller photo' });
      db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, user.id);
      return send(res, 200, currentUser(req));
    }

    if (req.method === 'PUT' && path === '/api/account') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const name = str(body.name), email = str(body.email).toLowerCase(), password = body.new_password || '';
      if (!name || name.length > 60) return send(res, 400, { error: 'Name must be 1 to 60 characters' });
      if (!EMAIL.test(email)) return send(res, 400, { error: 'Email is not valid' });
      if (password && (typeof password !== 'string' || password.length < 8)) return send(res, 400, { error: 'Password must be at least 8 characters' });

      if (email !== user.email || password) {
        const attempts = loginAttempts.get(user.email) || 0;
        if (attempts >= MAX_LOGIN_ATTEMPTS) return send(res, 429, { error: 'Too many attempts, try again in a minute' });
        const saved = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id).password;
        if (!checkPassword(String(body.password ?? ''), saved)) {
          loginAttempts.set(user.email, attempts + 1);
          return send(res, 403, { error: 'Current password is wrong' });
        }
      }
      if (db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, user.id)) return send(res, 409, { error: 'Email already registered' });

      db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(name, email, user.id);
      if (password) {
        const token = (req.headers.authorization || '').replace('Bearer ', '');
        db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(password), user.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(user.id, token);
      }
      return send(res, 200, currentUser(req));
    }

    if (req.method === 'GET' && path === '/api/players') {
      const rows = db.prepare(`SELECT id, name, sport, level, availability, role, ${AVATAR_SQL} FROM users WHERE listed = 1 ORDER BY id DESC`).all();
      return send(res, 200, rows.map(r => ({ ...r, type: 'Player' })));
    }

    if (req.method === 'GET' && path === '/api/events') {
      const viewer = currentUser(req);
      const events = db.prepare('SELECT * FROM events ORDER BY id DESC').all();
      return send(res, 200, events.map(e => eventWithTeams(e, viewer)));
    }

    if (req.method === 'POST' && path === '/api/events') {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const { event, error } = validateEvent(body);
      if (error) return send(res, 400, { error });
      return send(res, 201, getEvent(insertEvent(event, user.id), user));
    }

    const tm = path.match(/^\/api\/events\/(\d+)\/teams\/(\d+)(?:\/members\/(\d+))?$/);
    if (req.method === 'PUT' && tm && !tm[3]) {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const team = getEvent(tm[1])?.registrations.find(r => r.id === Number(tm[2]));
      if (!team) return send(res, 404, { error: 'Team not found' });
      if (team.user_id !== user.id) return send(res, 403, { error: 'Only the captain can change the logo' });
      if (!Number.isInteger(body.logo) || body.logo < 1 || body.logo > TEAM_LOGOS) return send(res, 400, { error: `Choose a logo from 1 to ${TEAM_LOGOS}` });
      db.prepare('UPDATE registrations SET logo = ? WHERE user_id = ? AND team = ?').run(body.logo, user.id, team.team);
      return send(res, 200, getEvent(tm[1], user));
    }

    if (req.method === 'DELETE' && tm) {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: 'Log in first' });
      const event = getEvent(tm[1]);
      const team = event?.registrations.find(r => r.id === Number(tm[2]));
      if (!team) return send(res, 404, { error: 'Team not found' });
      const isCaptain = team.user_id === user.id;

      if (tm[3]) {
        const playerId = Number(tm[3]);
        if (!isCaptain && playerId !== user.id) return send(res, 403, { error: 'Only the captain can remove players' });
        if (playerId === team.user_id) return send(res, 400, { error: 'The captain cannot leave, withdraw the team instead' });
        if (!team.members.some(p => p.id === playerId)) return send(res, 404, { error: 'Player not found' });
        if (event.locked) return send(res, 400, { error: LOCKED });
        db.prepare('DELETE FROM members WHERE registration_id = ? AND user_id = ?').run(team.id, playerId);
        db.prepare("DELETE FROM notifications WHERE user_id = ? AND from_id = ? AND event_id = ? AND kind = 'invite'").run(playerId, team.user_id, event.id);
        if (isCaptain) {
          db.prepare('UPDATE registrations SET code = ? WHERE id = ?').run(newCode(), team.id);
          notify(playerId, user.id, event.id, `You were removed from ${team.team} at ${event.name}`);
        } else {
          notify(team.user_id, user.id, event.id, `${user.name} left ${team.team} at ${event.name}`);
        }
        return send(res, 200, getEvent(event.id, user));
      }

      if (!isCaptain && event.owner_id !== user.id) return send(res, 403, { error: 'Only the captain or the organizer can remove a team' });
      if (event.bracket) return send(res, 400, { error: 'The bracket is already generated' });
      if (event.locked) return send(res, 400, { error: LOCKED });
      db.prepare('DELETE FROM registrations WHERE id = ?').run(team.id);
      team.members.filter(p => p.id !== user.id)
        .forEach(p => notify(p.id, user.id, event.id, `${team.team} was removed from ${event.name}`));
      return send(res, 200, getEvent(event.id, user));
    }

    if (m) {
      const [, id, action] = m;
      const user = currentUser(req);
      const event = getEvent(id, user);
      if (!event) return send(res, 404, { error: 'Event not found' });

      if (req.method === 'GET' && !action) return send(res, 200, event);

      if (!user) return send(res, 401, { error: 'Log in first' });
      const isOwner = event.owner_id === user.id;

      if (req.method === 'PUT' && !action) {
        if (!isOwner) return send(res, 403, { error: 'Only the organizer can edit this tournament' });
        if (event.started || champion(event.bracket)) return send(res, 400, { error: 'This tournament has already started' });
        const { event: e, error } = validateEvent(body);
        if (error) return send(res, 400, { error });
        if (e.max < event.teams.length) return send(res, 400, { error: `${event.teams.length} teams are already registered` });
        db.prepare('UPDATE events SET name = ?, sport = ?, date = ?, time = ?, location = ?, max = ?, description = ? WHERE id = ?')
          .run(e.name, e.sport, e.date, e.time, e.location, e.max, e.description, id);
        if (e.date !== event.date || e.time !== event.time || e.location !== event.location)
          notifyPlayers(event, user.id, `${e.name} changed: ${e.date} ${e.time}, ${e.location}`);
        return send(res, 200, getEvent(id, user));
      }

      if (req.method === 'DELETE' && !action) {
        if (!isOwner) return send(res, 403, { error: 'Only the organizer can delete this tournament' });
        if (champion(event.bracket)) return send(res, 400, { error: 'A finished tournament cannot be deleted, players have certificates for it' });
        db.prepare("DELETE FROM notifications WHERE event_id = ? AND kind = 'invite'").run(id);
        db.prepare('UPDATE notifications SET event_id = NULL WHERE event_id = ?').run(id);
        notifyPlayers({ ...event, id: null }, user.id, `${event.name} was cancelled`);
        db.prepare('DELETE FROM registrations WHERE event_id = ?').run(id);
        db.prepare('DELETE FROM events WHERE id = ?').run(id);
        return send(res, 200, { ok: true });
      }

      if (req.method === 'POST' && action === 'join') {
        const team = str(body.team);
        if (!team) return send(res, 400, { error: 'Team name is required' });
        if (team.length > 30) return send(res, 400, { error: 'Team name is too long (max 30 characters)' });
        if (event.bracket) return send(res, 400, { error: 'Registration is closed, the bracket is already generated' });
        if (event.started) return send(res, 400, { error: 'Registration is closed, the tournament has already started' });
        if (event.teams.length >= event.max) return send(res, 400, { error: 'Event is full' });
        if (teamOf(event, user.id)) return send(res, 409, { error: 'You are already registered' });
        if (event.teams.some(t => t.toLowerCase() === team.toLowerCase())) return send(res, 409, { error: 'Team name already taken' });
        addTeam(event.id, team, user.id);
        return send(res, 201, getEvent(id, user));
      }

      if (req.method === 'POST' && action === 'predict') {
        const { r, i, side } = body;
        const match = Number.isInteger(r) && Number.isInteger(i) && event.bracket?.[r]?.[i];
        if (!match) return send(res, 400, { error: 'Match not found' });
        if (isOwner) return send(res, 403, { error: 'Organizers enter the scores, so they cannot predict' });
        if (side !== 'a' && side !== 'b') return send(res, 400, { error: 'Pick one of the two teams' });
        if (!match.a || !match.b || match.w) return send(res, 400, { error: 'Predictions for this match are closed' });
        db.prepare('INSERT OR REPLACE INTO predictions (event_id, round, slot, user_id, side) VALUES (?, ?, ?, ?, ?)').run(id, r, i, user.id, side);
        return send(res, 200, getEvent(id, user));
      }

      if (req.method === 'POST' && action === 'mvp') {
        if (!event.mvp) return send(res, 400, { error: 'The tournament is not finished yet' });
        if (!event.mvp.open) return send(res, 400, { error: 'MVP voting is closed' });
        if (!teamOf(event, user.id)) return send(res, 403, { error: 'Only players of this tournament can vote' });
        if (body.player === user.id) return send(res, 400, { error: "You can't vote for yourself" });
        if (!Number.isInteger(body.player) || !teamOf(event, body.player)) return send(res, 400, { error: 'Choose a player of this tournament' });
        db.prepare('INSERT OR REPLACE INTO mvp_votes (event_id, user_id, player_id) VALUES (?, ?, ?)').run(id, user.id, body.player);
        return send(res, 200, getEvent(id, user));
      }

      if (action === 'bracket' || action === 'result') {
        if (!isOwner) return send(res, 403, { error: 'Only the organizer can manage the bracket' });
      }

      if (req.method === 'POST' && action === 'bracket') {
        if (event.bracket) return send(res, 409, { error: 'Bracket already exists' });
        if (event.teams.length < 2) return send(res, 400, { error: 'Need at least 2 teams' });
        saveBracket(id, makeBracket(event.teams));
        return send(res, 201, getEvent(id, user));
      }

      if (req.method === 'DELETE' && action === 'bracket') {
        saveBracket(id, null);
        clearVotes(id);
        db.prepare("DELETE FROM notifications WHERE event_id = ? AND kind = 'award'").run(id);
        return send(res, 200, getEvent(id, user));
      }

      if (req.method === 'POST' && action === 'result') {
        const rounds = event.bracket;
        if (!rounds) return send(res, 400, { error: 'Generate the bracket first' });
        const { r, i, sa, sb } = body;
        const match = Number.isInteger(r) && Number.isInteger(i) && rounds[r]?.[i];
        if (!match) return send(res, 400, { error: 'Match not found' });
        if (!match.a || !match.b || match.w) return send(res, 400, { error: 'This match cannot be played now' });
        if (!/^\d{1,3}$/.test(String(sa)) || !/^\d{1,3}$/.test(String(sb))) return send(res, 400, { error: 'Enter both scores' });
        if (Number(sa) === Number(sb)) return send(res, 400, { error: 'No draws in knockout' });
        match.sa = String(sa);
        match.sb = String(sb);
        setWinner(rounds, r, i, Number(sa) > Number(sb) ? match.a : match.b);
        saveBracket(id, rounds);
        if (champion(rounds)) notifyPlayers(event, user.id, `${event.name} is finished, your certificate is ready`, 'award');
        return send(res, 200, getEvent(id, user));
      }
    }

    send(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => console.log(`TeamUp running on http://localhost:${PORT}`));
