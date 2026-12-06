// واجهة قاعدة البيانات — تعمل في مكانين بنفس الكود:
//  1. داخل Claude (Artifact): قاعدة بيانات الـ Artifact الدائمة، في مساحة خاصة بحسابك
//     (data/users/<id>/) لا يقرؤها أحد غيرك. تبقى بعد إغلاق Claude وتتزامن بين أجهزتك.
//  2. محلياً مع server.js: ملف SQLite في data/counter.db.
// في الحالتين: إن تعذّر الحفظ لحظةً، تُحفظ التغييرات مؤقتاً في المتصفح وتُرسل فور عودة الاتصال.

const PENDING = 'word-counter:pending'; // { days: {date: day}, settings: {...} }
const EMPTY = () => ({ days: {}, settings: {} });
let memPending = EMPTY(); // احتياطي إن كان localStorage ممنوعاً

function readPending() {
  try { return JSON.parse(localStorage.getItem(PENDING)) || EMPTY(); }
  catch { return JSON.parse(JSON.stringify(memPending)); }
}
function writePending(p) {
  memPending = p;
  try {
    if (!Object.keys(p.days).length && !Object.keys(p.settings).length) localStorage.removeItem(PENDING);
    else localStorage.setItem(PENDING, JSON.stringify(p));
  } catch { /* يبقى في الذاكرة */ }
}

const withTimeout = (promise, ms = 10000) =>
  Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// ------------------------------------------------------------ الخلفية 1: قاعدة بيانات Claude
function artifactBackend() {
  let ready = null;
  const init = () =>
    (ready ||= (async () => {
      const [store, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const uid = await user?.id();
      if (!store || !uid) throw new Error('no-db');
      return store.collection(`data/users/${uid}`);
    })().catch((e) => { ready = null; throw e; }));

  return {
    name: 'claude',
    // مستند واحد لكل سنة (year-2026) يضم أيامها كلها: 10 سنوات = 10 مستندات فقط،
    // فتُقرأ كل البيانات بطلب واحد صغير مهما طال الاستخدام.
    // أقصى حجم لسنة كاملة ≈ 106 KB من حدّ 256 KB للمستند.
    async getState() {
      const col = await withTimeout(init());
      const snap = await withTimeout(col.get());
      const byDate = {};
      let settings = {};
      for (const d of snap.docs) {
        const v = d.data() || {};
        if (d.id === 'settings') settings = { ...(v.values || {}) };
        else if (d.id.startsWith('year-')) for (const day of Object.values(v.days || {})) byDate[day.date] = day;
        else if (d.id.startsWith('day-')) byDate[v.date] ||= v; // صيغة قديمة، إن وُجدت
      }
      const days = Object.values(byDate).map((d) => ({ ...d, celebrated: [...(d.celebrated || [])] }));
      return { days, settings };
    },
    async putDay(day) {
      const col = await withTimeout(init());
      const ref = col.doc(`year-${day.date.slice(0, 4)}`);
      const entry = { [day.date]: { ...day, celebrated: [...(day.celebrated || [])], savedAt: new Date().toISOString() } };
      const cur = await withTimeout(ref.get());
      // update يدمج الكائنات المتداخلة: يغيّر هذا اليوم فقط ويترك بقية أيام السنة
      if (cur.exists) await withTimeout(ref.update({ days: entry }));
      else await withTimeout(ref.set({ days: entry }));
    },
    async putSettings(values) {
      const col = await withTimeout(init());
      const ref = col.doc('settings');
      const cur = await withTimeout(ref.get());
      await withTimeout(ref.set({ values: { ...(cur.exists ? cur.data().values : {}), ...values } }));
    },
    // استعادة دفعة واحدة: مستند واحد لكل سنة بدل طلبين لكل يوم
    async importAll(daysIn, settingsIn) {
      const col = await withTimeout(init());
      const years = {};
      for (const d of daysIn) (years[d.date.slice(0, 4)] ||= {})[d.date] = { ...d, savedAt: new Date().toISOString() };
      for (const [y, entries] of Object.entries(years)) {
        const ref = col.doc(`year-${y}`);
        const cur = await withTimeout(ref.get());
        const existing = cur.exists ? { ...(cur.data().days || {}) } : {};
        for (const [k, d] of Object.entries(entries)) if (!existing[k] || d.count >= existing[k].count) existing[k] = d;
        await withTimeout(ref.set({ days: existing }), 20000);
      }
      if (Object.keys(settingsIn).length) await this.putSettings(settingsIn);
    },
    async clearAll() {
      const col = await withTimeout(init());
      const snap = await withTimeout(col.get());
      for (const d of snap.docs) await withTimeout(col.doc(d.id).delete());
    },
  };
}

// ------------------------------------------------------------ الخلفية 2: خادم SQLite المحلي
function serverBackend() {
  async function call(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      keepalive: method !== 'GET',
    });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  }
  return {
    name: 'sqlite',
    getState: () => call('GET', '/api/state'),
    putDay: (day) => call('PUT', '/api/day', day),
    putSettings: (s) => call('PUT', '/api/settings', s),
    clearAll: () => call('DELETE', '/api/all'),
    importAll: (days, settings) => call('POST', '/api/import', { days, settings }),
  };
}

const backend = typeof window.claude?.use === 'function' ? artifactBackend() : serverBackend();

/** يرسل التغييرات المعلّقة واحدة تلو الأخرى (كتابة واحدة في كل مرة).
 *  لا يُحذف عنصر من قائمة الانتظار إلا إذا لم يتغيّر أثناء إرساله. */
let chain = Promise.resolve(true);
function syncPending() {
  chain = chain.then(async () => {
    try {
      const { settings } = readPending();
      if (Object.keys(settings).length) {
        await backend.putSettings(settings);
        const p = readPending();
        if (JSON.stringify(p.settings) === JSON.stringify(settings)) { p.settings = {}; writePending(p); }
      }
      for (const day of Object.values(readPending().days)) {
        await backend.putDay(day);
        const p = readPending();
        if (JSON.stringify(p.days[day.date]) === JSON.stringify(day)) { delete p.days[day.date]; writePending(p); }
      }
      return true;
    } catch {
      return false;
    }
  });
  return chain;
}

export const db = {
  backend: backend.name,
  online: true,
  onStatus: () => {},

  /** يحمّل كل الأيام والإعدادات (مع دمج ما لم يُرسل بعد) */
  async load() {
    await syncPending();
    const p = readPending();
    try {
      const state = await backend.getState();
      this.setOnline(true);
      for (const day of Object.values(p.days)) {
        const i = state.days.findIndex((d) => d.date === day.date);
        if (i >= 0) state.days[i] = day; else state.days.push(day);
      }
      Object.assign(state.settings, p.settings);
      return state;
    } catch {
      this.setOnline(false);
      return { days: Object.values(p.days), settings: p.settings };
    }
  },

  putDay(day) {
    const p = readPending();
    p.days[day.date] = day;
    writePending(p);
    return this.sync();
  },

  saveSettings(settings) {
    const p = readPending();
    Object.assign(p.settings, settings);
    writePending(p);
    return this.sync();
  },

  /** استعادة نسخة احتياطية (الأيام مدموجة مسبقاً). تُزال من قائمة الانتظار أي نسخ أقدم للأيام نفسها. */
  async importAll(daysIn, settingsIn = {}) {
    await chain;
    await backend.importAll(daysIn, settingsIn);
    const p = readPending();
    for (const d of daysIn) if (p.days[d.date] && p.days[d.date].count <= d.count) delete p.days[d.date];
    for (const k of Object.keys(settingsIn)) delete p.settings[k];
    writePending(p);
  },

  async clearAll() {
    writePending(EMPTY());
    await chain;
    await backend.clearAll();
  },

  async sync() {
    const ok = await syncPending();
    this.setOnline(ok);
    return ok;
  },

  setOnline(v) {
    if (v !== this.online) { this.online = v; this.onStatus(v); }
  },
};

// إعادة المحاولة تلقائياً
setInterval(() => { if (!db.online) db.sync(); }, 8000);
addEventListener('online', () => db.sync());

// تاريخ محلي بصيغة YYYY-MM-DD (وليس UTC حتى لا يتغير اليوم في منتصف الليل الخطأ)
export function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}
