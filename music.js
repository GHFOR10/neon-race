/* موسیقی پس‌زمینهٔ بازی — آهنگ انتخابی GM، پخش مداوم و لوپ */
(function () {
  'use strict';
  var music = new Audio('music.mp3');
  music.loop = true;
  music.preload = 'auto';
  music.volume = 0.85;
  var started = false;

  function soundIsOn() {
    try {
      var d = window.NeonRaceDebug;
      if (d && d.audio && typeof d.audio.isOn === 'function') return d.audio.isOn();
    } catch (e) {}
    return true;
  }
  function tryPlay() {
    if (!soundIsOn()) return;
    var p = music.play();
    if (p && p.catch) p.catch(function () {});
    started = true;
  }
  function sync() {
    if (soundIsOn()) { if (started) tryPlay(); }
    else music.pause();
  }
  // مرورگر اجازهٔ پخش خودکار نمی‌دهد؛ با اولین لمس/کلیک شروع می‌شود و مدام لوپ می‌شود
  ['pointerdown', 'touchstart', 'click', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function () { tryPlay(); }, { passive: true });
  });
  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('btn-sound');
    if (btn) btn.addEventListener('click', function () { setTimeout(sync, 30); });
    ['btn-start', 'btn-again'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () { tryPlay(); });
    });
  });
  window.NeonMusic = music;
})();
