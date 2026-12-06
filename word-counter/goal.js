// خوارزمية الهدف اليومي التحفيزي
//
// الفكرة: تحديد هدف اليوم انطلاقاً من أداء الأيام السابقة.
//  1. حققت هدف أمس ← يرتفع هدف اليوم. نسبة الزيادة 10% وتكبر مع سلسلة
//     الأيام الناجحة المتتالية (+1.5% عن كل يوم، حتى 25%). وإن تجاوزت الهدف
//     يُحسب الهدف الجديد من عددك الفعلي لا من الهدف القديم.
//  2. اقتربت منه (80%–99%) ← يبقى الهدف نفسه لتحاول مجدداً.
//  3. ابتعدت عنه كثيراً ← هدف ألطف قريب من مستواك الفعلي حتى لا تفقد الحماس.
//  4. انقطعت يوماً أو أكثر ← بداية جديدة لطيفة من متوسطك الأخير.
// ثم يُقرَّب الرقم إلى رقم «جميل» (مثل 3500 بدل 3487).

import { addDays } from './db.js';

export const DEFAULT_START_GOAL = 100;

function niceRound(n) {
  if (n < 50) return Math.max(10, Math.ceil(n / 5) * 5);
  if (n < 500) return Math.ceil(n / 10) * 10;
  if (n < 2000) return Math.ceil(n / 50) * 50;
  return Math.ceil(n / 100) * 100;
}

function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}

/** عدد الأيام المتتالية الناجحة (count ≥ goal) والمنتهية بيوم `endKey` */
export function successStreak(byDate, endKey) {
  let streak = 0;
  let k = endKey;
  for (;;) {
    const d = byDate.get(k);
    if (!d || !d.goal || d.count < d.goal) break;
    streak++;
    k = addDays(k, -1);
  }
  return streak;
}

/**
 * @param {Array<{date:string,count:number,goal?:number}>} days  كل السجلات
 * @param {string} todayKey
 * @param {number} startGoal  هدف البداية لأول يوم
 * @returns {{goal:number, reason:string, growth:number}}
 */
export function computeGoal(days, todayKey, startGoal = DEFAULT_START_GOAL) {
  const past = days
    .filter((d) => d.date < todayKey && d.count > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (past.length === 0) {
    return { goal: niceRound(startGoal), reason: 'أول يوم! لنبدأ بهدف بسيط 🌱', growth: 0 };
  }

  const byDate = new Map(days.map((d) => [d.date, d]));
  const prev = past[past.length - 1];
  const prevGoal = prev.goal || prev.count;
  const gap = daysBetween(prev.date, todayKey);
  const recent = past.slice(-7);
  const avg = recent.reduce((s, d) => s + d.count, 0) / recent.length;
  const floor = Math.max(10, Math.round(startGoal / 2));

  let goal;
  let reason;

  if (gap > 1) {
    goal = Math.max(floor, Math.min(prevGoal, avg * 1.05));
    reason = gap === 2 ? 'اشتقنا لك! هدف لطيف لنعود معاً 💚' : `غبت ${gap - 1} أيام — بداية جديدة بهدف مريح 🌤️`;
  } else {
    const ratio = prev.count / prevGoal;
    if (ratio >= 1) {
      const streak = successStreak(byDate, prev.date);
      const growth = Math.min(0.25, 0.1 + Math.max(0, streak - 1) * 0.015);
      const base = Math.max(prev.count, prevGoal);
      goal = base * (1 + growth);
      const pct = Math.round(growth * 100);
      reason =
        ratio >= 1.2
          ? `حطّمت هدف أمس بـ ${Math.round((ratio - 1) * 100)}%! اليوم أعلى بـ ${pct}% 🚀`
          : streak > 1
            ? `${streak === 2 ? "يومان متتاليان" : `${streak} أيام متتالية`} من النجاح 🔥 الهدف أعلى بـ ${pct}%`
            : `أحسنت أمس! هدف اليوم أعلى بـ ${pct}% ✨`;
    } else if (ratio >= 0.8) {
      goal = prevGoal;
      reason = `كنت قريباً جداً أمس (${Math.round(ratio * 100)}%) — نفس الهدف، أنت قادر 💪`;
    } else {
      goal = Math.min(prevGoal, Math.max(prev.count * 1.15, avg * 1.05));
      reason = 'هدف على مقاسك اليوم — خطوة بخطوة 🌿';
    }
  }

  goal = niceRound(Math.max(floor, goal));
  const growth = prevGoal ? goal / prevGoal - 1 : 0;
  return { goal, reason, growth };
}
