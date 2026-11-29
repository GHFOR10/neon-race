/* مسابقه نئونی — منطق خالص بازی (بدون وابستگی به DOM، قابل تست در Node) */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NeonLogic = api; }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  var FA_SEP = '٬'; // جداکنندهٔ هزارگان فارسی

  var BEST_KEY = 'neon-race-best-v1';

  /* ---------- اعداد فارسی ---------- */

  function toFa(input) {
    if (input === null || input === undefined) { return ''; }
    var s = String(input);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch >= '0' && ch <= '9') { out += FA_DIGITS[ch.charCodeAt(0) - 48]; }
      else { out += ch; }
    }
    return out;
  }

  function groupThousands(value) {
    var n = Number(value);
    if (!isFinite(n)) { n = 0; }
    n = Math.max(0, Math.floor(n));
    var s = String(n);
    var out = '';
    var count = 0;
    for (var i = s.length - 1; i >= 0; i--) {
      out = s.charAt(i) + out;
      count++;
      if (count % 3 === 0 && i > 0) { out = FA_SEP + out; }
    }
    return out;
  }

  /* عدد کامل فارسی با جداکنندهٔ هزارگان */
  function toFaNumber(value) {
    return toFa(groupThousands(value));
  }

  /* ---------- ریاضیات کمکی ---------- */

  function clamp(v, lo, hi) {
    if (v < lo) { return lo; }
    if (v > hi) { return hi; }
    return v;
  }

  function clampLane(lane) { return clamp(Math.round(lane), 0, 2); }

  function laneX(lane, laneWidth) {
    return (clampLane(lane) - 1) * laneWidth;
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  /* اختلاف جعبه‌ها روی محور x و z */
  function boxesOverlap(a, b) {
    return Math.abs(a.x - b.x) < (a.hw + b.hw) &&
           Math.abs(a.z - b.z) < (a.hd + b.hd);
  }

  /* ---------- تنظیم سختی ---------- */

  function speedAt(elapsed, base, max, ramp) {
    return Math.min(max, base + Math.max(0, elapsed) * ramp);
  }

  function speedToKmh(speed) {
    return Math.round(speed * 2.4);
  }

  function spawnInterval(speed) {
    return clamp(1.45 - (speed - 44) / 150, 0.52, 1.9);
  }

  function coinInterval(speed) {
    return clamp(1.9 - (speed - 44) / 320, 1.0, 2.4);
  }

  function scoreFrom(distance, coins) {
    var d = isFinite(distance) ? Math.max(0, distance) : 0;
    var c = isFinite(coins) ? Math.max(0, coins) : 0;
    return Math.floor(d * 0.75 + c * 25);
  }

  /* لاین تصادفی که با لاین‌های اشغال‌شده تداخل نداشته باشد */
  function pickFreeLane(taken, rnd) {
    var random = typeof rnd === 'function' ? rnd : Math.random;
    var free = [];
    for (var i = 0; i < 3; i++) {
      if (!taken || taken.indexOf(i) === -1) { free.push(i); }
    }
    if (!free.length) { return -1; }
    return free[Math.floor(random() * free.length) % free.length];
  }

  /* ---------- بهترین امتیاز ---------- */

  function readBest(storage, key) {
    try {
      var raw = storage.getItem(key || BEST_KEY);
      var v = parseInt(raw, 10);
      return isFinite(v) && v > 0 ? v : 0;
    } catch (e) { return 0; }
  }

  function writeBest(storage, key, score) {
    var current = readBest(storage, key);
    var next = Math.floor(isFinite(score) ? score : 0);
    try {
      if (next > current) {
        storage.setItem(key || BEST_KEY, String(next));
        return next;
      }
    } catch (e) { /* حافظه در دسترس نیست */ }
    return current;
  }

  return {
    FA_DIGITS: FA_DIGITS,
    FA_SEP: FA_SEP,
    BEST_KEY: BEST_KEY,
    toFa: toFa,
    groupThousands: groupThousands,
    toFaNumber: toFaNumber,
    clamp: clamp,
    clampLane: clampLane,
    laneX: laneX,
    lerp: lerp,
    boxesOverlap: boxesOverlap,
    speedAt: speedAt,
    speedToKmh: speedToKmh,
    spawnInterval: spawnInterval,
    coinInterval: coinInterval,
    scoreFrom: scoreFrom,
    pickFreeLane: pickFreeLane,
    readBest: readBest,
    writeBest: writeBest
  };
}));
