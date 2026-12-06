// واجهة قاعدة البيانات: كل شيء يُحفظ في ملف SQLite على الخادم المحلي (server.js).
// إن لم يكن الخادم متاحاً لحظةً ما، تُحفظ التغييرات مؤقتاً في المتصفح وتُرسل فور عودته،
// فلا تضيع أي ضغطة.

const PENDING = 'word-counter:pending'; // { days: {date: day}, settings: {...} }

function readPending() {
  try { return JSON.parse(localStorage.getItem(PENDING)) || { days: {}, settings: {} }; }
  catch { return { days: {}, settings: {} }; }
}
function writePending(p) {
  if (!Object.keys(p.days).length && !Object.keys(p.settings).length) localStorage.removeItem(PENDING);
  else localStorage.setItem(PENDING, JSON.stringify(p));
}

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

/** يرسل التغييرات المعلّقة واحدة تلو الأخرى. يُرجع true إن لم يبقَ شيء معلّق.
 *  لا يُحذف عنصر من قائمة الانتظار إلا إذا لم يتغيّر أثناء إرساله. */
let chain = Promise.resolve(true);
function syncPending() {
  chain = chain.then(async () => {
    try {
      const { settings } = readPending();
      if (Object.keys(settings).length) {
        await call('PUT', '/api/settings', settings);
        const p = readPending();
        if (JSON.stringify(p.settings) === JSON.stringify(settings)) { p.settings = {}; writePending(p); }
      }
      for (const day of Object.values(readPending().days)) {
        await call('PUT', '/api/day', day);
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
  online: true,
  onStatus: () => {},

  /** يحمّل كل الأيام والإعدادات من SQLite (مع دمج ما لم يُرسل بعد) */
  async load() {
    await syncPending();
    const p = readPending();
    try {
      const state = await call('GET', '/api/state');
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

  async clearAll() {
    localStorage.removeItem(PENDING);
    await call('DELETE', '/api/all');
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
setInterval(() => { if (!db.online) db.sync(); }, 5000);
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
