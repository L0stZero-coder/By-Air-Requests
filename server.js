import { authentication } from './auth.js';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const data = new URL('./data/', import.meta.url);
mkdirSync(data, { recursive: true });
const db = new DatabaseSync(new URL('requests.sqlite', data));
db.exec(`
  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    product TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    requester TEXT NOT NULL,
    notes TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ordered', 'rejected')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
  )
`);
if (!db.prepare('PRAGMA table_info(requests)').all().some(column => column.name === 'user_id')) {
  db.exec('ALTER TABLE requests ADD COLUMN user_id INTEGER REFERENCES users(id)');
}
const authenticate = authentication(db);
const output = row => ({ ...row, quantity: row.quantity === 0 ? null : row.quantity });
const list = db.prepare('SELECT * FROM requests ORDER BY id DESC');
const find = db.prepare('SELECT * FROM requests WHERE id = ?');
const insert = db.prepare('INSERT INTO requests (product, quantity, requester, notes, user_id) VALUES (?, ?, ?, ?, ?) RETURNING *');
const update = db.prepare(`
  UPDATE requests SET status = ?, updated_at = CURRENT_TIMESTAMP
  WHERE id = ? AND status = ? RETURNING *
`);
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/accounts.js', ['accounts.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
].map(([path, [file, type]]) => [path, [readFileSync(new URL(`./public/${file}`, import.meta.url)), type]]));

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw Object.assign(new Error('Request is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Malformed JSON and non-object bodies receive the same response.
  }
  throw Object.assign(new Error('Expected a JSON object.'), { status: 400 });
}

const statuses = ['pending', 'ordered', 'rejected'];
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const port = Number(process.env.PORT ?? 4180);
const host = process.env.HOST ?? '0.0.0.0';
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const asset = assets.get(path);
    if (req.method === 'GET' && asset) return send(res, 200, ...asset);
    const user = await authenticate(req, res, path, readJson, send);
    if (!user) return;
    if (req.method === 'GET' && path === '/api/requests') return send(res, 200, list.all().map(output));

    const deletion = /^\/api\/requests\/(\d{1,15})$/.exec(path);
    if (req.method === 'DELETE' && deletion) {
      const id = Number(deletion[1]);
      const request = find.get(id);
      if (!request) return send(res, 200, { deleted: id });
      if (user.role !== 'admin' && (!user.permissions.delete_cards || request.user_id !== user.id)) {
        return send(res, 403, { error: 'You can only delete your own requests.' });
      }
      db.prepare('DELETE FROM requests WHERE id=?').run(id);
      return send(res, 200, { deleted: id });
    }

    const creating = req.method === 'POST' && path === '/api/requests';
    const match = /^\/api\/requests\/(\d{1,15})\/status$/.exec(path);
    const changing = req.method === 'PATCH' && match;
    if (!creating && !changing) return send(res, 404, { error: 'Page not found.' });
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) {
      return send(res, 403, { error: 'Open the request board directly to make changes.' });
    }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      return send(res, 415, { error: 'Expected application/json.' });
    }
    if (Number(req.headers['content-length']) > 8192) return send(res, 413, { error: 'Request is too large.' });
    const body = await readJson(req);
    if (creating) {
      const product = clean(body.product);
      if (!user.permissions.create_requests) return send(res, 403, { error: 'Your role cannot create requests.' });
      const requester = user.name;
      const notes = clean(body.notes);
      const quantity = body.quantity == null ? 0 : body.quantity;
      if (!product || product.length > 120 || !requester || requester.length > 80 || notes.length > 1000 ||
          !Number.isInteger(quantity) || quantity < 0 || quantity > 99999) {
        return send(res, 400, { error: 'Enter a product, your name, and a quantity from 1 to 99,999.' });
      }
      return send(res, 201, output(insert.get(product, quantity, requester, notes, user.id)));
    }
    if (!user.permissions.change_status) return send(res, 403, { error: 'Your role cannot change request status.' });
    const { status, previousStatus } = body;
    if (!statuses.includes(status) || !statuses.includes(previousStatus)) {
      return send(res, 400, { error: 'Choose Pending, Ordered or Rejected.' });
    }
    if (user.role === 'staff' && status !== 'pending') {
      return send(res, 403, { error: 'Staff cannot mark requests ordered or rejected.' });
    }
    const id = Number(match[1]);
    const row = update.get(status, id, previousStatus);
    if (row) return send(res, 200, output(row));
    if (!find.get(id)) return send(res, 404, { error: 'Request not found.' });
    return send(res, 409, { error: 'Someone updated this request. Review its current status and try again.' });
  } catch (error) {
    if (error.status) return send(res, error.status, { error: error.message });
    console.error(error);
    return send(res, 500, { error: 'The server could not save or load requests.' });
  }
});
server.listen(port, host, () => console.log(`By Air Requests listening on http://${host}:${server.address().port}`));
