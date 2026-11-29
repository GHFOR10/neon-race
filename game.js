/* مسابقه نئونی — موتور بازی بر پایهٔ Three.js (نسخهٔ UMD، فایل محلی) */
(function () {
  'use strict';

  var L = window.NeonLogic;
  var THREE = window.THREE;

  var $ = function (id) { return document.getElementById(id); };

  var CFG = {
    laneWidth: 2.35,
    roadHalf: 5.4,
    fogNear: 26,
    fogFar: 190,
    baseSpeed: 44,
    maxSpeed: 142,
    speedRamp: 0.66,
    spawnZ: -185,
    killZ: 16,
    playerHalfW: 0.78,
    playerHalfD: 1.5,
    menuSpeed: 24
  };

  var NEON = [0x22e6ff, 0xff2fd0, 0x9a5cff, 0x4dff9e, 0xffd85e, 0xff6b3d];
  var BUILDING_COUNT = 32;
  var DASH_GAP = 6.5;
  var DASH_COUNT = 40;

  /* ------------------------------------------------------------------ */
  /* DOM                                                                 */
  /* ------------------------------------------------------------------ */
  var canvas = $('scene');
  var screens = { loading: $('loading'), start: $('start'), over: $('over') };
  var hud = $('hud');
  var controls = $('controls');
  var flash = $('flash');

  var hudScore = $('hud-score');
  var hudCoins = $('hud-coins');
  var hudSpeed = $('hud-speed');

  var loadFill = $('load-fill');
  var loadText = $('load-text');

  var startBest = $('start-best');
  var overScore = $('over-score');
  var overCoins = $('over-coins');
  var overDist = $('over-dist');
  var overBest = $('over-best');
  var newRecord = $('new-record');

  /* ------------------------------------------------------------------ */
  /* حافظهٔ بهترین امتیاز                                               */
  /* ------------------------------------------------------------------ */
  function pickStorage() {
    try {
      var ls = window.localStorage;
      ls.setItem('__nr_test__', '1');
      ls.removeItem('__nr_test__');
      return ls;
    } catch (e) {
      var mem = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; }
      };
    }
  }
  var STORE = pickStorage();

  /* ------------------------------------------------------------------ */
  /* صدا — کاملاً با Web Audio API ساخته می‌شود (بدون فایل صوتی خارجی)   */
  /* ------------------------------------------------------------------ */
  var AudioCtor = window.AudioContext || window.webkitAudioContext || null;
  var actx = null;
  var masterGain = null;
  var noiseBuf = null;
  var soundOn = true;          /* وضعیت دکمهٔ صدا */
  var audioUnlocked = false;   /* فقط بعد از لمس دکمهٔ «شروع بازی» روشن می‌شود */
  var soundBtn = null;
  var sfxCount = { lane: 0, coin: 0, crash: 0, start: 0, toggle: 0 };

  function initAudio() {
    if (actx || !AudioCtor) { return actx; }
    try {
      actx = new AudioCtor();
      masterGain = actx.createGain();
      masterGain.gain.value = soundOn ? 0.55 : 0;
      masterGain.connect(actx.destination);
    } catch (e) {
      actx = null;
      masterGain = null;
    }
    return actx;
  }

  function unlockAudio() {
    var ctx = initAudio();
    if (!ctx) { return false; }
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try { ctx.resume(); } catch (e) { /* بی‌صدا */ }
    }
    audioUnlocked = true;
    applySoundState();
    return true;
  }

  function canPlay() {
    return !!(soundOn && audioUnlocked && actx && actx.state !== 'closed');
  }

  function applySoundState() {
    if (masterGain && actx) {
      var t = actx.currentTime;
      var target = soundOn ? 0.55 : 0;
      try {
        masterGain.gain.cancelScheduledValues(t);
        masterGain.gain.setValueAtTime(masterGain.gain.value, t);
        masterGain.gain.linearRampToValueAtTime(target, t + 0.05);
      } catch (e) {
        masterGain.gain.value = target;
      }
    }
    if (!soundBtn) { soundBtn = $('btn-sound'); }
    if (soundBtn) {
      soundBtn.textContent = soundOn ? 'صدا: روشن' : 'صدا: خاموش';
      if (typeof soundBtn.setAttribute === 'function') {
        soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
      }
      if (soundBtn.classList) { soundBtn.classList.toggle('off', !soundOn); }
    }
  }

  function audioNow() {
    return actx ? actx.currentTime : 0;
  }

  /* یک نُت کوتاه با پوشش حمله/افت سریع */
  function pulse(freq, freq2, dur, peak, type, when) {
    var t0 = audioNow() + (when || 0);
    var osc = actx.createOscillator();
    var g = actx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freq2 && freq2 !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
    osc.onended = function () {
      try { osc.disconnect(); g.disconnect(); } catch (e) { /* بی‌صدا */ }
    };
  }

  function makeNoise() {
    if (noiseBuf) { return noiseBuf; }
    var len = Math.max(1, Math.floor(actx.sampleRate * 0.6));
    noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) { d[i] = Math.random() * 2 - 1; }
    return noiseBuf;
  }

  /* انفجار نویزی با فیلتر رفت‌وبرگشتی */
  function noiseBurst(dur, f0, f1, peak, q, when, filterType) {
    var t0 = audioNow() + (when || 0);
    var src = actx.createBufferSource();
    src.buffer = makeNoise();
    var filt = actx.createBiquadFilter();
    filt.type = filterType || 'bandpass';
    filt.Q.value = q || 1;
    filt.frequency.setValueAtTime(Math.max(20, f0), t0);
    filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    var g = actx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + Math.min(0.015, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(masterGain);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
    src.onended = function () {
      try { src.disconnect(); filt.disconnect(); g.disconnect(); } catch (e) { /* بی‌صدا */ }
    };
  }

  var Sfx = {
    /* «ووش» کوتاه هنگام عوض کردن لاین */
    lane: function () {
      sfxCount.lane += 1;
      if (!canPlay()) { return; }
      noiseBurst(0.17, 2600, 520, 0.22, 1.2, 0, 'bandpass');
    },
    /* «دینگ» جمع کردن سکه */
    coin: function () {
      sfxCount.coin += 1;
      if (!canPlay()) { return; }
      pulse(1180, 1180, 0.12, 0.22, 'sine', 0);
      pulse(1760, 1760, 0.16, 0.16, 'sine', 0.07);
      pulse(2360, 2360, 0.10, 0.07, 'triangle', 0.12);
    },
    /* برخورد و انفجار کوتاه */
    crash: function () {
      sfxCount.crash += 1;
      if (!canPlay()) { return; }
      noiseBurst(0.42, 1800, 120, 0.5, 0.7, 0, 'lowpass');
      pulse(150, 38, 0.45, 0.4, 'sawtooth', 0);
      pulse(88, 30, 0.30, 0.3, 'square', 0.02);
    },
    /* بوق کوتاه شروع بازی */
    start: function () {
      sfxCount.start += 1;
      if (!canPlay()) { return; }
      pulse(392, 392, 0.14, 0.18, 'square', 0);
      pulse(523, 523, 0.20, 0.16, 'square', 0.13);
    },
    /* تأیید شنیداری روشن شدن صدا */
    toggle: function () {
      sfxCount.toggle += 1;
      if (!canPlay()) { return; }
      pulse(880, 880, 0.08, 0.12, 'sine', 0);
    }
  };

  function toggleSound() {
    soundOn = !soundOn;
    applySoundState();
    if (soundOn) { Sfx.toggle(); }
  }


  /* ------------------------------------------------------------------ */
  /* وضعیت بازی                                                         */
  /* ------------------------------------------------------------------ */
  var state = {
    phase: 'loading',      // loading | start | playing | over
    lane: 1,
    speed: CFG.baseSpeed,
    distance: 0,
    coins: 0,
    elapsed: 0,
    best: 0,
    shake: 0,
    lastScore: 0,
    hudTimer: 0
  };

  /* ------------------------------------------------------------------ */
  /* سه‌بعدی                                                             */
  /* ------------------------------------------------------------------ */
  var renderer = null;
  var scene = null;
  var camera = null;
  var player = null;

  var buildings = [];
  var dashes = [];
  var obstacles = [];
  var playerParts = null;
  var coinList = [];
  var bursts = [];

  var carPool = [];
  var coinPool = [];
  var carPoolIndex = 0;

  var speedLines = null;
  var speedLineData = [];
  var dust = null;
  var dustData = [];

  var buildingMats = [];
  var stripMats = [];
  var glowCache = {};
  var coinGeo = null;
  var coinMat = null;
  var boxGeo = null;

  var spawnTimer = 0;
  var coinTimer = 0;

  /* ------------------------------------------------------------------ */
  /* بافت‌های تولیدشده با Canvas                                        */
  /* ------------------------------------------------------------------ */
  function glowTexture(color) {
    var key = 'g' + color;
    if (glowCache[key]) { return glowCache[key]; }
    var size = 128;
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var g = c.getContext('2d');
    var hex = '#' + ('000000' + color.toString(16)).slice(-6);
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.25, hex);
    grad.addColorStop(0.6, hex);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 1;
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(c);
    glowCache[key] = tex;
    return tex;
  }

  function makeWindowTexture() {
    var w = 64;
    var h = 128;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var g = c.getContext('2d');
    g.fillStyle = '#07050f';
    g.fillRect(0, 0, w, h);

    var colors = [
      'rgba(255,214,120,',
      'rgba(120,235,255,',
      'rgba(255,130,230,',
      'rgba(160,255,210,'
    ];
    var cols = 5;
    var rows = 11;
    var cw = w / cols;
    var ch = h / rows;
    for (var r = 0; r < rows; r++) {
      for (var col = 0; col < cols; col++) {
        if (Math.random() < 0.44) {
          var cc = colors[Math.floor(Math.random() * colors.length)];
          var alpha = (0.4 + Math.random() * 0.6).toFixed(2);
          g.fillStyle = cc + alpha + ')';
          g.fillRect(Math.floor(col * cw) + 2, Math.floor(r * ch) + 2, Math.max(1, Math.floor(cw) - 4), Math.max(1, Math.floor(ch) - 4));
        }
      }
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  /* ------------------------------------------------------------------ */
  /* ساخت اجزای صحنه                                                    */
  /* ------------------------------------------------------------------ */
  function initRenderer() {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (THREE.SRGBColorSpace && 'outputColorSpace' in renderer) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if (THREE.sRGBEncoding && 'outputEncoding' in renderer) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
  }

  function initScene() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05030d);
    scene.fog = new THREE.Fog(0x08050f, CFG.fogNear, CFG.fogFar);

    camera = new THREE.PerspectiveCamera(68, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 700);
    camera.position.set(0, 3.05, 6.5);
    camera.lookAt(0, 1.0, -17);

    scene.add(new THREE.HemisphereLight(0x9c86ff, 0x160a2a, 1.2));
    var dirLight = new THREE.DirectionalLight(0xbfe9ff, 0.8);
    dirLight.position.set(-6, 15, 8);
    scene.add(dirLight);

    var l1 = new THREE.PointLight(0x22e6ff, 2.4, 26, 2);
    l1.position.set(-3.4, 1.6, 3.2);
    scene.add(l1);
    var l2 = new THREE.PointLight(0xff2fd0, 2.4, 26, 2);
    l2.position.set(3.4, 1.6, 3.2);
    scene.add(l2);

    /* زمین و جاده */
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(460, 760),
      new THREE.MeshBasicMaterial({ color: 0x090614 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.03, -320);
    scene.add(ground);

    var road = new THREE.Mesh(
      new THREE.PlaneGeometry(CFG.roadHalf * 2, 760),
      new THREE.MeshBasicMaterial({ color: 0x171130 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -320);
    scene.add(road);

    /* نوارهای نئون لبهٔ جاده */
    for (var s = -1; s <= 1; s += 2) {
      var color = s < 0 ? 0x22e6ff : 0xff2fd0;
      var strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.16, 760),
        new THREE.MeshBasicMaterial({ color: color })
      );
      strip.position.set(s * (CFG.roadHalf - 0.11), 0.08, -320);
      scene.add(strip);

      var glow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 120),
        new THREE.MeshBasicMaterial({
          map: glowTexture(color),
          transparent: true,
          opacity: 0.32,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(s * (CFG.roadHalf - 0.6), 0.02, -46);
      scene.add(glow);
    }

    /* خط‌چین جداکنندهٔ لاین‌ها */
    boxGeo = new THREE.BoxGeometry(1, 1, 1);
    var dashMat = new THREE.MeshBasicMaterial({ color: 0xd7e6ff, transparent: true, opacity: 0.5 });
    for (var b = -1; b <= 1; b += 2) {
      var bx = b * (CFG.laneWidth / 2);
      for (var i = 0; i < DASH_COUNT; i++) {
        var dash = new THREE.Mesh(boxGeo, dashMat);
        dash.scale.set(0.11, 0.03, 2.3);
        var z = 6 - i * DASH_GAP;
        dash.position.set(bx, 0.03, z);
        scene.add(dash);
        dashes.push({ mesh: dash, z: z });
      }
    }
  }

  function initSky() {
    /* ستاره‌ها */
    var starCount = 700;
    var starPos = new Float32Array(starCount * 3);
    for (var i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 900;
      starPos[i * 3 + 1] = 18 + Math.random() * 210;
      starPos[i * 3 + 2] = -520 + Math.random() * 470;
    }
    var starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    var starMat = new THREE.PointsMaterial({
      color: 0xd8e4ff,
      size: 1.9,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: false
    });
    scene.add(new THREE.Points(starGeo, starMat));

    /* ماه */
    var moonMat = new THREE.MeshBasicMaterial({ color: 0xfff3c6, fog: false });
    var moon = new THREE.Mesh(new THREE.CircleGeometry(13, 40), moonMat);
    moon.position.set(-74, 82, -340);
    scene.add(moon);

    var moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(0xfff0b0),
      color: 0xfff4cc,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    }));
    moonGlow.position.copy(moon.position);
    moonGlow.scale.set(95, 95, 1);
    scene.add(moonGlow);
  }

  function initBuildings() {
    for (var i = 0; i < 3; i++) {
      var tex = makeWindowTexture();
      buildingMats.push(new THREE.MeshBasicMaterial({ map: tex, color: 0x9fd8ff }));
      buildingMats.push(new THREE.MeshBasicMaterial({ map: tex, color: 0xc0a8ff }));
    }
    for (var n = 0; n < NEON.length; n++) {
      stripMats.push(new THREE.MeshBasicMaterial({ color: NEON[n] }));
    }

    for (var k = 0; k < BUILDING_COUNT; k++) {
      var group = new THREE.Group();
      var box = new THREE.Mesh(boxGeo, buildingMats[k % buildingMats.length]);
      var strip = new THREE.Mesh(boxGeo, stripMats[k % stripMats.length]);
      group.add(box);
      group.add(strip);
      scene.add(group);

      var item = { group: group, box: box, strip: strip, x: 0, z: 0, h: 20, side: 1 };
      placeBuilding(item);
      item.z = 30 - Math.random() * 380;
      group.position.set(item.x, 0, item.z);
      buildings.push(item);
    }
  }

  function placeBuilding(item) {
    var side = Math.random() < 0.5 ? -1 : 1;
    var w = 6 + Math.random() * 7;
    var h = 10 + Math.random() * 34;
    var d = 6 + Math.random() * 11;
    var offset = CFG.roadHalf + 5 + Math.random() * 13;

    item.side = side;
    item.h = h;
    item.x = side * (offset + w / 2);

    item.box.scale.set(w, h, d);
    item.box.position.set(0, h / 2, 0);
    item.box.material = buildingMats[Math.floor(Math.random() * buildingMats.length)];

    item.strip.scale.set(0.22, 0.34, d * 0.94);
    item.strip.position.set(-side * (w / 2 + 0.12), h * (0.55 + Math.random() * 0.38), 0);
    item.strip.material = stripMats[Math.floor(Math.random() * stripMats.length)];

    item.group.position.x = item.x;
    item.group.rotation.y = side < 0 ? 0 : Math.PI;
    return item;
  }

  /* ------------------------------------------------------------------ */
  /* ماشین‌ها — سوپراسپرت نئونی نسل جدید                                */
  /* ------------------------------------------------------------------ */
  var carAssets = null;
  var carBoxCache = {};

  function carBoxGeo(w, h, d) {
    var key = w + 'x' + h + 'x' + d;
    if (!carBoxCache[key]) { carBoxCache[key] = new THREE.BoxGeometry(w, h, d); }
    return carBoxCache[key];
  }

  /* نمای کناری بدنه: محور افقی طول و محور عمودی ارتفاع */
  function hullShape() {
    var s = new THREE.Shape();
    s.moveTo(-1.50, 0.24);
    s.lineTo(-0.70, 0.22);
    s.lineTo(0.70, 0.22);
    s.lineTo(1.40, 0.28);
    s.lineTo(1.62, 0.42);
    s.lineTo(1.56, 0.70);
    s.lineTo(1.28, 0.80);
    s.lineTo(0.94, 0.90);
    s.lineTo(0.30, 0.88);
    s.lineTo(-0.22, 0.64);
    s.lineTo(-0.70, 0.58);
    s.lineTo(-1.36, 0.52);
    s.lineTo(-1.62, 0.28);
    s.closePath();
    return s;
  }

  /* بدنهٔ سه‌بعدی: اکسترود پروفیل + باریک‌شدن و گنبدی‌شدن */
  function buildHullGeometry() {
    var geo = new THREE.ExtrudeGeometry(hullShape(), {
      depth: 1.28,
      bevelEnabled: true,
      bevelThickness: 0.17,
      bevelSize: 0.07,
      bevelSegments: 3,
      curveSegments: 4,
      steps: 1
    });

    var midW = 0.64;                 /* مرکز محور عرض پیش از چرخش */
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      /* فرم قطره‌ای: دماغهٔ باریک و انتهای پهن */
      var front = Math.max(0, -x - 0.25) / 1.40;
      var rear = Math.max(0, x - 0.55) / 1.15;
      var wf = 1 - 0.30 * front * front - 0.16 * rear * rear;
      z = midW + (z - midW) * wf;

      /* خمیدگی سقف و کاپوت */
      var p = Math.min(1, Math.abs(z - midW) / (midW + 0.17));
      var k = Math.max(0, Math.min(1, (y - 0.32) / 0.46));
      y -= 0.15 * p * p * k;

      pos.setXYZ(i, x, y, z);
    }

    geo.rotateY(-Math.PI / 2);
    geo.translate(midW, 0, 0);
    geo.computeVertexNormals();
    return geo;
  }

  /* هندسه‌های مشترک همهٔ ماشین‌ها (یک‌بار ساخته می‌شوند) */
  function buildCarAssets() {
    var tire = new THREE.CylinderGeometry(0.30, 0.30, 0.28, 20, 1);
    tire.rotateZ(Math.PI / 2);

    var rim = new THREE.CylinderGeometry(0.20, 0.20, 0.295, 16, 1);
    rim.rotateZ(Math.PI / 2);

    var hub = new THREE.CylinderGeometry(0.065, 0.065, 0.31, 8, 1);
    hub.rotateZ(Math.PI / 2);

    var ring = new THREE.TorusGeometry(0.212, 0.025, 6, 20);
    ring.rotateY(Math.PI / 2);

    var arch = new THREE.TorusGeometry(0.345, 0.048, 6, 16, Math.PI);
    arch.rotateY(Math.PI / 2);

    var canopy = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);

    var under = new THREE.PlaneGeometry(2.8, 4.8);
    under.rotateX(-Math.PI / 2);

    var beam = new THREE.PlaneGeometry(0.95, 6.2);
    beam.rotateX(-Math.PI / 2);

    var exhaust = new THREE.CylinderGeometry(0.062, 0.062, 0.16, 10, 1);
    exhaust.rotateX(Math.PI / 2);

    carAssets = {
      hull: buildHullGeometry(),
      tire: tire, rim: rim, hub: hub, ring: ring, arch: arch,
      canopy: canopy, under: under, beam: beam, exhaust: exhaust
    };
    return carAssets;
  }

  function glowSprite(color, opacity) {
    return new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(color),
      color: color,
      transparent: true,
      opacity: opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
  }

  function buildCar(bodyColor, neon, isPlayer) {
    var A = carAssets || buildCarAssets();
    var group = new THREE.Group();
    var wheels = [];
    var flames = [];
    var beams = [];

    var paint = new THREE.MeshPhongMaterial({
      color: bodyColor,
      shininess: 145,
      specular: 0xe2f4ff,
      emissive: new THREE.Color(neon).multiplyScalar(isPlayer ? 0.10 : 0.17)
    });
    var carbon = new THREE.MeshPhongMaterial({
      color: 0x0a0c15, shininess: 60, specular: 0x44597f
    });
    var glass = new THREE.MeshPhongMaterial({
      color: 0x061024, shininess: 240, specular: 0xd8f2ff,
      emissive: 0x0a1c33, transparent: true, opacity: 0.93
    });
    var metal = new THREE.MeshPhongMaterial({
      color: 0xb2c9ea, shininess: 220, specular: 0xffffff
    });
    var rubber = new THREE.MeshPhongMaterial({
      color: 0x08080f, shininess: 16, specular: 0x1c2140
    });
    var neonMat = new THREE.MeshBasicMaterial({ color: neon });
    var headMat = new THREE.MeshBasicMaterial({ color: 0xecfeff });
    var tailColor = isPlayer ? 0xff2f6a : 0xff2fd0;
    var tailMat = new THREE.MeshBasicMaterial({ color: tailColor });

    function add(mesh, x, y, z) {
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    }
    function box(w, h, d, mat, x, y, z) {
      return add(new THREE.Mesh(carBoxGeo(w, h, d), mat), x, y, z);
    }

    /* --- بدنهٔ اصلی و کابین --- */
    add(new THREE.Mesh(A.hull, paint), 0, 0, 0);

    var canopy = new THREE.Mesh(A.canopy, glass);
    canopy.scale.set(0.58, 0.35, 1.02);
    add(canopy, 0, 0.80, 0.28);

    /* --- بال عقب فعال --- */
    box(0.075, 0.44, 0.11, carbon, -0.46, 0.85, 1.32);
    box(0.075, 0.44, 0.11, carbon, 0.46, 0.85, 1.32);
    box(1.32, 0.06, 0.44, carbon, 0, 1.10, 1.36);
    box(1.24, 0.028, 0.05, neonMat, 0, 1.138, 1.15);

    /* --- اسپلیتر جلو و دیفیوزر عقب --- */
    box(1.54, 0.07, 0.44, carbon, 0, 0.17, -1.30);
    box(1.40, 0.028, 0.06, neonMat, 0, 0.212, -1.48);
    box(1.26, 0.14, 0.38, carbon, 0, 0.19, 1.40);
    box(1.10, 0.022, 0.05, neonMat, 0, 0.115, 1.58);

    /* --- دامن کناری نئونی (خط نور روی پهلو) --- */
    box(0.045, 0.07, 1.74, neonMat, -0.828, 0.30, 0.02);
    box(0.045, 0.07, 1.74, neonMat, 0.828, 0.30, 0.02);
    box(0.10, 0.13, 1.45, carbon, -0.735, 0.235, 0.02);
    box(0.10, 0.13, 1.45, carbon, 0.735, 0.235, 0.02);

    /* --- چرخ‌ها با رینگ نئونی و قوس چرخ --- */
    var wx = 0.76;
    var wz = 1.06;
    for (var wi = 0; wi < 4; wi++) {
      var sx = wi % 2 === 0 ? -1 : 1;
      var sz = wi < 2 ? -1 : 1;

      var pivot = new THREE.Group();
      var spin = new THREE.Group();
      spin.add(new THREE.Mesh(A.tire, rubber));
      spin.add(new THREE.Mesh(A.rim, metal));
      spin.add(new THREE.Mesh(A.hub, metal));
      var ring = new THREE.Mesh(A.ring, neonMat);
      ring.position.x = sx * 0.155;
      spin.add(ring);
      pivot.add(spin);
      pivot.userData.spin = spin;
      pivot.position.set(sx * wx, 0.30, sz * wz);
      group.add(pivot);
      wheels.push(pivot);

      var arch = new THREE.Mesh(A.arch, carbon);
      arch.position.set(sx * (wx + 0.02), 0.30, sz * wz);
      group.add(arch);
    }

    /* --- چراغ‌های باریک LED --- */
    for (var s = -1; s <= 1; s += 2) {
      var head = box(0.34, 0.05, 0.09, headMat, s * 0.36, 0.455, -1.515);
      head.rotation.x = -0.74;
      head.rotation.y = s * 0.22;
      head.rotation.z = s * -0.05;

      var headGlow = glowSprite(0xbff4ff, 0.55);
      headGlow.position.set(s * 0.40, 0.44, -1.62);
      headGlow.scale.set(1.0, 0.7, 1);
      group.add(headGlow);
    }

    /* --- امضای نور عقب: نوار یک‌تکه + دو تیغهٔ عمودی --- */
    box(1.28, 0.055, 0.10, tailMat, 0, 0.425, 1.665);
    for (var tv = -1; tv <= 1; tv += 2) {
      box(0.36, 0.06, 0.10, tailMat, tv * 0.36, 0.60, 1.628);
      box(0.035, 0.20, 0.07, tailMat, tv * 0.545, 0.525, 1.660);
    }

    var tailGlow = glowSprite(tailColor, 0.55);
    tailGlow.position.set(0, 0.585, 1.78);
    tailGlow.scale.set(2.6, 1.1, 1);
    group.add(tailGlow);

    /* --- اگزوزها --- */
    for (var e = -1; e <= 1; e += 2) {
      var pipe = new THREE.Mesh(A.exhaust, metal);
      pipe.position.set(e * 0.30, 0.315, 1.60);
      group.add(pipe);

      var flame = glowSprite(0x7ee8ff, 0.4);
      flame.position.set(e * 0.30, 0.315, 1.72);
      flame.scale.set(0.45, 0.45, 1);
      group.add(flame);
      flames.push(flame);
    }

    /* ================= جزئیات مدرن بدنه ================= */

    /* ۱) امضای نور روز روی نوک کاپوت (دو نوار باریک) */
    box(0.86, 0.020, 0.055, neonMat, 0, 0.503, -1.450);
    box(0.54, 0.012, 0.030, headMat, 0, 0.512, -1.462);

    /* ۲) دریچه‌های کاپوت با شیار نورانی */
    for (var hv = -1; hv <= 1; hv += 2) {
      box(0.28, 0.026, 0.22, carbon, hv * 0.30, 0.574, -1.080);
      box(0.22, 0.012, 0.10, neonMat, hv * 0.30, 0.588, -1.080);
    }

    /* ۳) تیغهٔ کناری (سایدبلید) با خط نئونی */
    for (var sb = -1; sb <= 1; sb += 2) {
      box(0.16, 0.19, 0.52, carbon, sb * 0.790, 0.500, 0.400);
      box(0.020, 0.045, 0.42, neonMat, sb * 0.876, 0.530, 0.400);
    }

    /* ۴) بال عقب: تیغه‌های کناری + لبهٔ نئونی */
    for (var we = -1; we <= 1; we += 2) {
      box(0.032, 0.205, 0.45, carbon, we * 0.655, 1.130, 1.360);
      box(0.016, 0.150, 0.030, neonMat, we * 0.678, 1.130, 1.145);
    }

    /* ۵) دیفیوزر عقب با پره‌های عمودی */
    for (var df = -2; df <= 2; df++) {
      box(0.026, 0.22, 0.36, carbon, df * 0.235, 0.170, 1.420);
    }

    /* ۶) لبهٔ نئونی دور قوس چرخ‌ها */
    if (!A.archGlow) {
      A.archGlow = new THREE.TorusGeometry(0.392, 0.015, 6, 20, Math.PI);
      A.archGlow.rotateY(Math.PI / 2);
    }
    for (var wg = -1; wg <= 1; wg += 2) {
      for (var wz = -1; wz <= 1; wz += 2) {
        add(new THREE.Mesh(A.archGlow, neonMat),
            wg * (0.76 + 0.05), 0.30, wz * 1.06);
      }
    }

    /* ۷) بالهٔ کوسه‌ای روی درپوش موتور */
    box(0.055, 0.13, 0.24, carbon, 0, 1.030, 1.080);
    box(0.014, 0.10, 0.020, neonMat, 0, 1.048, 0.975);

    /* --- نور زیر ماشین --- */
    var glow = new THREE.Mesh(A.under, new THREE.MeshBasicMaterial({
      map: glowTexture(neon),
      color: neon,
      transparent: true,
      opacity: isPlayer ? 0.9 : 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
    glow.position.y = 0.045;
    group.add(glow);

    /* --- افکت‌های مخصوص ماشین بازیکن --- */
    if (isPlayer) {
      box(0.15, 0.07, 0.13, carbon, -0.85, 0.70, -0.60);
      box(0.15, 0.07, 0.13, carbon, 0.85, 0.70, -0.60);

      for (var b = -1; b <= 1; b += 2) {
        var beam = new THREE.Mesh(A.beam, new THREE.MeshBasicMaterial({
          map: glowTexture(0xbff4ff),
          color: 0xbff4ff,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        }));
        beam.position.set(b * 0.45, 0.07, -4.4);
        group.add(beam);
        beams.push(beam);
      }
    }

    var parts = { wheels: wheels, flames: flames, beams: beams, tailGlow: tailGlow };
    group.userData.parts = parts;

    return { group: group, glow: glow, parts: parts };
  }

  /* چرخش چرخ‌ها و فرمان جلو */
  function animateCar(parts, dz, steer) {
    if (!parts) { return; }
    for (var i = 0; i < parts.wheels.length; i++) {
      var w = parts.wheels[i];
      if (w.userData.spin) { w.userData.spin.rotation.x -= dz * 0.85; }
      if (i < 2) { w.rotation.y = steer * 0.55; }
    }
  }

  function initPlayer() {
    var car = buildCar(0x101c46, 0x22e6ff, true);
    player = car.group;
    playerParts = car.parts;
    player.position.set(0, 0, 0);
    scene.add(player);
  }

  function acquireCar() {
    var car = carPool.pop();
    if (!car) {
      var color = NEON[carPoolIndex % NEON.length];
      var bodyColors = [0x2a1038, 0x10203f, 0x3a1020, 0x1b2f1a, 0x33204a, 0x0f2a38];
      car = buildCar(bodyColors[carPoolIndex % bodyColors.length], color, false);
      carPoolIndex++;
      scene.add(car.group);
    }
    car.group.visible = true;
    return car;
  }

  function releaseCar(entry) {
    entry.group.visible = false;
    entry.group.position.set(0, -60, 0);
    carPool.push({ group: entry.group, glow: entry.glow });
  }

  /* ------------------------------------------------------------------ */
  /* سکه‌ها                                                              */
  /* ------------------------------------------------------------------ */
  function buildCoin() {
    var group = new THREE.Group();
    var coin = new THREE.Mesh(coinGeo, coinMat);
    group.add(coin);

    var halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(0xffd85e),
      color: 0xffeaa8,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
    halo.scale.set(2.2, 2.2, 1);
    group.add(halo);

    return group;
  }

  function acquireCoin() {
    var g = coinPool.pop();
    if (!g) {
      g = buildCoin();
      scene.add(g);
    }
    g.visible = true;
    return g;
  }

  function releaseCoin(entry) {
    entry.group.visible = false;
    entry.group.position.set(0, -60, 0);
    coinPool.push(entry.group);
  }

  /* ------------------------------------------------------------------ */
  /* افکت‌ها: خط سرعت، ذرات نور، جرقهٔ سکه                            */
  /* ------------------------------------------------------------------ */
  function initSpeedLines() {
    var count = 88;
    var positions = new Float32Array(count * 6);
    speedLineData = [];
    for (var i = 0; i < count; i++) {
      var side = Math.random() < 0.5 ? -1 : 1;
      speedLineData.push({
        x: side * (3.6 + Math.random() * 12),
        y: 0.4 + Math.random() * 7.5,
        z: -215 + Math.random() * 225,
        len: 4 + Math.random() * 10
      });
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    var mat = new THREE.LineBasicMaterial({
      color: 0x9ff6ff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    speedLines = new THREE.LineSegments(geo, mat);
    speedLines.frustumCulled = false;
    scene.add(speedLines);
    writeSpeedLines();
  }

  function writeSpeedLines() {
    if (!speedLines) { return; }
    var attr = speedLines.geometry.attributes.position;
    var arr = attr.array;
    for (var i = 0; i < speedLineData.length; i++) {
      var d = speedLineData[i];
      var o = i * 6;
      arr[o] = d.x;
      arr[o + 1] = d.y;
      arr[o + 2] = d.z;
      arr[o + 3] = d.x;
      arr[o + 4] = d.y;
      arr[o + 5] = d.z + d.len;
    }
    attr.needsUpdate = true;
  }

  function initDust() {
    var count = 220;
    var positions = new Float32Array(count * 3);
    dustData = [];
    for (var i = 0; i < count; i++) {
      dustData.push({
        x: (Math.random() - 0.5) * 36,
        y: 0.2 + Math.random() * 7,
        z: -215 + Math.random() * 230
      });
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    var mat = new THREE.PointsMaterial({
      color: 0xbfe9ff,
      size: 0.3,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    dust = new THREE.Points(geo, mat);
    dust.frustumCulled = false;
    scene.add(dust);
    writeDust();
  }

  function writeDust() {
    if (!dust) { return; }
    var attr = dust.geometry.attributes.position;
    var arr = attr.array;
    for (var i = 0; i < dustData.length; i++) {
      arr[i * 3] = dustData[i].x;
      arr[i * 3 + 1] = dustData[i].y;
      arr[i * 3 + 2] = dustData[i].z;
    }
    attr.needsUpdate = true;
  }

  function spawnBurst(x, y, z, color) {
    var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(color),
      color: color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
    sprite.position.set(x, y, z);
    sprite.scale.set(1.6, 1.6, 1);
    scene.add(sprite);
    bursts.push({ sprite: sprite, life: 0, max: 0.42, x: x, z: z });
  }

  function updateBursts(dt, dz) {
    for (var i = bursts.length - 1; i >= 0; i--) {
      var b = bursts[i];
      b.life += dt;
      var t = Math.min(1, b.life / b.max);
      var s = 1.6 + t * 4.2;
      b.sprite.scale.set(s, s, 1);
      b.sprite.material.opacity = 1 - t;
      b.sprite.position.z += dz;
      if (t >= 1) {
        scene.remove(b.sprite);
        b.sprite.material.dispose();
        bursts.splice(i, 1);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* تولید مانع و سکه                                                   */
  /* ------------------------------------------------------------------ */
  function spawnObstacle() {
    var taken = [];
    var count = Math.random() < 0.26 ? 2 : 1;
    for (var i = 0; i < count; i++) {
      var lane = L.pickFreeLane(taken);
      if (lane < 0) { break; }
      taken.push(lane);

      var car = acquireCar();
      var x = L.laneX(lane, CFG.laneWidth);
      var z = CFG.spawnZ - i * 9;
      car.group.position.set(x, 0, z);
      car.group.rotation.y = Math.PI;

      obstacles.push({
        group: car.group,
        glow: car.glow,
        parts: car.parts,
        x: x,
        z: z,
        pz: z,
        hw: 0.82,
        hd: 1.68
      });
    }
  }

  function spawnCoinRow() {
    var lane = L.pickFreeLane([]);
    var x = L.laneX(lane, CFG.laneWidth);
    var n = 3 + Math.floor(Math.random() * 5);
    for (var i = 0; i < n; i++) {
      var g = acquireCoin();
      var z = CFG.spawnZ - i * 2.7;
      g.position.set(x, 0.9, z);
      coinList.push({
        group: g,
        x: x,
        z: z,
        pz: z,
        phase: Math.random() * Math.PI * 2,
        hw: 0.62,
        hd: 0.72
      });
    }
  }

  function clearWorldObjects() {
    var i;
    for (i = 0; i < obstacles.length; i++) { releaseCar(obstacles[i]); }
    obstacles.length = 0;
    for (i = 0; i < coinList.length; i++) { releaseCoin(coinList[i]); }
    coinList.length = 0;
    for (i = bursts.length - 1; i >= 0; i--) {
      scene.remove(bursts[i].sprite);
      bursts[i].sprite.material.dispose();
    }
    bursts.length = 0;
  }

  /* ------------------------------------------------------------------ */
  /* حرکت دنیا                                                          */
  /* ------------------------------------------------------------------ */
  function moveBuildings(dz) {
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i];
      b.z += dz;
      if (b.z > 40) {
        placeBuilding(b);
        b.z -= 380 + Math.random() * 60;
      }
      b.group.position.z = b.z;
    }
  }

  function moveDashes(dz) {
    var span = DASH_GAP * DASH_COUNT;
    for (var i = 0; i < dashes.length; i++) {
      var d = dashes[i];
      d.z += dz;
      if (d.z > 12) { d.z -= span; }
      d.mesh.position.z = d.z;
    }
  }

  function moveSpeedLines(dz, speed) {
    if (!speedLines) { return; }
    var wrap = 240;
    for (var i = 0; i < speedLineData.length; i++) {
      var d = speedLineData[i];
      d.z += dz * 1.5;
      if (d.z > 14) { d.z -= wrap; }
    }
    var t = L.clamp((speed - CFG.baseSpeed) / (CFG.maxSpeed - CFG.baseSpeed), 0, 1);
    speedLines.material.opacity = 0.06 + t * 0.4;
    writeSpeedLines();
  }

  function moveDust(dz) {
    if (!dust) { return; }
    for (var i = 0; i < dustData.length; i++) {
      var d = dustData[i];
      d.z += dz * 1.15;
      if (d.z > 14) {
        d.z -= 240;
        d.x = (Math.random() - 0.5) * 36;
        d.y = 0.2 + Math.random() * 7;
      }
    }
    writeDust();
  }

  /* ------------------------------------------------------------------ */
  /* حلقهٔ بازی                                                          */
  /* ------------------------------------------------------------------ */
  var lastFrame = 0;

  function loop(now) {
    requestAnimationFrame(loop);
    if (!lastFrame) { lastFrame = now; }
    var dt = (now - lastFrame) / 1000;
    lastFrame = now;
    if (!isFinite(dt) || dt <= 0) { return; }
    dt = Math.min(dt, 0.05);

    if (state.phase === 'playing') {
      updatePlaying(dt);
    } else {
      updateMenu(dt);
    }
    updateCamera(dt);
    renderer.render(scene, camera);
  }

  function updateMenu(dt) {
    var dz = CFG.menuSpeed * dt;
    moveBuildings(dz);
    moveDashes(dz);
    moveSpeedLines(dz, CFG.baseSpeed);
    moveDust(dz);
    updateBursts(dt, 0);

    if (playerParts) { animateCar(playerParts, CFG.menuSpeed * dt, 0); }

    if (player && state.phase === 'start') {
      var target = Math.sin(performance.now() / 2600) * 1.4;
      player.position.x += (target - player.position.x) * Math.min(1, dt * 2.2);
      player.position.y = Math.sin(performance.now() / 700) * 0.025;
      player.rotation.z = L.clamp((target - player.position.x) * 0.25, -0.12, 0.12);
    }
  }

  function updatePlaying(dt) {
    state.elapsed += dt;
    state.speed = L.speedAt(state.elapsed, CFG.baseSpeed, CFG.maxSpeed, CFG.speedRamp);
    state.distance += state.speed * dt * 0.9;

    var dz = state.speed * dt;

    moveBuildings(dz);
    moveDashes(dz);
    moveSpeedLines(dz, state.speed);
    moveDust(dz);
    updateBursts(dt, dz);

    /* موانع */
    for (var i = obstacles.length - 1; i >= 0; i--) {
      var o = obstacles[i];
      o.pz = o.z;
      o.z += dz;
      o.group.position.z = o.z;
      if (o.parts) { animateCar(o.parts, dz, 0); }
      if (o.z > CFG.killZ + 10) {
        releaseCar(o);
        obstacles.splice(i, 1);
      }
    }

    /* سکه‌ها */
    var t = performance.now() / 1000;
    for (var j = coinList.length - 1; j >= 0; j--) {
      var c = coinList[j];
      c.pz = c.z;
      c.z += dz;
      c.group.position.z = c.z;
      c.group.position.y = 0.9 + Math.sin(t * 3 + c.phase) * 0.12;
      c.group.rotation.y += dt * 3.4;
      if (c.z > CFG.killZ + 6) {
        releaseCoin(c);
        coinList.splice(j, 1);
      }
    }

    updatePlayer(dt);

    /* برخورد */
    var px = player.position.x;
    for (var k = 0; k < obstacles.length; k++) {
      if (sweptHit(obstacles[k], px, CFG.playerHalfW, CFG.playerHalfD)) {
        crash(obstacles[k]);
        return;
      }
    }
    for (var m = coinList.length - 1; m >= 0; m--) {
      var co = coinList[m];
      if (sweptHit(co, px, CFG.playerHalfW, CFG.playerHalfD)) {
        collectCoin(co, m);
      }
    }

    /* تولید آیتم‌های تازه */
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnObstacle();
      spawnTimer = L.spawnInterval(state.speed) * (0.82 + Math.random() * 0.45);
    }
    coinTimer -= dt;
    if (coinTimer <= 0) {
      spawnCoinRow();
      coinTimer = L.coinInterval(state.speed) * (0.85 + Math.random() * 0.5);
    }

    updateHud(dt);
  }

  /* برخورد جاروبی تا در سرعت بالا از داخل اجسام رد نشویم */
  function sweptHit(obj, px, playerHalfW, playerHalfD) {
    if (Math.abs(obj.x - px) >= obj.hw + playerHalfW) { return false; }
    var lo = Math.min(obj.z, obj.pz);
    var hi = Math.max(obj.z, obj.pz);
    return lo - playerHalfD < 0 && hi + playerHalfD > 0;
  }

  function updatePlayer(dt) {
    var targetX = L.laneX(state.lane, CFG.laneWidth);
    var p = player.position;
    p.x += (targetX - p.x) * Math.min(1, dt * 10);
    if (Math.abs(targetX - p.x) < 0.004) { p.x = targetX; }

    var lean = L.clamp((targetX - p.x) * 0.45, -0.6, 0.6);
    player.rotation.z = -lean * 0.3;
    player.rotation.y = -lean * 0.22;

    var t = performance.now() / 1000;
    p.y = Math.sin(t * 11) * 0.018;

    if (playerParts) {
      animateCar(playerParts, state.speed * dt, lean);

      var boost = L.clamp(
        (state.speed - CFG.baseSpeed) / (CFG.maxSpeed - CFG.baseSpeed), 0, 1
      );
      for (var f = 0; f < playerParts.flames.length; f++) {
        var fl = playerParts.flames[f];
        fl.scale.set(0.34 + boost * 0.5 + Math.random() * 0.1,
          0.34 + boost * 0.66, 1);
        fl.material.opacity = 0.3 + boost * 0.55;
      }
      playerParts.tailGlow.material.opacity = 0.45 + boost * 0.35;
    }
  }

  function updateCamera(dt) {
    if (!camera || !player) { return; }
    var shake = 0;
    if (state.shake > 0) {
      state.shake = Math.max(0, state.shake - dt);
      shake = state.shake * 0.9;
    }
    var px = player.position.x;
    camera.position.x += (px * 0.32 - camera.position.x) * Math.min(1, dt * 6);
    camera.position.y = 3.05 + Math.sin(performance.now() / 900) * 0.05;
    if (shake > 0) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
    }
    camera.lookAt(px * 0.2, 1.05, -16);
  }

  /* ------------------------------------------------------------------ */
  /* امتیاز و پایان                                                     */
  /* ------------------------------------------------------------------ */
  function currentScore() {
    return L.scoreFrom(state.distance, state.coins);
  }

  function updateHud(dt) {
    state.hudTimer -= dt;
    if (state.hudTimer > 0) { return; }
    state.hudTimer = 0.08;
    hudScore.textContent = L.toFaNumber(currentScore());
    hudCoins.textContent = L.toFaNumber(state.coins);
    hudSpeed.textContent = L.toFaNumber(L.speedToKmh(state.speed));
  }

  function collectCoin(coin, index) {
    state.coins += 1;
    Sfx.coin();
    spawnBurst(coin.x, 1.0, coin.z, 0xffd85e);
    releaseCoin(coin);
    coinList.splice(index, 1);
    hudCoins.textContent = L.toFaNumber(state.coins);
  }

  function crash() {
    if (state.phase !== 'playing') { return; }
    state.phase = 'over';
    state.shake = 0.5;
    state.lastScore = currentScore();
    Sfx.crash();

    flash.classList.add('on');
    window.setTimeout(function () { flash.classList.remove('on'); }, 170);

    spawnBurst(player.position.x, 1.0, 0, 0xff4d6a);
    spawnBurst(player.position.x, 1.2, -1.2, 0xffd85e);

    var prevBest = L.readBest(STORE, L.BEST_KEY);
    state.best = L.writeBest(STORE, L.BEST_KEY, state.lastScore);

    window.setTimeout(function () { showGameOver(prevBest); }, 620);
  }

  function showGameOver(prevBest) {
    overScore.textContent = L.toFaNumber(state.lastScore);
    overCoins.textContent = L.toFaNumber(state.coins);
    overDist.textContent = L.toFaNumber(Math.floor(state.distance)) + ' متر';
    overBest.textContent = L.toFaNumber(state.best);
    startBest.textContent = L.toFaNumber(state.best);

    if (state.lastScore > prevBest && state.lastScore > 0) {
      newRecord.classList.remove('hidden');
    } else {
      newRecord.classList.add('hidden');
    }

    hud.classList.add('hidden');
    controls.classList.add('hidden');
    if (soundBtn) { soundBtn.classList.add('hidden'); }
    showScreen('over');
  }

  /* ------------------------------------------------------------------ */
  /* جریان صفحه‌ها و کنترل‌ها                                            */
  /* ------------------------------------------------------------------ */
  function showScreen(name) {
    Object.keys(screens).forEach(function (key) {
      var el = screens[key];
      if (key === name) {
        el.classList.remove('hidden');
        el.classList.remove('fade-out');
      } else {
        el.classList.add('hidden');
        el.classList.remove('fade-out');
      }
    });
  }

  function startGame() {
    clearWorldObjects();
    state.phase = 'playing';
    state.lane = 1;
    state.speed = CFG.baseSpeed;
    state.distance = 0;
    state.coins = 0;
    state.elapsed = 0;
    state.shake = 0;
    state.hudTimer = 0;
    spawnTimer = 0.85;
    coinTimer = 0.5;

    if (player) {
      player.position.x = 0;
      player.rotation.set(0, 0, 0);
    }

    showScreen(null);
    hud.classList.remove('hidden');
    controls.classList.remove('hidden');
    if (soundBtn) { soundBtn.classList.remove('hidden'); }
    unlockAudio();
    applySoundState();
    Sfx.start();
    hudScore.textContent = '۰';
    hudCoins.textContent = '۰';
    hudSpeed.textContent = L.toFaNumber(L.speedToKmh(state.speed));
  }

  function goToMenu() {
    clearWorldObjects();
    state.phase = 'start';
    state.distance = 0;
    state.coins = 0;
    state.elapsed = 0;
    state.shake = 0;
    if (player) {
      player.position.x = 0;
      player.rotation.set(0, 0, 0);
    }
    hud.classList.add('hidden');
    controls.classList.add('hidden');
    if (soundBtn) { soundBtn.classList.add('hidden'); }
    startBest.textContent = L.toFaNumber(L.readBest(STORE, L.BEST_KEY));
    showScreen('start');
  }

  function moveLeft() {
    if (state.phase !== 'playing') { return; }
    var next = L.clampLane(state.lane - 1);
    if (next === state.lane) { return; }
    state.lane = next;
    Sfx.lane();
  }

  function moveRight() {
    if (state.phase !== 'playing') { return; }
    var next = L.clampLane(state.lane + 1);
    if (next === state.lane) { return; }
    state.lane = next;
    Sfx.lane();
  }

  var HAS_POINTER = ('onpointerdown' in window);

  function bindEvents() {
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () {
      window.setTimeout(onResize, 220);
    });

    window.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
        moveLeft();
        e.preventDefault();
      } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
        moveRight();
        e.preventDefault();
      } else if (k === 'Enter' || k === ' ' || k === 'Spacebar') {
        if (state.phase === 'start' || state.phase === 'over') {
          startGame();
          e.preventDefault();
        }
      }
    });

    /* لمس/کلیک روی صفحه */
    var ptr = { x: 0, y: 0, time: 0, active: false };

    function down(x, y) {
      ptr.active = true;
      ptr.x = x;
      ptr.y = y;
      ptr.time = performance.now();
    }

    function up(x, y) {
      if (!ptr.active) { return; }
      ptr.active = false;
      if (state.phase !== 'playing') { return; }
      var dx = x - ptr.x;
      var dy = y - ptr.y;
      var elapsed = performance.now() - ptr.time;

      if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) { moveRight(); } else { moveLeft(); }
        return;
      }
      if (elapsed < 800 && Math.abs(dx) < 28) {
        if (x < window.innerWidth / 2) { moveLeft(); } else { moveRight(); }
      }
    }

    if (HAS_POINTER) {
      canvas.addEventListener('pointerdown', function (e) {
        down(e.clientX, e.clientY);
      });
      canvas.addEventListener('pointerup', function (e) {
        up(e.clientX, e.clientY);
      });
      canvas.addEventListener('pointercancel', function () { ptr.active = false; });
    } else {
      canvas.addEventListener('touchstart', function (e) {
        var t = e.changedTouches[0];
        if (t) { down(t.clientX, t.clientY); }
        e.preventDefault();
      }, { passive: false });
      canvas.addEventListener('touchend', function (e) {
        var t = e.changedTouches[0];
        if (t) { up(t.clientX, t.clientY); }
        e.preventDefault();
      }, { passive: false });
      canvas.addEventListener('mousedown', function (e) { down(e.clientX, e.clientY); });
      canvas.addEventListener('mouseup', function (e) { up(e.clientX, e.clientY); });
    }

    /* دکمه‌های روی صفحه */
    bindPad('btn-left', moveLeft);
    bindPad('btn-right', moveRight);

    soundBtn = $('btn-sound');
    if (soundBtn) {
      soundBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleSound();
      });
      applySoundState();
      /* در منو دکمهٔ صدا دیده نمی‌شود؛ فقط داخل بازی معنا دارد */
      if (state.phase !== 'playing') { soundBtn.classList.add('hidden'); }
    }

    $('btn-start').addEventListener('click', startGame);
    $('btn-again').addEventListener('click', startGame);
    $('btn-menu').addEventListener('click', goToMenu);
  }

  function bindPad(id, action) {
    var btn = $(id);
    if (!btn) { return; }
    var handler = function (e) {
      e.preventDefault();
      e.stopPropagation();
      action();
    };
    if (HAS_POINTER) {
      btn.addEventListener('pointerdown', handler);
    } else {
      btn.addEventListener('touchstart', handler, { passive: false });
      btn.addEventListener('mousedown', handler);
    }
  }

  function onResize() {
    if (!renderer || !camera) { return; }
    var w = window.innerWidth;
    var h = Math.max(1, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /* ------------------------------------------------------------------ */
  /* لودینگ                                                             */
  /* ------------------------------------------------------------------ */
  var sceneReady = false;
  var loadStart = 0;
  var loadingDone = false;

  function setLoadProgress(p) {
    var pct = Math.round(L.clamp(p, 0, 1) * 100);
    loadFill.style.width = pct + '%';
    loadText.textContent = 'در حال بارگذاری… ' + L.toFaNumber(pct) + '٪';
  }

  function tickLoading(now) {
    if (loadingDone) { return; }
    if (!loadStart) { loadStart = now; }
    var t = (now - loadStart) / 2300;

    /* نوار پیشرفت نرم با easing */
    var eased = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 2.1);
    var p = eased;
    if (!sceneReady) { p = Math.min(0.9, p); }
    else if (t > 0.55) { p = Math.min(1, eased + 0.2); }

    setLoadProgress(p);

    if (p >= 1 && sceneReady) {
      finishLoading();
      return;
    }
    requestAnimationFrame(tickLoading);
  }

  function finishLoading() {
    if (loadingDone) { return; }
    loadingDone = true;
    setLoadProgress(1);
    var el = screens.loading;
    el.classList.add('fade-out');
    window.setTimeout(function () {
      el.classList.add('hidden');
      startBest.textContent = L.toFaNumber(L.readBest(STORE, L.BEST_KEY));
      showScreen('start');
    }, 620);
  }

  function fail(message) {
    loadText.textContent = message;
    loadFill.style.background = 'linear-gradient(90deg,#ff5c7a,#ff2fd0)';
    loadFill.style.width = '100%';
  }

  /* ------------------------------------------------------------------ */
  /* بوت                                                                */
  /* ------------------------------------------------------------------ */
  function boot() {
    if (!L) {
      fail('فایل منطق بازی پیدا نشد.');
      return;
    }
    if (!THREE) {
      fail('کتابخانهٔ سه‌بعدی بارگذاری نشد.');
      return;
    }

    try {
      coinGeo = new THREE.TorusGeometry(0.42, 0.12, 8, 20);
      coinMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });

      initRenderer();
      initScene();
      initBuildings();
      initSky();
      initPlayer();
      initSpeedLines();
      initDust();
      bindEvents();

      state.best = L.readBest(STORE, L.BEST_KEY);
      startBest.textContent = L.toFaNumber(state.best);
      sceneReady = true;

      /* قلاب تست/دیباگ (بی‌ضرر برای بازیکن) */
      window.NeonRaceDebug = {
        state: state,
        config: CFG,
        scene: scene,
        camera: camera,
        player: player,
        playerParts: playerParts,
        obstacles: obstacles,
        coinList: coinList,
        buildings: buildings,
        startGame: startGame,
        goToMenu: goToMenu,
        crash: crash,
        audio: {
          counts: sfxCount,
          isOn: function () { return soundOn; },
          isUnlocked: function () { return audioUnlocked; },
          hasContext: function () { return !!actx; },
          toggle: toggleSound
        },
        score: currentScore,
        scoreFrom: L.scoreFrom
      };
    } catch (err) {
      fail('اجرای بازی روی این مرورگر ممکن نشد.');
      if (window.console && console.error) { console.error(err); }
      return;
    }

    requestAnimationFrame(loop);
    requestAnimationFrame(tickLoading);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}());
