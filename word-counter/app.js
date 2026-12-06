import { db, dateKey, addDays } from './db.js';
import { computeGoal, successStreak, DEFAULT_START_GOAL } from './goal.js';

const $ = (id) => document.getElementById(id);
const el = {
  date: $('date'), word: $('word'), reason: $('reason'), tap: $('tap'), count: $('count'),
  goal: $('goal'), pct: $('pct'), laps: $('laps'), ringBar: $('ringBar'), halo: $('halo'),
  undo: $('undo'), remain: $('remain'), streak: $('streak'), yesterday: $('yesterday'),
  best: $('best'), bars: $('bars'), weekTotal: $('weekTotal'), toast: $('toast'),
  sheet: $('sheet'), backdrop: $('backdrop'), wordInput: $('wordInput'), startInput: $('startInput'),
  hapticInput: $('hapticInput'), soundInput: $('soundInput'), fx: $('fx'),
};

const RING_LEN = 2 * Math.PI * 138;
el.ringBar.style.strokeDasharray = RING_LEN;
el.ringBar.style.strokeDashoffset = RING_LEN;

const fmt = new Intl.NumberFormat('en-US');
const settings = { word: 'سبحان الله', startGoal: DEFAULT_START_GOAL, haptic: true, sound: false, theme: 'aurora' };
const THEMES = ['none', 'aurora', 'stars', 'lake', 'mountain'];
let days = [];     // كل الأيام
let today = null;  // سجل اليوم
let saveTimer = null;

// ------------------------------------------------------------ التحميل
async function load() {
  const state = await db.load();
  for (const k of Object.keys(settings)) {
    if (state.settings[k] !== undefined) settings[k] = state.settings[k];
  }
  days = state.days;
  const key = dateKey();
  today = days.find((d) => d.date === key);
  if (!today) {
    const { goal, reason } = computeGoal(days, key, settings.startGoal);
    today = { date: key, count: 0, goal, reason, celebrated: [] };
    days.push(today);
    await db.putDay(today);
  }
  today.celebrated ||= [];
  render(true);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
}
function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (today) db.putDay({ ...today });
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush();
  else checkRollover();
});

// منتصف الليل: يوم جديد = هدف جديد
async function checkRollover() {
  if (today && today.date !== dateKey()) {
    flush();
    await load();
    toast('يوم جديد، هدف جديد ☀️');
  }
}
setInterval(checkRollover, 30_000);

// ------------------------------------------------------------ العرض
// صورة الخلفية: تُحمَّل أولاً ثم تظهر تدريجياً
let shownTheme = null;
function applyTheme(theme) {
  if (!THEMES.includes(theme)) theme = 'aurora';
  if (theme === shownTheme) return;
  shownTheme = theme;
  const photo = $('photo');
  document.querySelectorAll('.theme').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.theme === theme)));
  photo.classList.remove('show');
  document.body.classList.toggle('has-photo', theme !== 'none');
  if (theme === 'none') return;
  const src = `images/${theme}.jpg`;
  const img = new Image();
  img.onload = () => {
    if (shownTheme !== theme) return;
    photo.style.backgroundImage = `url(${src})`;
    photo.classList.add('show');
  };
  img.src = src;
}

function render(initial = false) {
  applyTheme(settings.theme);
  el.word.textContent = settings.word;
  document.title = `${settings.word} · ${fmt.format(today.count)}`;
  el.date.textContent = new Date().toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long' });
  el.reason.textContent = today.reason || '';
  renderCounter(initial);
  renderStats();
}

function renderCounter(initial = false) {
  const { count, goal } = today;
  el.count.textContent = fmt.format(count);
  el.goal.textContent = fmt.format(goal);
  const ratio = goal ? count / goal : 0;
  el.pct.textContent = `${Math.round(ratio * 100)}%`;
  const laps = Math.floor(ratio);
  const frac = ratio >= 1 && ratio % 1 === 0 ? 1 : ratio % 1;
  el.ringBar.style.strokeDashoffset = RING_LEN * (1 - frac);
  el.laps.textContent = laps >= 1 ? `×${laps} ✦` : '';
  el.laps.classList.toggle('show', laps >= 1);
  document.querySelector('.counter-wrap').classList.toggle('done', ratio >= 1);
  const left = goal - count;
  el.remain.textContent = left > 0 ? `باقي ${fmt.format(left)}` : `تجاوزت الهدف بـ ${fmt.format(-left)} 🎉`;
  el.undo.disabled = count === 0;
  if (initial) {
    // حركة امتلاء الحلقة عند فتح التطبيق
    el.ringBar.style.transition = 'none';
    el.ringBar.style.strokeDashoffset = RING_LEN;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.ringBar.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.22,1,.36,1)';
      el.ringBar.style.strokeDashoffset = RING_LEN * (1 - frac);
      setTimeout(() => (el.ringBar.style.transition = ''), 1700);
    }));
    countUp(el.count, count);
  }
}

function countUp(node, target) {
  const start = performance.now();
  const dur = 1200;
  const step = (t) => {
    const p = Math.min(1, (t - start) / dur);
    node.textContent = fmt.format(Math.round(target * (1 - Math.pow(1 - p, 4))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderStats() {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const yKey = addDays(today.date, -1);
  const y = byDate.get(yKey);
  // السلسلة: الأيام الناجحة حتى أمس + اليوم إن تحقق هدفه
  let streak = successStreak(byDate, yKey);
  if (today.count >= today.goal) streak++;
  el.streak.textContent = streak;
  el.yesterday.textContent = fmt.format(y?.count || 0);
  el.best.textContent = fmt.format(Math.max(0, ...days.map((d) => d.count)));

  const labels = ['أحد', 'إثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const k = addDays(today.date, -i);
    week.push({ key: k, ...(byDate.get(k) || { count: 0, goal: 0 }) });
  }
  const max = Math.max(1, ...week.map((d) => Math.max(d.count, d.goal || 0)));
  el.weekTotal.textContent = `المجموع ${fmt.format(week.reduce((s, d) => s + d.count, 0))}`;
  // الأعمدة تُبنى مرة واحدة بحركة دخول، ثم تُحدَّث أطوالها في مكانها فقط
  const sig = week.map((d) => d.key).join();
  if (el.bars.dataset.sig === sig) {
    [...el.bars.children].forEach((bar, i) => {
      const d = week[i];
      bar.querySelector('.fill').style.height = `${(d.count / max) * 100}%`;
      const mark = bar.querySelector('.mark');
      if (mark && d.goal) mark.style.bottom = `${(d.goal / max) * 100}%`;
      bar.classList.toggle('hit', Boolean(d.goal && d.count >= d.goal));
      bar.title = `${fmt.format(d.count)} / ${fmt.format(d.goal || 0)}`;
    });
    return;
  }
  el.bars.dataset.sig = sig;
  el.bars.classList.add('intro');
  setTimeout(() => el.bars.classList.remove('intro'), 2200);
  el.bars.innerHTML = week
    .map((d, i) => {
      const [yy, mm, dd] = d.key.split('-').map(Number);
      const label = i === 6 ? 'اليوم' : labels[new Date(yy, mm - 1, dd).getDay()];
      const h = (d.count / max) * 100;
      const g = d.goal ? (d.goal / max) * 100 : null;
      const cls = ['bar', i === 6 ? 'today' : '', d.goal && d.count >= d.goal ? 'hit' : ''].join(' ');
      return `<div class="${cls}" title="${fmt.format(d.count)} / ${fmt.format(d.goal || 0)}">
        <div class="col">
          <div class="fill" style="height:${h}%;animation-delay:${0.5 + i * 0.06}s"></div>
          <div class="mark" style="bottom:${g ?? 0}%;${g ? '' : 'display:none'}"></div>
        </div>
        <span class="d">${label}</span></div>`;
    })
    .join('');
}

let statsTimer;
function renderStatsSoon() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(renderStats, 600);
}

// ------------------------------------------------------------ العدّ
function increment(x, y) {
  if (today.date !== dateKey()) return checkRollover();
  const before = today.count;
  today.count++;
  el.count.classList.remove('bump');
  void el.count.offsetWidth;
  el.count.classList.add('bump');
  el.halo.classList.remove('pulse');
  void el.halo.offsetWidth;
  el.halo.classList.add('pulse');
  renderCounter();
  renderStatsSoon();
  document.title = `${settings.word} · ${fmt.format(today.count)}`;
  scheduleSave();
  feedback();
  ripple(x, y);
  floatPlus(x, y);
  fx.sparkle(x, y, 6);
  milestones(before, today.count);
}

function undo() {
  if (today.count <= 0) return;
  today.count--;
  renderCounter();
  renderStatsSoon();
  scheduleSave();
  haptic(20);
}

function feedback() {
  haptic(10);
  if (settings.sound) tick();
}

// ------------------------------------------------------------ الاهتزاز
// 1) navigator.vibrate حيث يعمل (أندرويد خارج الإطارات المقيّدة).
// 2) iPhone لا يدعم vibrate إطلاقاً، وداخل Claude قد يمنعه المتصفح: البديل هو مفتاح
//    <input switch> الأصلي في Safari (iOS 17.4+، والاهتزاز مع iOS 18+): الضغط عليه
//    برمجياً أثناء لمسة المستخدم يُطلق اهتزاز النظام الخفيف.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let hapticLabel = null;
let hapticMode = 'unknown'; // vibrate | switch
function haptic(pattern) {
  if (!settings.haptic) return;
  let ok = false;
  try { ok = typeof navigator.vibrate === 'function' && navigator.vibrate(pattern) === true; } catch { ok = false; }
  if (ok) { hapticMode = 'vibrate'; return; }
  hapticMode = 'switch';
  if (!hapticLabel) {
    hapticLabel = document.createElement('label');
    hapticLabel.setAttribute('aria-hidden', 'true');
    hapticLabel.className = 'haptic-switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    hapticLabel.appendChild(input);
    document.body.appendChild(hapticLabel);
  }
  hapticLabel.click();
}
function hapticNote() {
  if (hapticMode === 'vibrate') return '';
  if (isIOS) return 'على iPhone يعمل الاهتزاز مع iOS 18 أو أحدث.';
  if (hapticMode === 'switch') return 'هذا المتصفح لا يسمح بالاهتزاز داخل Claude. جرّب فتح التطبيق في Chrome على الهاتف.';
  return '';
}

let audio;
function tick() {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(880 + Math.random() * 120, audio.currentTime);
  o.frequency.exponentialRampToValueAtTime(440, audio.currentTime + 0.08);
  g.gain.setValueAtTime(0.08, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.12);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.13);
}

// ------------------------------------------------------------ التحفيز
function milestones(before, now) {
  const goal = today.goal;
  const hit = (id, cond, msg, big = false) => {
    if (cond && !today.celebrated.includes(id)) {
      today.celebrated.push(id);
      if (id === '100') return victory();
      toast(msg);
      if (big) celebrate();
      else fx.burst(innerWidth / 2, innerHeight * 0.45, 40);
    }
  };
  const yesterday = days.find((d) => d.date === addDays(today.date, -1));
  const best = Math.max(0, ...days.filter((d) => d !== today).map((d) => d.count));

  hit('first', now === 1, `بسم الله، لننطلق! الهدف ${fmt.format(goal)} 🌱`);
  hit('25', now >= goal * 0.25 && before < goal * 0.25, 'ربع الطريق! استمر ✨');
  hit('50', now >= goal * 0.5 && before < goal * 0.5, 'نصف الهدف! أنت رائع 💙');
  hit('75', now >= goal * 0.75 && before < goal * 0.75, 'ثلاثة أرباع! النهاية قريبة 💜');
  hit('100', now >= goal, 'حققت هدف اليوم! 🎉 غداً هدف أعلى', true);
  hit('150', now >= goal * 1.5, 'تجاوزت الهدف بـ 50%! أسطورة 🌟', true);
  hit('200', now >= goal * 2, 'ضعف الهدف! لا شيء يوقفك 🚀', true);
  if (yesterday?.count) hit('yday', now > yesterday.count, `تجاوزت عدد أمس (${fmt.format(yesterday.count)}) 💪`);
  if (best > 0) hit('record', now > best, 'رقم قياسي جديد! 🏆', true);
}

let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2600);
}

function celebrate() {
  fx.confetti();
  document.body.classList.add('celebrate');
  setTimeout(() => document.body.classList.remove('celebrate'), 3500);
  haptic([30, 50, 30, 50, 80]);
}

// مشهد الانتصار: أشعة، حلقات، نجمة تُرسم، ألعاب نارية، وهدف الغد
function victory() {
  const v = $('victory');
  const tomorrow = addDays(today.date, 1);
  const next = computeGoal(days, tomorrow, settings.startGoal);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const streak = successStreak(byDate, today.date);
  $('vWord').textContent = settings.word;
  $('vNext').textContent = fmt.format(next.goal);
  $('vGrowth').textContent = `+${Math.round(next.growth * 100)}%`;
  $('vStreak').textContent = streak > 1 ? `🔥 ${streak} أيام متتالية من النجاح` : '🌱 أول يوم نجاح — البداية دائماً أصعب';
  el.toast.classList.remove('show');
  v.classList.remove('open');
  void v.offsetWidth; // إعادة تشغيل الحركات
  v.classList.add('open');
  v.setAttribute('aria-hidden', 'false');
  document.body.classList.add('victory-open', 'celebrate');
  setTimeout(() => countUp($('vCount'), today.count), 500);
  fx.confetti();
  fx.fireworks(6);
  haptic([40, 60, 40, 60, 40, 120, 200]);
  if (settings.sound) fanfare();
  setTimeout(() => $('vClose').focus({ preventScroll: true }), 1900);
}

function closeVictory() {
  const v = $('victory');
  if (!v.classList.contains('open')) return;
  v.classList.remove('open');
  v.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('victory-open', 'celebrate');
  fx.stopFireworks();
}

function fanfare() {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const t = audio.currentTime + i * 0.12;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (i === 3 ? 1.2 : 0.3));
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 1.3);
  });
}

// ------------------------------------------------------------ مؤثرات الضغط
function ripple(x, y) {
  const r = el.tap.getBoundingClientRect();
  const s = document.createElement('span');
  const size = r.width * 1.6;
  s.className = 'ripple';
  s.style.width = s.style.height = `${size}px`;
  s.style.left = `${x - r.left}px`;
  s.style.top = `${y - r.top}px`;
  el.tap.appendChild(s);
  s.addEventListener('animationend', () => s.remove());
}

function floatPlus(x, y) {
  const s = document.createElement('span');
  s.className = 'plus';
  s.textContent = '+1';
  s.style.left = `${x}px`;
  s.style.top = `${y}px`;
  s.style.setProperty('--dx', `${(Math.random() - 0.5) * 80}px`);
  document.body.appendChild(s);
  s.addEventListener('animationend', () => s.remove());
}

// محرّك جزيئات بسيط على canvas
const fx = (() => {
  const c = el.fx;
  const ctx = c.getContext('2d');
  const colors = ['#34d399', '#3b82f6', '#a855f7', '#22d3ee', '#c084fc', '#6ee7b7', '#ffffff'];
  let parts = [];
  let running = false;
  const resize = () => {
    const dpr = devicePixelRatio || 1;
    c.width = innerWidth * dpr;
    c.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  addEventListener('resize', resize);
  resize();
  const rnd = (a, b) => a + Math.random() * (b - a);
  const color = () => colors[(Math.random() * colors.length) | 0];

  let launcher = null;
  function explode(x, y) {
    const hue = [color(), color()];
    const n = 70;
    const ring = Math.random() < 0.4; // بعض الانفجارات دائرية تماماً
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.05, 0.05);
      const v = ring ? 5.5 : rnd(1.5, 7);
      parts.push({ x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.06, drag: 0.965,
        s: rnd(1.4, 2.6), c: hue[i % 2], life: rnd(60, 95), rot: 0, vr: 0, kind: 'spark' });
    }
    parts.push({ x, y, vx: 0, vy: 0, g: 0, drag: 1, s: 60, c: '#ffffff', life: 8, rot: 0, vr: 0, kind: 'flash' });
  }

  // الحركة مرتبطة بالزمن لا بعدد الإطارات، فتبدو متطابقة على الأجهزة البطيئة والسريعة
  let last = 0;
  function loop(now) {
    const dt = last ? Math.min(3, (now - last) / 16.67) : 1;
    last = now;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life > 0);
    for (const p of [...parts]) {
      p.px = p.x; p.py = p.y;
      const drag = Math.pow(p.drag, dt);
      p.vx *= drag; p.vy = p.vy * drag + p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
      if (p.kind === 'rocket' && p.vy >= -1.2) { p.life = 0; explode(p.x, p.y); continue; }
      ctx.globalAlpha = Math.min(1, p.life / 30);
      ctx.fillStyle = p.c;
      if (p.kind === 'spark' || p.kind === 'rocket') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = p.c; ctx.lineWidth = p.s; ctx.lineCap = 'round';
        const tail = p.kind === 'rocket' ? 0.7 : 2;
        ctx.beginPath(); ctx.moveTo(p.px - p.vx * tail, p.py - p.vy * tail); ctx.lineTo(p.x, p.y); ctx.stroke();
        if (p.kind === 'rocket') { ctx.shadowBlur = 14; ctx.shadowColor = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; }
        if (p.kind === 'spark' && Math.random() < 0.08) { // وميض
          ctx.beginPath(); ctx.arc(p.x, p.y, p.s * 1.6, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'flash') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.s);
        g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = p.life / 8; ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'rect') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      } else {
        ctx.shadowBlur = 12; ctx.shadowColor = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
    if (parts.length || launcher) requestAnimationFrame(loop);
    else { running = false; last = 0; }
  }
  const start = () => { if (!running) { running = true; requestAnimationFrame(loop); } };

  return {
    sparkle(x, y, n) {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2), v = rnd(1.5, 4);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.02, drag: 0.94, s: rnd(1.5, 3.2), c: color(), life: rnd(30, 50), rot: 0, vr: 0, kind: 'dot' });
      }
      start();
    },
    burst(x, y, n) {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2), v = rnd(3, 9);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.08, drag: 0.96, s: rnd(2, 4), c: color(), life: rnd(50, 80), rot: 0, vr: 0, kind: 'dot' });
      }
      start();
    },
    fireworks(seconds) {
      clearInterval(launcher);
      const end = Date.now() + seconds * 1000;
      const launch = () => {
        const x = rnd(innerWidth * 0.15, innerWidth * 0.85);
        // ينفجر في الثلث العلوي من الشاشة، فوق البطاقة
        const rise = innerHeight * rnd(0.72, 0.95);
        parts.push({ x, y: innerHeight + 10, vx: rnd(-1, 1), vy: -Math.sqrt(2 * 0.18 * rise) * 1.16,
          g: 0.18, drag: 0.995, s: 1.6, c: '#fde68a', life: 220, rot: 0, vr: 0, kind: 'rocket' });
      };
      launch(); launch();
      launcher = setInterval(() => {
        if (Date.now() > end) { clearInterval(launcher); launcher = null; return; }
        launch();
        if (Math.random() < 0.5) launch();
      }, 420);
      start();
    },
    stopFireworks() {
      clearInterval(launcher);
      launcher = null;
    },
    confetti() {
      for (let i = 0; i < 180; i++) {
        const fromLeft = i % 2 === 0;
        parts.push({
          x: fromLeft ? -10 : innerWidth + 10, y: innerHeight * rnd(0.55, 0.85),
          vx: (fromLeft ? 1 : -1) * rnd(6, 15), vy: rnd(-16, -8), g: 0.28, drag: 0.985,
          s: rnd(7, 12), c: color(), life: rnd(110, 170), rot: rnd(0, 6), vr: rnd(-0.3, 0.3), kind: 'rect',
        });
      }
      this.burst(innerWidth / 2, innerHeight * 0.45, 60);
    },
  };
})();

// ------------------------------------------------------------ الأحداث
el.tap.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  el.tap.classList.add('pressed');
  increment(e.clientX, e.clientY);
});
const release = () => el.tap.classList.remove('pressed');
el.tap.addEventListener('pointerup', release);
el.tap.addEventListener('pointerleave', release);
el.tap.addEventListener('pointercancel', release);
el.tap.addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  if (el.sheet.classList.contains('open')) return;
  const t = e.target;
  if (t !== el.tap && t.closest?.('button, input, textarea, select, a, label')) return; // زر آخر يتصرّف كعادته
  if ($('victory').classList.contains('open')) {
    if (e.code === 'Escape') closeVictory();
    return;
  }
  if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
    e.preventDefault();
    const r = el.tap.getBoundingClientRect();
    el.tap.classList.add('pressed');
    increment(r.left + r.width / 2, r.top + r.height / 2);
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
});
addEventListener('keyup', release);
el.undo.addEventListener('click', undo);
$('vClose').addEventListener('click', closeVictory);
$('victory').addEventListener('click', (e) => { if (e.target.id === 'victory') closeVictory(); });

// الإعدادات
function openSheet() {
  el.wordInput.value = settings.word;
  el.startInput.value = settings.startGoal;
  el.hapticInput.checked = settings.haptic;
  el.soundInput.checked = settings.sound;
  pickedTheme = settings.theme;
  $('hapticNote').textContent = hapticNote();
  resetRestore();
  el.sheet.classList.add('open');
  el.backdrop.classList.add('open');
  el.sheet.setAttribute('aria-hidden', 'false');
}
let pickedTheme = settings.theme;
// معاينة فورية عند اختيار خلفية
$('themes').addEventListener('click', (e) => {
  const b = e.target.closest('.theme');
  if (!b) return;
  pickedTheme = b.dataset.theme;
  applyTheme(pickedTheme);
});
function closeSheet() {
  applyTheme(settings.theme); // إلغاء المعاينة إن لم تُحفظ
  el.sheet.classList.remove('open');
  el.backdrop.classList.remove('open');
  el.sheet.setAttribute('aria-hidden', 'true');
}
$('openSettings').addEventListener('click', openSheet);
$('closeSettings').addEventListener('click', () => closeSheet());
el.backdrop.addEventListener('click', closeSheet);
addEventListener('keydown', (e) => e.key === 'Escape' && closeSheet());

$('saveSettings').addEventListener('click', async () => {
  settings.word = el.wordInput.value.trim() || settings.word;
  settings.startGoal = Math.max(10, parseInt(el.startInput.value, 10) || DEFAULT_START_GOAL);
  settings.haptic = el.hapticInput.checked;
  settings.sound = el.soundInput.checked;
  settings.theme = pickedTheme;
  db.saveSettings({ ...settings });
  // في أول يوم (بلا تاريخ سابق) يُطبَّق هدف البداية الجديد فوراً
  if (!days.some((d) => d.date < today.date && d.count > 0)) {
    today.goal = computeGoal(days, today.date, settings.startGoal).goal;
    flush();
  }
  closeSheet();
  render();
  toast('تم الحفظ ✓');
});

// ------------------------------------------------------------ النسخ الاحتياطي والاستعادة
function buildBackup() {
  flush();
  return {
    app: 'word-counter',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings: { ...settings },
    days: [...days].sort((a, b) => a.date.localeCompare(b.date))
      .map(({ date, count, goal, reason, celebrated }) => ({ date, count, goal, reason, celebrated })),
  };
}
const backupName = () => `word-counter-backup-${dateKey()}.json`;
function backupStatus(msg, kind = '') {
  const s = $('backupStatus');
  s.textContent = msg;
  s.dataset.kind = kind;
}

$('backupFile').addEventListener('click', async () => {
  const text = JSON.stringify(buildBackup(), null, 1);
  try {
    const dl = typeof window.claude?.use === 'function' ? await window.claude.use('downloads') : null;
    if (dl) {
      await dl.save({ filename: backupName(), data: text });
    } else if (db.backend === 'sqlite') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = backupName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } else {
      throw { code: 'unavailable' };
    }
    backupStatus(`تم حفظ النسخة (${days.length} يوم). احتفظ بها خارج Claude.`, 'ok');
  } catch (e) {
    if (e?.code === 'declined') backupStatus('أُلغي الحفظ.');
    else backupStatus('تعذّر حفظ الملف هنا — استعمل «نسخ النص» والصقه في ملاحظاتك.', 'err');
  }
});

$('backupCopy').addEventListener('click', async () => {
  const text = JSON.stringify(buildBackup());
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand?.('copy');
    ta.remove();
    if (!ok) return backupStatus('تعذّر النسخ — المتصفح منع الحافظة.', 'err');
  }
  backupStatus(`نُسخت النسخة الاحتياطية (${days.length} يوم). الصقها في ملاحظاتك أو بريدك.`, 'ok');
});

// --- الاستعادة: نقرأ النص، نتحقق منه، نعرض ملخصاً، ثم ندمج (العدد الأكبر لكل يوم يبقى)
let parsedBackup = null;
const isDay = (d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(Number(d.count)) && Number(d.count) >= 0;
function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { error: 'هذا النص ليس نسخة احتياطية صالحة (JSON غير صحيح).' }; }
  if (!data || data.app !== 'word-counter' || !Array.isArray(data.days)) return { error: 'هذا الملف ليس نسخة احتياطية من عدّاد الكلمة.' };
  const clean = data.days.filter(isDay).map((d) => ({
    date: d.date,
    count: Math.floor(Number(d.count)),
    goal: Math.max(0, Math.floor(Number(d.goal) || 0)),
    reason: typeof d.reason === 'string' ? d.reason.slice(0, 300) : '',
    celebrated: Array.isArray(d.celebrated) ? d.celebrated.filter((x) => typeof x === 'string').slice(0, 20) : [],
  }));
  if (!clean.length) return { error: 'النسخة لا تحتوي على أي يوم.' };
  const s = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const settingsIn = {};
  if (typeof s.word === 'string' && s.word.trim()) settingsIn.word = s.word.trim().slice(0, 40);
  if (Number.isFinite(Number(s.startGoal))) settingsIn.startGoal = Math.max(10, Math.floor(Number(s.startGoal)));
  if (typeof s.haptic === 'boolean') settingsIn.haptic = s.haptic;
  if (typeof s.sound === 'boolean') settingsIn.sound = s.sound;
  if (THEMES.includes(s.theme)) settingsIn.theme = s.theme;
  return { days: clean, settings: settingsIn };
}
function showRestore(text) {
  const sum = $('restoreSummary');
  parsedBackup = null;
  $('restoreDo').disabled = true;
  if (!text.trim()) { sum.textContent = ''; sum.dataset.kind = ''; return; }
  const r = parseBackup(text);
  if (r.error) { sum.textContent = r.error; sum.dataset.kind = 'err'; return; }
  parsedBackup = r;
  const dates = r.days.map((d) => d.date).sort();
  const total = r.days.reduce((a, d) => a + d.count, 0);
  sum.textContent = `${r.days.length} يوم، من ${dates[0]} إلى ${dates.at(-1)} — المجموع ${fmt.format(total)}. الدمج يحتفظ بالعدد الأكبر لكل يوم، فلن يضيع شيء.`;
  sum.dataset.kind = 'ok';
  $('restoreDo').disabled = false;
}
function resetRestore() {
  $('restorePanel').hidden = true;
  $('restoreText').value = '';
  $('restoreFile').value = '';
  $('restoreFileName').textContent = 'اختر ملف النسخة';
  showRestore('');
  backupStatus('');
}
$('restoreOpen').addEventListener('click', () => {
  $('restorePanel').hidden = !$('restorePanel').hidden;
});
$('restoreText').addEventListener('input', (e) => showRestore(e.target.value));
$('restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  $('restoreFileName').textContent = f ? f.name : 'اختر ملف النسخة';
  if (!f) return;
  if (f.size > 20_000_000) return showRestore('{}');
  const text = await f.text();
  $('restoreText').value = text.length > 20000 ? '' : text;
  showRestore(text);
});
$('restoreDo').addEventListener('click', async () => {
  if (!parsedBackup) return;
  const btn = $('restoreDo');
  btn.disabled = true;
  btn.textContent = 'جارٍ الاستعادة…';
  try {
    flush();
    const byDate = new Map(days.map((d) => [d.date, d]));
    const changed = [];
    for (const d of parsedBackup.days) {
      const cur = byDate.get(d.date);
      if (!cur || d.count > cur.count) {
        const merged = cur ? { ...cur, count: d.count, goal: cur.goal || d.goal } : d;
        changed.push(merged);
      }
    }
    await db.importAll(changed, parsedBackup.settings);
    Object.assign(settings, parsedBackup.settings);
    days = [];
    today = null;
    await load();
    resetRestore();
    backupStatus(`تمت الاستعادة: ${changed.length} يوم أُضيف أو حُدّث.`, 'ok');
    toast('تمت استعادة البيانات ✓');
  } catch {
    backupStatus('تعذّرت الاستعادة — لم يتغيّر شيء. تحقّق من الاتصال وأعد المحاولة.', 'err');
  } finally {
    btn.textContent = 'استعادة البيانات';
    btn.disabled = !parsedBackup;
  }
});

// المسح يحتاج ضغطتين (نافذة confirm ممنوعة داخل Claude)
const DEFAULTS = { ...settings };
let resetArmed = null;
$('resetAll').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (!resetArmed) {
    btn.textContent = 'اضغط مرة أخرى لتأكيد المسح';
    btn.classList.add('armed');
    resetArmed = setTimeout(() => {
      resetArmed = null;
      btn.textContent = 'مسح كل البيانات';
      btn.classList.remove('armed');
    }, 4000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = null;
  btn.textContent = 'مسح كل البيانات';
  btn.classList.remove('armed');
  clearTimeout(saveTimer);
  try {
    await db.clearAll();
    Object.assign(settings, DEFAULTS);
    days = [];
    today = null;
    closeSheet();
    await load();
    toast('تم مسح كل البيانات');
  } catch {
    toast('تعذّر الاتصال بقاعدة البيانات — لم يُمسح شيء');
  }
});

db.onStatus = (ok) =>
  toast(ok ? 'تم الحفظ في قاعدة البيانات ✓' : 'تعذّر الحفظ الآن — محفوظ مؤقتاً وسيُرسل تلقائياً');
if (db.backend === 'claude') {
  $('storageHint').textContent = 'بياناتك محفوظة في حسابك على Claude، في مساحة خاصة بك وحدك — تبقى بعد الإغلاق وعلى كل أجهزتك.';
}
load();

// العمل بدون إنترنت: فقط مع الخادم المحلي (Claude لا يسمح بـ service worker)
if (db.backend === 'sqlite' && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
