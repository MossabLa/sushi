// اختبارات تجربة المستخدم — تعمل على هاتف محاكى (iPhone 13) بلمس حقيقي.
// التشغيل: npm test   (يتطلب Playwright و Chromium)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8790 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), 'wc-test-'));
let server, browser;

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_FILE: join(TMP, 'test.db') }, stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
  rmSync(TMP, { recursive: true, force: true });
});

// قاعدة بيانات Claude محاكاة (نفس واجهة claude.use("db")) — تبقى عبر إعادة التحميل
function mockClaude({ vibrate = 'none' } = {}) {
  const KEY = 'mockdb';
  const load = () => JSON.parse(sessionStorage.getItem(KEY) || '{}');
  const save = (o) => sessionStorage.setItem(KEY, JSON.stringify(o));
  const merge = (a, b) => {
    for (const k in b) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]);
      else a[k] = b[k];
    }
    return a;
  };
  const snap = (id, v) => ({ id, exists: v !== undefined, data: () => v, metadata: { fromCache: false } });
  const doc = (path) => ({
    id: path.split('/').pop(), path,
    get: async () => snap(path.split('/').pop(), load()[path]),
    set: async (d) => {
      if (JSON.stringify(d).length > 262144) throw { code: 'invalid_argument' };
      const o = load(); o[path] = JSON.parse(JSON.stringify(d)); save(o);
    },
    update: async (d) => {
      const o = load(); if (!o[path]) throw { code: 'invalid_argument' };
      merge(o[path], JSON.parse(JSON.stringify(d))); save(o);
    },
    delete: async () => { const o = load(); delete o[path]; save(o); },
  });
  const collection = (cp) => ({
    path: cp, doc: (id) => doc(`${cp}/${id}`),
    get: async () => {
      const o = load();
      const depth = cp.split('/').length + 1;
      const docs = Object.keys(o).filter((k) => k.startsWith(`${cp}/`) && k.split('/').length === depth)
        .slice(0, 1000).map((k) => snap(k.split('/').pop(), o[k]));
      return { docs, size: docs.length, empty: !docs.length };
    },
  });
  window.__saved = [];
  const downloads = { save: async ({ filename, data }) => { window.__saved.push({ filename, data: String(data) }); return { status: 'saved' }; } };
  window.claude = {
    use: async (n) => (n === 'db' ? { doc, collection } : n === 'user' ? { id: async () => 'u1' } : n === 'downloads' ? downloads : null),
  };
  // الاهتزاز: none = غير موجود (مثل iPhone)، blocked = موجود لكن ممنوع، ok = يعمل
  window.__vibrations = [];
  if (vibrate === 'none') delete Navigator.prototype.vibrate;
  else Navigator.prototype.vibrate = function (p) { window.__vibrations.push(p); return vibrate === 'ok'; };
  window.__switchClicks = 0;
  const orig = HTMLLabelElement.prototype.click;
  HTMLLabelElement.prototype.click = function () {
    if (this.querySelector('input[switch]')) window.__switchClicks++;
    return orig.call(this);
  };
}

async function openApp(opts = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(mockClaude, opts);
  await page.goto(`${BASE}/`);
  await page.waitForFunction(() => document.getElementById('goal').textContent !== '0');
  await page.waitForTimeout(1800); // حركات الدخول
  return { ctx, page, errors };
}

const tapButton = async (page, n = 1) => {
  for (let i = 0; i < n; i++) await page.tap('#tap');
};
const count = async (page) => Number((await page.textContent('#count')).replace(/,/g, ''));

test('الضغط يزيد العدد واحداً في كل لمسة', async () => {
  const { ctx, page, errors } = await openApp();
  await tapButton(page, 7);
  assert.equal(await count(page), 7);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('الشاشة لا تتحرك عند الضغط: لا تمرير ولا إزاحة للعناصر ولا إعادة تحريك للرسم', async () => {
  const { ctx, page } = await openApp();
  const boxes = () => page.evaluate(() =>
    ['.top', '.hero', '.counter-wrap', '.under', '.chip', '.stats', '.week', '.bar .col'].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [s, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    }));
  const before = await boxes();
  const scrollBefore = await page.evaluate(() => scrollY);
  // 9 → 10 → 99: الأرقام تغيّر عرض النص («باقي 91» ← «باقي 1»)، يجب ألا يتحرك شيء
  await tapButton(page, 99);
  await page.waitForTimeout(1500);
  assert.deepEqual(await boxes(), before, 'تغيّر موضع أو حجم عنصر بعد الضغط');
  assert.equal(await page.evaluate(() => scrollY), scrollBefore, 'تحرّكت الصفحة');
  const replaying = await page.evaluate(() =>
    document.querySelectorAll('.bar .fill').length &&
    [...document.querySelectorAll('.bar .fill')].some((f) => f.getAnimations().some((a) => a.playState === 'running')));
  assert.equal(replaying, false, 'أعمدة الرسم تُعاد حركتها بعد كل ضغطة');
  await ctx.close();
});

test('السحب بالإصبع فوق الزر لا يحرّك الصفحة', async () => {
  const { ctx, page } = await openApp();
  const r = await page.locator('#tap').boundingBox();
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 12 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => scrollY), 0, 'السحب على الزر مرّر الصفحة');
  await ctx.close();
});

test('الاهتزاز: يُستعمل navigator.vibrate حين يعمل', async () => {
  const { ctx, page } = await openApp({ vibrate: 'ok' });
  await tapButton(page, 3);
  assert.equal((await page.evaluate(() => window.__vibrations)).length, 3);
  await ctx.close();
});

test('الاهتزاز على iPhone (لا يوجد vibrate): بديل المفتاح الأصلي يُطلق اهتزاز النظام', async () => {
  const { ctx, page } = await openApp({ vibrate: 'none' });
  await tapButton(page, 3);
  assert.equal(await page.evaluate(() => window.__switchClicks), 3);
  await ctx.close();
});

test('الاهتزاز الممنوع داخل Claude (vibrate يعيد false) يلجأ للبديل', async () => {
  const { ctx, page } = await openApp({ vibrate: 'blocked' });
  await tapButton(page, 2);
  assert.equal(await page.evaluate(() => window.__switchClicks), 2);
  await ctx.close();
});

test('إيقاف الاهتزاز من الإعدادات يوقفه فعلاً', async () => {
  const { ctx, page } = await openApp({ vibrate: 'ok' });
  await page.tap('#openSettings');
  await page.waitForTimeout(500);
  await page.tap('label:has(#hapticInput)');
  await page.tap('#saveSettings');
  await page.waitForTimeout(700);
  await tapButton(page, 3);
  assert.equal((await page.evaluate(() => window.__vibrations)).length, 0);
  await ctx.close();
});

test('التراجع ينقص واحداً ويتعطّل عند الصفر', async () => {
  const { ctx, page } = await openApp();
  assert.equal(await page.isDisabled('#undo'), true);
  await tapButton(page, 2);
  await page.tap('#undo');
  assert.equal(await count(page), 1);
  await page.tap('#undo');
  assert.equal(await count(page), 0);
  assert.equal(await page.isDisabled('#undo'), true);
  await ctx.close();
});

test('زر المسافة لا يعدّ حين يكون التركيز على زر آخر', async () => {
  const { ctx, page } = await openApp();
  await tapButton(page, 2);
  await page.focus('#undo');
  await page.keyboard.press('Space');
  assert.equal(await count(page), 1, 'المسافة على زر التراجع يجب أن تتراجع لا أن تعدّ');
  await ctx.close();
});

test('البيانات تبقى بعد إعادة فتح التطبيق', async () => {
  const { ctx, page } = await openApp();
  await tapButton(page, 12);
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('goal').textContent !== '0');
  await page.waitForTimeout(1600);
  assert.equal(await count(page), 12);
  await ctx.close();
});

test('كل الأزرار الظاهرة بحجم لمس ≥ 44px', async () => {
  const { ctx, page } = await openApp();
  await tapButton(page, 1);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('.app button')].map((b) => {
      const r = b.getBoundingClientRect();
      return [b.id || b.className || b.textContent.trim(), Math.round(r.width), Math.round(r.height)];
    }).filter(([, w, h]) => w < 44 || h < 44));
  assert.deepEqual(small, []);
  await ctx.close();
});

test('مشهد الانتصار يظهر عند تحقيق الهدف ويُغلق', async () => {
  const { ctx, page } = await openApp();
  await tapButton(page, 100);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.getElementById('victory').classList.contains('open')), true);
  await page.waitForTimeout(1700);
  await page.tap('#vClose');
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => document.getElementById('victory').classList.contains('open')), false);
  await ctx.close();
});

test('النسخ الاحتياطي ثم الاستعادة في حساب فارغ يعيد كل الأيام', async () => {
  const a = await openApp();
  // أيام سابقة + اليوم
  await a.page.evaluate(() => {
    const o = JSON.parse(sessionStorage.getItem('mockdb') || '{}');
    const t = new Date();
    const k = (n) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - n).toLocaleDateString('en-CA');
    const y = 'data/users/u1/year-' + k(3).slice(0, 4);
    o[y] ||= { days: {} };
    o[y].days[k(3)] = { date: k(3), count: 140, goal: 100, celebrated: [] };
    o[y].days[k(2)] = { date: k(2), count: 90, goal: 150, celebrated: [] };
    sessionStorage.setItem('mockdb', JSON.stringify(o));
  });
  await a.page.reload();
  await a.page.waitForFunction(() => document.getElementById('goal').textContent !== '0');
  await a.page.waitForTimeout(1500);
  await tapButton(a.page, 5);
  await a.page.tap('#openSettings');
  await a.page.waitForTimeout(500);
  await a.page.tap('#backupFile');
  await a.page.waitForTimeout(500);
  const saved = await a.page.evaluate(() => window.__saved);
  assert.equal(saved.length, 1);
  assert.match(saved[0].filename, /^word-counter-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backup = JSON.parse(saved[0].data);
  assert.equal(backup.app, 'word-counter');
  assert.equal(backup.days.length, 3);
  await a.ctx.close();

  // حساب جديد فارغ: نستعيد بلصق النص
  const b = await openApp();
  await tapButton(b.page, 2);
  await b.page.tap('#openSettings');
  await b.page.waitForTimeout(500);
  await b.page.tap('#restoreOpen');
  await b.page.fill('#restoreText', saved[0].data);
  await b.page.waitForTimeout(300);
  assert.match(await b.page.textContent('#restoreSummary'), /3/);
  await b.page.tap('#restoreDo');
  await b.page.waitForTimeout(1500);
  assert.equal(await count(b.page), 5, 'اليوم: يؤخذ العدد الأكبر (5 من النسخة أكبر من 2)');
  assert.equal(await b.page.textContent('#best'), '140');
  // ويبقى بعد إعادة الفتح
  await b.page.reload();
  await b.page.waitForFunction(() => document.getElementById('goal').textContent !== '0');
  await b.page.waitForTimeout(1500);
  assert.equal(await count(b.page), 5);
  assert.equal(await b.page.textContent('#best'), '140');
  assert.deepEqual(b.errors, []);
  await b.ctx.close();
});

test('الاستعادة من ملف', async () => {
  const { ctx, page } = await openApp();
  const file = join(TMP, 'backup.json');
  const d = new Date(); d.setDate(d.getDate() - 1);
  const yKey = d.toLocaleDateString('en-CA');
  writeFileSync(file, JSON.stringify({ app: 'word-counter', format: 1, settings: { word: 'الحمد لله' }, days: [{ date: yKey, count: 777, goal: 500 }] }));
  await page.tap('#openSettings');
  await page.waitForTimeout(500);
  await page.tap('#restoreOpen');
  await page.setInputFiles('#restoreFile', file);
  await page.waitForTimeout(300);
  await page.tap('#restoreDo');
  await page.waitForTimeout(1200);
  assert.equal(await page.textContent('#yesterday'), '777');
  assert.equal(await page.textContent('#word'), 'الحمد لله');
  await ctx.close();
});

test('ملف استعادة غير صالح يُرفض برسالة واضحة دون تغيير البيانات', async () => {
  const { ctx, page } = await openApp();
  await tapButton(page, 4);
  await page.tap('#openSettings');
  await page.waitForTimeout(500);
  await page.tap('#restoreOpen');
  await page.fill('#restoreText', '{"hello": 1}');
  await page.waitForTimeout(300);
  assert.match(await page.textContent('#restoreSummary'), /ليس نسخة/);
  assert.equal(await page.isDisabled('#restoreDo'), true);
  await page.tap('#closeSettings');
  await page.waitForTimeout(400);
  assert.equal(await count(page), 4);
  await ctx.close();
});

test('وضع SQLite المحلي: الاستعادة تُحفظ في الخادم', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`);
  await page.waitForFunction(() => document.getElementById('goal').textContent !== '0');
  const d = new Date(); d.setDate(d.getDate() - 5);
  const key = d.toLocaleDateString('en-CA');
  await page.tap('#openSettings');
  await page.waitForTimeout(500);
  await page.tap('#restoreOpen');
  await page.fill('#restoreText', JSON.stringify({ app: 'word-counter', format: 1, settings: {}, days: [{ date: key, count: 321, goal: 300 }] }));
  await page.tap('#restoreDo');
  await page.waitForTimeout(1000);
  const state = await (await fetch(`${BASE}/api/state`)).json();
  assert.equal(state.days.find((x) => x.date === key)?.count, 321);
  await ctx.close();
});
