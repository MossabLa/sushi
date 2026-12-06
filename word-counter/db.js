// قاعدة بيانات محلية (IndexedDB) — كل يوم سجل واحد: { date, count, goal }
const DB_NAME = 'word-counter';
const DB_VERSION = 1;
const DAYS = 'days';
const SETTINGS = 'settings';

let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DAYS)) db.createObjectStore(DAYS, { keyPath: 'date' });
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const result = fn(s);
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
    t.onerror = () => reject(t.error);
  });
}

export const db = {
  getDay: (date) => tx(DAYS, 'readonly', (s) => s.get(date)),
  putDay: (day) => tx(DAYS, 'readwrite', (s) => s.put(day)),
  allDays: () => tx(DAYS, 'readonly', (s) => s.getAll()),
  getSetting: (key) => tx(SETTINGS, 'readonly', (s) => s.get(key)),
  setSetting: (key, value) => tx(SETTINGS, 'readwrite', (s) => s.put(value, key)),
  clearAll: async () => {
    await tx(DAYS, 'readwrite', (s) => s.clear());
    await tx(SETTINGS, 'readwrite', (s) => s.clear());
  },
};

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
