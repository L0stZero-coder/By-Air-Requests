import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export function authentication(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS roles(name TEXT PRIMARY KEY, create_requests INTEGER NOT NULL, change_status INTEGER NOT NULL);
    INSERT OR IGNORE INTO roles(name,create_requests,change_status) VALUES ('admin',1,1),('manager',1,1),('staff',1,0);`);
  if (!db.prepare('PRAGMA table_info(users)').all().some(column => column.name === 'removed')) {
    db.exec('ALTER TABLE users ADD COLUMN removed INTEGER NOT NULL DEFAULT 0');
  }
  // Archived usernames exceed the 80-character signup limit and retain the original user ID.
  const removedUsernamePrefix = 'removed-account:'.padEnd(81, '-');
  db.prepare('UPDATE users SET username=? || id WHERE removed=1 AND username<>? || id')
    .run(removedUsernamePrefix, removedUsernamePrefix);
  const columns = db.prepare('PRAGMA table_info(roles)').all().map(column => column.name);
  for (const [key, defaultValue] of [['delete_cards',1], ['view_navigation',0], ['create_staff',0], ['change_staff_roles',0], ['delete_staff',0]]) {
    if (!columns.includes(key)) db.exec('ALTER TABLE roles ADD COLUMN ' + key + ' INTEGER NOT NULL DEFAULT ' + defaultValue);
  }
  db.prepare('UPDATE roles SET delete_cards=1,view_navigation=1,create_staff=1,change_staff_roles=1,delete_staff=1 WHERE name=?').run('admin');
  const hash = (password, salt = randomBytes(16).toString('hex')) => salt + ':' + scryptSync(password, salt, 64).toString('hex');
  const publicUser = (user) => ({ id: user.id, name: user.name, username: user.username, role: user.role,
    permissions: db.prepare('SELECT create_requests, change_status, delete_cards, view_navigation, create_staff, change_staff_roles, delete_staff FROM roles WHERE name=?').get(user.role) });
  const attempts = new Map();
  return async (req, res, path, readJson, send) => {
    const token = /(?:^|; )session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const user = db.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>? AND users.removed=0').get(token || '', Date.now());
    const setup = !db.prepare('SELECT id FROM users LIMIT 1').get();
    if (path === '/api/account' && req.method === 'GET') {
      send(res, 200, { setup, user: user ? publicUser(user) : null }); return false;
    }
    if (req.method !== 'GET' && path.startsWith('/api/')) {
      if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) fail(403, 'Invalid origin.');
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, 'Expected JSON.');
    }
    if (['/api/login', '/api/setup'].includes(path) && req.method === 'POST') {
      const key = req.socket.remoteAddress;
      const attempt = attempts.get(key) || { count: 0, until: Date.now() + 600000 };
      if (attempt.until < Date.now()) { attempt.count = 0; attempt.until = Date.now() + 600000; }
      attempts.set(key, attempt);
      if (++attempt.count > 20) fail(429, 'Too many attempts. Try again in ten minutes.');
      const body = await readJson(req);
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
      if (path === '/api/setup') {
        if (!setup) fail(403, 'Administrator already exists.');
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(key)) fail(403, 'Create the first administrator on localhost.');
        if (!username || username.length > 80 || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 80 || typeof body.password !== 'string' || body.password.length < 5 || body.password.length > 128) fail(400, 'Enter a name, username and a password of 5–128 characters.');
        db.prepare('INSERT INTO users(name,username,password,role) VALUES (?,?,?,?)').run(body.name.trim(), username, hash(body.password), 'admin');
      }
      const found = db.prepare('SELECT * FROM users WHERE username=? AND removed=0').get(username);
      if (!found || typeof body.password !== 'string' || body.password.length > 128 || !timingSafeEqual(Buffer.from(found.password.split(':')[1], 'hex'), Buffer.from(hash(body.password, found.password.split(':')[0]).split(':')[1], 'hex'))) fail(401, 'Incorrect username or password.');
      const session = randomBytes(32).toString('hex');
      db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(session, found.id, Date.now() + 43200000);
      res.setHeader('Set-Cookie', 'session=' + session + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200');
      send(res, 200, publicUser(found)); return false;
    }
    if (!user) fail(401, 'Please sign in.');
    if (path === '/api/logout' && req.method === 'POST') {
      db.prepare('DELETE FROM sessions WHERE token=?').run(token);
      res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      send(res, 200, {}); return false;
    }
    if (path.startsWith('/api/admin/')) {
      const permissions = publicUser(user).permissions;
      const removal = /^\/api\/admin\/staff\/(\d{1,15})$/.exec(path);
      const staffAccess = path === '/api/admin/staff' && (req.method === 'GET'
        ? permissions.create_staff || permissions.change_staff_roles || permissions.delete_staff
        : req.method === 'POST' && permissions.create_staff);
      const editAccess = removal && ((req.method === 'PATCH' && permissions.change_staff_roles) ||
        (req.method === 'DELETE' && permissions.delete_staff));
      if (user.role !== 'admin' && !staffAccess && !editAccess) fail(403, 'Your role cannot access this page.');
      if (removal && req.method === 'PATCH') {
        const id = Number(removal[1]);
        const body = await readJson(req);
        if (!['staff', 'manager', 'admin'].includes(body.role)) fail(400, 'Choose a valid role.');
        db.exec('BEGIN IMMEDIATE');
        try {
          const target = db.prepare('SELECT role FROM users WHERE id=? AND removed=0').get(id);
          if (!target) fail(404, 'Account not found.');
          if (user.role !== 'admin' && (target.role === 'admin' || body.role === 'admin' || id === user.id)) {
            fail(403, 'Only administrators can change administrator roles or their own role.');
          }
          if (target.role === 'admin' && body.role !== 'admin' &&
              db.prepare("SELECT COUNT(*) AS total FROM users WHERE role='admin' AND removed=0").get().total === 1) {
            fail(409, 'Keep at least one administrator account.');
          }
          db.prepare('UPDATE users SET role=? WHERE id=?').run(body.role, id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        send(res, 200, {}); return false;
      }
      if (removal && req.method === 'DELETE') {
        const id = Number(removal[1]);
        const target = db.prepare('SELECT id,role FROM users WHERE id=?').get(id);
        if (!target) fail(404, 'Account not found.');
        if (id === user.id) fail(403, 'You cannot remove your own account.');
        if (target.role === 'admin') fail(403, 'Administrator accounts cannot be removed here.');
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare('UPDATE users SET removed=1, username=? WHERE id=?')
            .run(removedUsernamePrefix + id, id);
          db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        send(res, 200, {}); return false;
      }
      if (path === '/api/admin/staff' && req.method === 'GET') {
        send(res, 200, db.prepare('SELECT id,name,username,role FROM users WHERE removed=0 ORDER BY name').all()); return false;
      }
      if (path === '/api/admin/staff' && req.method === 'POST') {
        const b = await readJson(req);
        if (user.role !== 'admin' && b.role !== 'staff') fail(403, 'You can only create staff accounts.');
        if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 80 || typeof b.username !== 'string' || !b.username.trim() || b.username.length > 80 || typeof b.password !== 'string' || b.password.length < 5 || b.password.length > 128 || !['staff','manager','admin'].includes(b.role)) fail(400, 'Complete all fields. Passwords need 5–128 characters.');
        if (db.prepare('SELECT id FROM users WHERE username=?').get(b.username.trim().toLowerCase())) fail(409, 'Username already exists.');
        db.prepare('INSERT INTO users(name,username,password,role) VALUES (?,?,?,?)').run(b.name.trim(), b.username.trim().toLowerCase(), hash(b.password), b.role);
        send(res, 201, {}); return false;
      }
      if (path === '/api/admin/roles' && req.method === 'GET') {
        send(res, 200, db.prepare('SELECT * FROM roles').all()); return false;
      }
      if (path === '/api/admin/roles' && req.method === 'PATCH') {
        const b = await readJson(req);
        if (!['staff','manager'].includes(b.name) || typeof b.create_requests !== 'boolean' || typeof b.change_status !== 'boolean' || ['delete_cards','view_navigation','create_staff','change_staff_roles','delete_staff'].some(key => typeof b[key] !== 'boolean')) fail(400, 'Invalid role permissions.');
        db.prepare('UPDATE roles SET create_requests=?,change_status=?,delete_cards=?,view_navigation=?,create_staff=?,change_staff_roles=?,delete_staff=? WHERE name=?').run(+b.create_requests,+b.change_status,+b.delete_cards,+b.view_navigation,+b.create_staff,+b.change_staff_roles,+b.delete_staff,b.name);
        send(res, 200, {}); return false;
      }
      fail(404, 'Page not found.');
    }
    return publicUser(user);
  };
}
