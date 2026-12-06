// خادم محلي صغير: يقدّم ملفات التطبيق ويحفظ البيانات في ملف SQLite دائم
// data/counter.db — يستخدم SQLite المدمج في Node (الإصدار 22.5 أو أحدث)، بدون أي مكتبات.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8000;
const DB_FILE = process.env.DB_FILE || join(ROOT, 'data', 'counter.db');

await mkdir(dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS days (
    date       TEXT PRIMARY KEY,          -- YYYY-MM-DD
    count      INTEGER NOT NULL DEFAULT 0,
    goal       INTEGER NOT NULL DEFAULT 0,
    reason     TEXT,
    celebrated TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL                   -- JSON
  );
`);

const q = {
  allDays: db.prepare('SELECT date, count, goal, reason, celebrated FROM days ORDER BY date'),
  putDay: db.prepare(`
    INSERT INTO days (date, count, goal, reason, celebrated) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET count = excluded.count, goal = excluded.goal,
      reason = excluded.reason, celebrated = excluded.celebrated, updated_at = datetime('now')`),
  allSettings: db.prepare('SELECT key, value FROM settings'),
  putSetting: db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
};
const STATIC = new Set(['index.html', 'style.css', 'app.js', 'db.js', 'goal.js', 'sw.js', 'icon.svg', 'manifest.webmanifest']);

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 5_000_000) throw new Error('too large');
  }
  return JSON.parse(raw || '{}');
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const toInt = (n) => Math.max(0, Math.floor(Number(n) || 0));

async function api(req, res, path) {
  if (req.method === 'GET' && path === '/api/state') {
    const days = q.allDays.all().map((d) => ({ ...d, celebrated: JSON.parse(d.celebrated) }));
    const settings = Object.fromEntries(q.allSettings.all().map((s) => [s.key, JSON.parse(s.value)]));
    return send(res, 200, { days, settings });
  }
  if (req.method === 'PUT' && path === '/api/day') {
    const d = await readJson(req);
    if (!isDate(d.date)) return send(res, 400, { error: 'bad date' });
    q.putDay.run(d.date, toInt(d.count), toInt(d.goal), String(d.reason ?? ''),
      JSON.stringify(Array.isArray(d.celebrated) ? d.celebrated : []));
    return send(res, 200, { ok: true });
  }
  if (req.method === 'PUT' && path === '/api/settings') {
    const s = await readJson(req);
    db.exec('BEGIN');
    for (const [k, v] of Object.entries(s)) q.putSetting.run(k, JSON.stringify(v));
    db.exec('COMMIT');
    return send(res, 200, { ok: true });
  }
  // استعادة نسخة احتياطية: كل الأيام في معاملة واحدة (العميل دمجها مسبقاً)
  if (req.method === 'POST' && path === '/api/import') {
    const body = await readJson(req);
    const days = Array.isArray(body.days) ? body.days.filter((d) => isDate(d?.date)) : [];
    db.exec('BEGIN');
    try {
      for (const d of days) {
        q.putDay.run(d.date, toInt(d.count), toInt(d.goal), String(d.reason ?? '').slice(0, 300),
          JSON.stringify(Array.isArray(d.celebrated) ? d.celebrated.map(String).slice(0, 20) : []));
      }
      for (const [k, v] of Object.entries(body.settings || {})) q.putSetting.run(k, JSON.stringify(v));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return send(res, 200, { ok: true, days: days.length });
  }
  if (req.method === 'DELETE' && path === '/api/all') {
    db.exec('DELETE FROM days; DELETE FROM settings;');
    return send(res, 200, { ok: true });
  }
  send(res, 404, { error: 'not found' });
}

createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path.startsWith('/api/')) return await api(req, res, path);
    const file = normalize(path === '/' ? 'index.html' : path.slice(1));
    if (!STATIC.has(file) && !/^images\/[a-z-]+\.jpg$/.test(file)) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, await readFile(join(ROOT, file)), MIME[extname(file)]);
  } catch (e) {
    send(res, 500, { error: e.message });
  }
}).listen(PORT, () => {
  console.log(`✓ عدّاد الكلمة يعمل على  http://localhost:${PORT}`);
  console.log(`✓ قاعدة البيانات: ${DB_FILE}`);
});

const close = () => { db.close(); process.exit(0); };
process.on('SIGINT', close);
process.on('SIGTERM', close);
