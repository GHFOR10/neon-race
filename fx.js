(function () {
  'use strict';

  var timer = setInterval(function () {
    try {
      var d = window.NeonRaceDebug;
      if (d && d.scene && d.camera && d.player && window.THREE) {
        clearInterval(timer);
        init(d);
      }
    } catch (e) {}
  }, 100);

  function init(d) {
    try {
      var T = window.THREE, scene = d.scene, player = d.player;
      var additive = T.AdditiveBlending;
      var clock = new T.Clock();
      var world = new T.Group();
      world.name = 'NeonFXWorld';
      scene.add(world);

      function canvasTexture(w, h, draw) {
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var x = c.getContext('2d');
        draw(x, w, h);
        var tex = new T.CanvasTexture(c);
        tex.needsUpdate = true;
        return tex;
      }

      function mat(color, opacity, map, transparent) {
        return new T.MeshBasicMaterial({
          color: color,
          map: map || null,
          transparent: transparent !== false,
          opacity: opacity == null ? 1 : opacity,
          depthWrite: false,
          blending: additive
        });
      }

      var skyTex = canvasTexture(512, 512, function (x, w, h) {
        var g = x.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#090021');
        g.addColorStop(.42, '#24105d');
        g.addColorStop(.72, '#7d238b');
        g.addColorStop(1, '#08b8d1');
        x.fillStyle = g; x.fillRect(0, 0, w, h);
        var glow = x.createRadialGradient(w * .52, h * .72, 5, w * .52, h * .72, 150);
        glow.addColorStop(0, 'rgba(255,180,255,.8)');
        glow.addColorStop(.22, 'rgba(255,59,207,.35)');
        glow.addColorStop(1, 'rgba(255,59,207,0)');
        x.fillStyle = glow; x.fillRect(0, 0, w, h);
      });
      var sky = new T.Mesh(new T.PlaneGeometry(190, 112), mat(0xffffff, .96, skyTex));
      sky.position.set(0, 38, -145);
      world.add(sky);

      var sunTex = canvasTexture(256, 256, function (x, w, h) {
        var g = x.createRadialGradient(128, 128, 12, 128, 128, 120);
        g.addColorStop(0, '#fff');
        g.addColorStop(.18, '#ffd7ff');
        g.addColorStop(.48, 'rgba(255,80,218,.8)');
        g.addColorStop(1, 'rgba(255,30,190,0)');
        x.fillStyle = g; x.fillRect(0, 0, w, h);
      });
      var sun = new T.Sprite(new T.SpriteMaterial({
        map: sunTex, color: 0xff8be9, transparent: true,
        opacity: .82, blending: additive, depthWrite: false
      }));
      sun.position.set(0, 17, -104); sun.scale.set(20, 20, 1); world.add(sun);

      var ringMat = new T.MeshBasicMaterial({
        color: 0xff56d9, transparent: true, opacity: .52,
        blending: additive, depthWrite: false
      });
      [-1.55, -1.05, -.55, .55, 1.05, 1.55].forEach(function (y) {
        var r = new T.Mesh(new T.TorusGeometry(8.2 + Math.abs(y) * 1.5, .045, 6, 64), ringMat);
        r.position.set(0, 17 + y, -103);
        world.add(r);
      });

      var cyan = 0x12f5ff, pink = 0xff20c8;
      var archGeo = new T.BoxGeometry(.13, 5.4, .13);
      var beamGeo = new T.BoxGeometry(11, .13, .13);
      var archGroups = [];
      function makeArch(z, color) {
        var g = new T.Group();
        var m = mat(color, .85);
        var a = new T.Mesh(archGeo, m), b = new T.Mesh(archGeo, m), top = new T.Mesh(beamGeo, m);
        a.position.set(-5.25, 2.72, 0); b.position.set(5.25, 2.72, 0);
        top.position.set(0, 5.36, 0);
        g.add(a, b, top); g.position.z = z; world.add(g);
        archGroups.push(g);
      }
      for (var i = 0; i < 11; i++) makeArch(-18 - i * 19, i % 2 ? pink : cyan);

      var billboardTex = canvasTexture(128, 192, function (x, w, h) {
        x.clearRect(0, 0, w, h);
        x.strokeStyle = '#16efff'; x.lineWidth = 5;
        x.strokeRect(8, 8, w - 16, h - 16);
        x.strokeStyle = '#ff25dc'; x.lineWidth = 3;
        x.beginPath(); x.moveTo(18, 145); x.lineTo(64, 35); x.lineTo(110, 145); x.stroke();
        x.beginPath(); x.arc(64, 91, 24, 0, Math.PI * 2); x.stroke();
        x.fillStyle = 'rgba(20,240,255,.2)'; x.fillRect(17, 18, 94, 150);
      });
      var boardMat = mat(0xffffff, .72, billboardTex);
      for (var side = -1; side <= 1; side += 2) {
        for (var j = 0; j < 7; j++) {
          var p = new T.Group();
          var pole = new T.Mesh(new T.CylinderGeometry(.045, .07, 3.6, 6), mat(side < 0 ? cyan : pink, .8));
          var board = new T.Mesh(new T.PlaneGeometry(1.35, 2.05), boardMat);
          pole.position.y = 1.8; board.position.y = 3.25;
          p.add(pole, board);
          p.position.set(side * 7.15, 0, -13 - j * 30);
          p.rotation.y = side < 0 ? .12 : -.12;
          world.add(p);
        }
      }

      var glowTex = canvasTexture(128, 128, function (x, w, h) {
        var g = x.createRadialGradient(64, 64, 2, 64, 64, 63);
        g.addColorStop(0, '#fff'); g.addColorStop(.16, '#24ffff');
        g.addColorStop(.5, 'rgba(0,220,255,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, w, h);
      });
      var under = new T.Mesh(new T.PlaneGeometry(2.8, 5.8), mat(0x00eaff, .46, glowTex));
      under.rotation.x = -Math.PI / 2; under.position.y = .055; under.position.z = .25;
      player.add(under);

      var coneGeo = new T.ConeGeometry(.72, 3.8, 16, 1, true);
      [-.58, .58].forEach(function (x) {
        var cone = new T.Mesh(coneGeo, mat(0x65faff, .105));
        cone.rotation.x = -Math.PI / 2;
        cone.position.set(x, .38, -2.05);
        player.add(cone);
      });
      var tailTex = canvasTexture(96, 96, function (x, w, h) {
        var g = x.createRadialGradient(48, 48, 2, 48, 48, 46);
        g.addColorStop(0, '#fff'); g.addColorStop(.12, '#ff3b65');
        g.addColorStop(.5, 'rgba(255,0,80,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, w, h);
      });
      [-.62, .62].forEach(function (x) {
        var s = new T.Sprite(new T.SpriteMaterial({map: tailTex, color: 0xff164f, transparent: true, opacity: .85, blending: additive, depthWrite: false}));
        s.scale.set(.72, .72, 1); s.position.set(x, .42, 1.35); player.add(s);
      });

      var trailTex = canvasTexture(32, 256, function (x, w, h) {
        var g = x.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(0,255,255,0)');
        g.addColorStop(.25, 'rgba(0,255,255,.5)');
        g.addColorStop(1, 'rgba(0,255,255,.05)');
        x.fillStyle = g; x.fillRect(0, 0, w, h);
      });
      var trails = [];
      [-.7, .7].forEach(function (x) {
        var q = new T.Mesh(new T.PlaneGeometry(.3, 5), mat(0x00eaff, .44, trailTex));
        q.rotation.x = -Math.PI / 2; q.position.set(x, .065, 3.2);
        player.add(q); trails.push(q);
      });

      var wetTex = canvasTexture(64, 512, function (x, w, h) {
        x.clearRect(0, 0, w, h);
        for (var n = 0; n < 12; n++) {
          var y = n * 48 + 12;
          var g = x.createLinearGradient(0, y, w, y);
          g.addColorStop(0, 'rgba(0,255,255,0)');
          g.addColorStop(.5, 'rgba(30,240,255,.35)');
          g.addColorStop(1, 'rgba(255,30,220,0)');
          x.fillStyle = g; x.fillRect(0, y, w, 5);
        }
      });
      wetTex.wrapT = T.RepeatWrapping; wetTex.repeat.set(1, 3);
      var wet = new T.Mesh(new T.PlaneGeometry(10.65, 165), mat(0x27d8e8, .13, wetTex));
      wet.rotation.x = -Math.PI / 2; wet.position.set(0, .025, -78); world.add(wet);

      var dustGeo = new T.BufferGeometry(), dustCount = 95, positions = new Float32Array(dustCount * 3);
      for (var k = 0; k < dustCount; k++) {
        positions[k * 3] = (Math.random() * 15 - 7.5);
        positions[k * 3 + 1] = Math.random() * 5 + .15;
        positions[k * 3 + 2] = -Math.random() * 145;
      }
      dustGeo.setAttribute('position', new T.BufferAttribute(positions, 3));
      var dust = new T.Points(dustGeo, new T.PointsMaterial({
        color: 0x7dfcff, size: .055, transparent: true, opacity: .7,
        blending: additive, depthWrite: false
      }));
      world.add(dust);

      var starGeo = new T.BufferGeometry();
      starGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
      var star = new T.Line(starGeo, new T.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: 0, blending: additive}));
      world.add(star);
      var starTime = 4 + Math.random() * 7;

      var elapsed = 0;
      function animate() {
        requestAnimationFrame(animate);
        var dt = Math.min(clock.getDelta(), .05), phase = d.state && d.state.phase;
        var active = phase === 'menu' || phase === 'playing';
        var speed = Number(d.state && d.state.speed) || 24;
        elapsed += dt;

        if (active) {
          var dz = speed * dt;
          archGroups.forEach(function (g) {
            g.position.z += dz;
            if (g.position.z > 12) g.position.z -= 209;
          });
          world.children.forEach(function (o) {
            if (o.userData && o.userData.drift) {
              o.position.z += dz * o.userData.drift;
              if (o.position.z > 10) o.position.z -= 175;
            }
          });
          wetTex.offset.y = (wetTex.offset.y - dt * speed * .004) % 1;
          dust.rotation.y = Math.sin(elapsed * .12) * .025;
        }

        var trailLen = 4.2 + Math.min(speed, 150) * .025;
        trails.forEach(function (q) { q.scale.y = trailLen / 5; q.position.z = 2.5 + trailLen * .42; });
        starTime -= dt;
        if (starTime <= 0) {
          var sx = (Math.random() * 16 - 8), sy = 10 + Math.random() * 11, sz = -55 - Math.random() * 70;
          var a = star.geometry.attributes.position.array;
          a[0] = sx; a[1] = sy; a[2] = sz;
          a[3] = sx + 2.2; a[4] = sy - .75; a[5] = sz;
          star.geometry.attributes.position.needsUpdate = true;
          star.material.opacity = .9;
          starTime = 5 + Math.random() * 9;
        } else if (star.material.opacity > 0) star.material.opacity = Math.max(0, star.material.opacity - dt * 1.8);
      }
      animate();
    } catch (e) {}
  }
})();
