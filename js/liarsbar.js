/* ============================================================
   LIAR'S BAR 3D (WebGL Three.js + WebAudio)
   - Escena 3D de bar subterráneo en primera persona
   - 3 personajes 3D articulados alrededor de la mesa (Víctor, Mara, Bruno)
   - Cartas 3D lanzadas y volteadas sobre la mesa + mano en abanico 1ª persona
   - Revólver 3D real: cada jugador coge el arma, gira el tambor y dispara
   ============================================================ */
(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const { formatEuro } = App.Constants;

  const BUYINS = [500, 1000, 5000, 25000, 100000, 500000, 1000000];
  const RANKS = ['A', 'K', 'Q'];
  const RANK_LABEL = {
    A: 'Ases (A)',
    K: 'Reyes (K)',
    Q: 'Reinas (Q)'
  };
  const RANK_SYM = {
    A: 'A♠',
    K: 'K♥',
    Q: 'Q♦',
    J: '🃏'
  };

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function buildDeck() {
    const deck = [];
    for (let i = 0; i < 6; i++) deck.push({ id: `A${i}`, rank: 'A' });
    for (let i = 0; i < 6; i++) deck.push({ id: `K${i}`, rank: 'K' });
    for (let i = 0; i < 6; i++) deck.push({ id: `Q${i}`, rank: 'Q' });
    deck.push({ id: 'J0', rank: 'J' });
    deck.push({ id: 'J1', rank: 'J' });
    return shuffle(deck);
  }

  // ==================== AUDIO SINTETIZADO DE BAR Y REVÓLVER ====================
  const BarSfx = {
    ctx: null,
    getCtx() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    playCardSlap(count = 1) {
      const ctx = this.getCtx();
      if (!ctx) return;
      for (let i = 0; i < Math.min(3, Math.max(1, count)); i++) {
        const t = ctx.currentTime + i * 0.085;
        // Golpe seco de naipe sobre madera
        const bufSize = Math.floor(ctx.sampleRate * 0.075);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let k = 0; k < bufSize; k++) {
          data[k] = (Math.random() * 2 - 1) * Math.exp(-k / (ctx.sampleRate * 0.014));
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1150, t);
        bp.Q.setValueAtTime(1.2, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.45, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
        src.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        src.start(t);

        const thud = ctx.createOscillator();
        const thudG = ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(130, t);
        thud.frequency.exponentialRampToValueAtTime(48, t + 0.06);
        thudG.gain.setValueAtTime(0.28, t);
        thudG.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
        thud.connect(thudG);
        thudG.connect(ctx.destination);
        thud.start(t);
        thud.stop(t + 0.07);
      }
    },
    playAccuseSting() {
      // Sonido grave y seco de golpe en mesa (sin sintetizador de nave)
      this.playCardSlap(1);
    },
    playHeartbeat() {
      const ctx = this.getCtx();
      if (!ctx) return;
      [0, 0.3, 0.72, 1.0].forEach((delay, idx) => {
        const t = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx % 2 === 0 ? 58 : 48, t);
        osc.frequency.exponentialRampToValueAtTime(26, t + 0.16);
        g.gain.setValueAtTime(0.38, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.2);
      });
    },
    playCylinderSpin() {
      const ctx = this.getCtx();
      if (!ctx) return;
      // Clics metálicos cortos y reales de tambor de revólver (sin barridos electrónicos)
      for (let i = 0; i < 7; i++) {
        const t = ctx.currentTime + i * 0.085;
        const bufSize = Math.floor(ctx.sampleRate * 0.018);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let k = 0; k < bufSize; k++) {
          data[k] = (Math.random() * 2 - 1) * Math.exp(-k / (ctx.sampleRate * 0.004));
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(2400 + (i % 2) * 350, t);
        hp.Q.setValueAtTime(3.0, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.28, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.018);
        src.connect(hp);
        hp.connect(g);
        g.connect(ctx.destination);
        src.start(t);
      }
    },
    playDryClick() {
      const ctx = this.getCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const bufSize = Math.floor(ctx.sampleRate * 0.035);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let k = 0; k < bufSize; k++) {
        data[k] = (Math.random() * 2 - 1) * Math.exp(-k / (ctx.sampleRate * 0.006));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800, t);
      bp.Q.setValueAtTime(2.5, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.65, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.034);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
    },
    gunPool: [],
    gunPoolIdx: 0,
    gunUnlocked: false,
    gunBuffer: null,
    gunBufferLoading: false,
    preloadGunshot() {
      const ctx = this.getCtx();
      if (ctx && !this.gunBuffer && !this.gunBufferLoading && global.location && global.location.protocol !== 'file:') {
        this.gunBufferLoading = true;
        fetch('assets/gunshot.mp3')
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
          .then((decoded) => { if (decoded) this.gunBuffer = decoded; })
          .catch(() => {});
      }
      if (this.gunPool.length === 0) {
        for (let i = 0; i < 6; i++) {
          const a = new Audio('assets/gunshot.mp3');
          a.preload = 'auto';
          a.volume = 1.0;
          this.gunPool.push(a);
        }
      }
      if (!this.gunUnlocked) {
        this.gunUnlocked = true;
        this.gunPool.forEach((a) => {
          a.muted = true;
          const p = a.play();
          if (p && p.then) {
            p.then(() => {
              a.pause();
              a.currentTime = 0;
              a.muted = false;
            }).catch(() => {
              a.muted = false;
              this.gunUnlocked = false;
            });
          } else {
            a.muted = false;
          }
        });
      }
    },
    playGunshot() {
      const ctx = this.getCtx();
      if (ctx && this.gunBuffer) {
        try {
          const src = ctx.createBufferSource();
          src.buffer = this.gunBuffer;
          const g = ctx.createGain();
          g.gain.setValueAtTime(1.0, ctx.currentTime);
          src.connect(g);
          g.connect(ctx.destination);
          src.start(0);
          return;
        } catch (_) {}
      }
      try {
        if (this.gunPool.length === 0) this.preloadGunshot();
        const a = this.gunPool[this.gunPoolIdx % this.gunPool.length];
        this.gunPoolIdx++;
        a.muted = false;
        a.volume = 1.0;
        try { a.currentTime = 0; } catch (_) {}
        const p = a.play();
        if (p && p.catch) {
          p.catch(() => {
            const fresh = new Audio('assets/gunshot.mp3');
            fresh.volume = 1.0;
            fresh.play().catch(() => this.playGunshotFallback());
          });
        }
        return;
      } catch (_) {}
      this.playGunshotFallback();
    },
    playGunshotFallback() {
      const ctx = this.getCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-16, t);
      comp.ratio.setValueAtTime(12, t);
      comp.connect(ctx.destination);

      // Distorsión suave para simular estampido real de calibre .357 en sala cerrada
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = ((3 + 14) * x * 20 * (Math.PI / 180)) / (Math.PI + 14 * Math.abs(x));
      }
      shaper.curve = curve;
      shaper.connect(comp);

      // 1. Estampido supersónico + cola de eco en el bar
      const bufSize = Math.floor(ctx.sampleRate * 1.45);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        const sec = i / ctx.sampleRate;
        const env = sec < 0.045
          ? Math.exp(-sec / 0.018)
          : 0.42 * Math.exp(-(sec - 0.045) / 0.34);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(6200, t);
      filter.frequency.exponentialRampToValueAtTime(180, t + 1.25);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(1.0, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.4);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(shaper);
      noise.start(t);

      // 2. Golpe subgrave seco en el pecho
      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(210, t);
      sub.frequency.exponentialRampToValueAtTime(24, t + 0.48);
      subG.gain.setValueAtTime(1.0, t);
      subG.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      sub.connect(subG);
      subG.connect(comp);
      sub.start(t);
      sub.stop(t + 0.55);

      // 3. Pitido agudo de shock/terror tras el disparo (tinnitus cinematográfico)
      const ring = ctx.createOscillator();
      const ringG = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(3250, t + 0.08);
      ringG.gain.setValueAtTime(0.0001, t);
      ringG.gain.linearRampToValueAtTime(0.055, t + 0.16);
      ringG.gain.exponentialRampToValueAtTime(0.0008, t + 1.85);
      ring.connect(ringG);
      ringG.connect(ctx.destination);
      ring.start(t + 0.06);
      ring.stop(t + 1.9);
    }
  };

  // ==================== MOTOR 3D WEBGL (THREE.JS) ====================
  class LiarsBarScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.supported = typeof global.THREE !== 'undefined' && Boolean(canvas);
      this.rafId = 0;
      this.clock = 0;
      this.characters = {}; // idx 1, 2, 3 -> { root, torso, head, armL, armR, gunPivot, gun, fanGroup, alive, actionAnim }
      this.fpGunPivot = null;
      this.fpGun = null;
      this.centerCardsGroup = null;
      this.particles = [];
      this.muzzleLight = null;
      this.muzzleFlashTimer = 0;
      this.cameraShake = 0;
      this.camTargetLook = null;
      this.camLookNow = null;
      this.camPosDefault = null;
      this.camPosTarget = null;
      this.activeTurnIdx = 0;
      this.rouletteAnim = null; // { victimIdx, stage, t, dead }
      if (this.supported) this.initThree();
    }

    initThree() {
      const THREE = global.THREE;
      const w = this.canvas.clientWidth || 960;
      const h = this.canvas.clientHeight || 520;

      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false });
      this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h, false);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if (THREE.ACESFilmicToneMapping !== undefined) {
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;
      }

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x0c0708);
      this.scene.fog = new THREE.FogExp2(0x0d0708, 0.055);

      this.camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 45);
      this.camPosDefault = new THREE.Vector3(0, 2.35, 3.35);
      this.camPosTarget = this.camPosDefault.clone();
      this.camera.position.copy(this.camPosDefault);
      this.camLookNow = new THREE.Vector3(0, 1.02, -0.35);
      this.camTargetLook = this.camLookNow.clone();
      this.camera.lookAt(this.camLookNow);

      this.scene.add(this.camera);
      this.buildBarEnvironment();
      this.buildCharacters();
      this.buildFirstPersonRevolver();

      this.centerCardsGroup = new THREE.Group();
      this.centerCardsGroup.position.set(0, 0.94, 0);
      this.scene.add(this.centerCardsGroup);

      this.lastTime = performance.now();
      const loop = (now) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
        this.lastTime = now;
        if (this.canvas && this.canvas.offsetParent !== null) {
          this.update(dt);
          this.renderer.render(this.scene, this.camera);
        }
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    resize() {
      if (!this.supported || !this.renderer || !this.canvas) return;
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const w = Math.max(320, parent.clientWidth);
      const h = Math.max(320, parent.clientHeight);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
      }
    }

    dispose() {
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.renderer) this.renderer.dispose();
    }

    buildBarEnvironment() {
      const THREE = global.THREE;
      // Luz ambiental fría pero clara para ver bien los modelos
      const hemi = new THREE.HemisphereLight(0x8a95a8, 0x1a0b0b, 1.15);
      this.scene.add(hemi);

      // Lámpara colgante cálida intensa con leve parpadeo de terror
      const spot = new THREE.SpotLight(0xffcb8c, 8.2, 18, Math.PI / 3.4, 0.48, 1.1);
      spot.position.set(0, 4.3, 0.15);
      spot.target.position.set(0, 0.85, -0.35);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      this.scene.add(spot);
      this.scene.add(spot.target);
      this.overheadSpot = spot;

      // Luz frontal suave hacia los rostros para distinguir detalles
      const frontFill = new THREE.PointLight(0x94a3b8, 2.2, 10);
      frontFill.position.set(0, 2.15, 2.6);
      this.scene.add(frontFill);

      // Contraluz rojo sangre de ambiente de terror tras los personajes
      const rimRed = new THREE.PointLight(0xb91c1c, 3.0, 9);
      rimRed.position.set(0, 2.0, -3.1);
      this.scene.add(rimRed);

      // Flash de disparo dinámico
      this.muzzleLight = new THREE.PointLight(0xffaa33, 0, 7);
      this.muzzleLight.position.set(0, 1.5, 0);
      this.scene.add(this.muzzleLight);

      // Lámpara física colgando arriba
      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 1.8, 8),
        new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 })
      );
      cord.position.set(0, 5.1, 0);
      this.scene.add(cord);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.28, 24, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x2b1d12, metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide })
      );
      shade.position.set(0, 4.2, 0);
      this.scene.add(shade);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xffd599 })
      );
      bulb.position.set(0, 4.12, 0);
      this.scene.add(bulb);

      // Suelo y paredes del bar
      const floor = new THREE.Mesh(
        new THREE.CircleGeometry(14, 40),
        new THREE.MeshStandardMaterial({ color: 0x120a07, roughness: 0.92 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      this.scene.add(floor);

      // Mesa redonda de caoba + tapete oscuro
      const tableGroup = new THREE.Group();
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(1.78, 1.82, 0.14, 48),
        new THREE.MeshStandardMaterial({ color: 0x3b180b, roughness: 0.42, metalness: 0.12 })
      );
      rim.position.y = 0.85;
      rim.castShadow = true;
      rim.receiveShadow = true;
      tableGroup.add(rim);

      const felt = new THREE.Mesh(
        new THREE.CylinderGeometry(1.62, 1.62, 0.146, 48),
        new THREE.MeshStandardMaterial({ color: 0x1f0d0a, roughness: 0.88 })
      );
      felt.position.y = 0.852;
      felt.receiveShadow = true;
      tableGroup.add(felt);

      const brassRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.62, 0.018, 12, 64),
        new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.25 })
      );
      brassRing.rotation.x = Math.PI / 2;
      brassRing.position.y = 0.925;
      tableGroup.add(brassRing);

      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.45, 0.85, 20),
        new THREE.MeshStandardMaterial({ color: 0x1e0d07, roughness: 0.6 })
      );
      ped.position.y = 0.42;
      tableGroup.add(ped);

      // Fichas apiladas decorativas en un lateral de la mesa
      const chipColors = [0xd4af37, 0xb91c1c, 0x0f766e];
      for (let s = 0; s < 3; s++) {
        for (let k = 0; k < 5; k++) {
          const chip = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.055, 0.012, 16),
            new THREE.MeshStandardMaterial({ color: chipColors[s], roughness: 0.35, metalness: 0.3 })
          );
          chip.position.set(0.75 + s * 0.13, 0.93 + k * 0.013, 0.45 + (s % 2) * 0.08);
          tableGroup.add(chip);
        }
      }

      // Botella de whisky y vasos en la mesa para ambiente de bar
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.06, 0.26, 14),
        new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 })
      );
      bottle.position.set(-0.88, 1.05, 0.35);
      tableGroup.add(bottle);
      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.045, 0.11, 12),
        new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.15 })
      );
      neck.position.set(-0.88, 1.23, 0.35);
      tableGroup.add(neck);

      this.scene.add(tableGroup);
    }

    createRevolverMesh() {
      const THREE = global.THREE;
      const gun = new THREE.Group();
      const chrome = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.16 });
      const brushedSteel = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.86, roughness: 0.24 });
      const darkMetal = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.4 });
      const rubberGrip = new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.1, roughness: 0.88 });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.25 });
      const copperMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.7, roughness: 0.35 });
      const redMedallion = new THREE.MeshBasicMaterial({ color: 0xdc2626 });

      // Cañón largo cromado SR .357 + banda superior ventilada + underlug inferior
      const upperBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.034, 0.27), chrome);
      upperBarrel.position.set(0, 0.062, 0.17);
      upperBarrel.castShadow = true;
      gun.add(upperBarrel);

      const underlug = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, 0.24), brushedSteel);
      underlug.position.set(0, 0.036, 0.165);
      gun.add(underlug);

      // Boca del cañón oscura
      const muzzleHole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 12), darkMetal);
      muzzleHole.rotation.x = Math.PI / 2;
      muzzleHole.position.set(0, 0.062, 0.302);
      gun.add(muzzleHole);

      // 4 aberturas de ventilación laterales en el underlug
      for (let v = 0; v < 4; v++) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.029, 0.01, 0.026), darkMetal);
        vent.position.set(0, 0.034, 0.11 + v * 0.044);
        gun.add(vent);
      }

      // Varilla extractora bajo el cañón
      const ejectorRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 10), chrome);
      ejectorRod.rotation.x = Math.PI / 2;
      ejectorRod.position.set(0, 0.026, 0.105);
      gun.add(ejectorRod);

      // Mira delantera y mira trasera negra
      const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.018, 0.022), brushedSteel);
      frontSight.position.set(0, 0.086, 0.28);
      gun.add(frontSight);
      const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, 0.028), darkMetal);
      rearSight.position.set(0, 0.084, -0.04);
      gun.add(rearSight);

      // Armazón / Frame cromado
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.072, 0.135), chrome);
      frame.position.set(0, 0.034, -0.01);
      gun.add(frame);

      // Tambor giratorio cromado con 6 recámaras y balas de latón/cobre visibles
      const cylGroup = new THREE.Group();
      cylGroup.position.set(0, 0.048, 0.018);
      const cylBody = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.074, 18), chrome);
      cylBody.rotation.x = Math.PI / 2;
      cylGroup.add(cylBody);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const rx = Math.cos(ang) * 0.021;
        const ry = Math.sin(ang) * 0.021;
        const chamber = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.077, 10), brassMat);
        chamber.rotation.x = Math.PI / 2;
        chamber.position.set(rx, ry, 0);
        cylGroup.add(chamber);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), copperMat);
        tip.position.set(rx, ry, 0.038);
        cylGroup.add(tip);
        const flute = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.009, 0.055), brushedSteel);
        flute.position.set(Math.cos(ang + Math.PI / 6) * 0.035, Math.sin(ang + Math.PI / 6) * 0.035, 0);
        cylGroup.add(flute);
      }
      gun.add(cylGroup);
      gun.userData.cylinder = cylGroup;

      // Guardamonte y gatillo curvado
      const guard = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.006, 8, 16, Math.PI * 1.15), chrome);
      guard.rotation.y = Math.PI / 2;
      guard.rotation.z = Math.PI;
      guard.position.set(0, -0.008, -0.015);
      gun.add(guard);
      const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.008), brushedSteel);
      trigger.position.set(0, -0.006, -0.018);
      trigger.rotation.x = 0.28;
      gun.add(trigger);

      // Martillo cromado
      const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.034, 0.028), chrome);
      hammer.position.set(0, 0.072, -0.072);
      hammer.rotation.x = -0.45;
      gun.add(hammer);

      // Empuñadura negra ergonómica con medallón rojo lateral
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.145, 0.056), rubberGrip);
      grip.position.set(0, -0.055, -0.072);
      grip.rotation.x = 0.36;
      gun.add(grip);
      [-1, 1].forEach((side) => {
        const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 12), redMedallion);
        badge.rotation.z = Math.PI / 2;
        badge.position.set(side * 0.018, -0.028, -0.068);
        gun.add(badge);
      });

      return gun;
    }

    buildFirstPersonRevolver() {
      const THREE = global.THREE;
      this.fpGunPivot = new THREE.Group();
      this.fpGunPivot.position.set(0.32, -0.34, -0.78);
      this.fpGunPivot.visible = false;
      this.fpGun = this.createRevolverMesh();
      this.fpGun.scale.set(1.18, 1.18, 1.18);
      // Apuntar el cañón directamente hacia tu cabeza (un ligero ángulo para ver el tambor girando)
      this.fpGun.rotation.set(0.08, -0.32, 0.12);
      this.fpGunPivot.add(this.fpGun);

      // Fogonazo 3D y bala luminosa en la boca del cañón del SR .357 (z:0.302)
      this.fpFlashMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0 })
      );
      this.fpFlashMesh.position.set(0, 0.062, 0.32);
      this.fpGun.add(this.fpFlashMesh);

      this.fpBulletMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 })
      );
      this.fpBulletMesh.position.set(0, 0.062, 0.32);
      this.fpGun.add(this.fpBulletMesh);

      this.camera.add(this.fpGunPivot);
    }

    createCharacterRig(cfg) {
      const THREE = global.THREE;
      const root = new THREE.Group();
      root.position.set(cfg.x, 0, cfg.z);
      root.rotation.y = cfg.rotY;

      const furMat = new THREE.MeshStandardMaterial({ color: cfg.furColor, roughness: 0.78 });
      const suitMat = new THREE.MeshStandardMaterial({ color: cfg.suitColor, roughness: 0.65 });
      const tieMat = new THREE.MeshStandardMaterial({ color: cfg.accentColor, roughness: 0.45 });
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.5 });

      // Silla trasera de bar
      const chairBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.74, 0.95, 0.09),
        new THREE.MeshStandardMaterial({ color: 0x26120c, roughness: 0.7 })
      );
      chairBack.position.set(0, 1.15, -0.34);
      root.add(chairBack);

      // Torso articulado (hombros, traje, camisa, corbata)
      const torso = new THREE.Group();
      torso.position.set(0, 0.92, 0);
      root.add(torso);

      const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.68, 16), suitMat);
      chest.scale.set(1.32, 1, 0.78);
      chest.position.y = 0.25;
      chest.castShadow = true;
      torso.add(chest);

      const shirtV = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.34, 4),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
      );
      shirtV.rotation.x = Math.PI;
      shirtV.position.set(0, 0.44, 0.16);
      torso.add(shirtV);

      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.28, 0.03), tieMat);
      tie.position.set(0, 0.34, 0.21);
      torso.add(tie);

      // Cabeza articulada (cuello, cráneo, hocico, ojos, orejas según personaje)
      const head = new THREE.Group();
      head.position.set(0, 0.68, 0.02);
      torso.add(head);

      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.14, 12), furMat);
      neck.position.y = -0.04;
      head.add(neck);

      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 18), furMat);
      cranium.scale.set(0.95, 1.05, 1.02);
      cranium.position.y = 0.12;
      cranium.castShadow = true;
      head.add(cranium);

      // Hocico
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.2), furMat);
      snout.position.set(0, 0.07, 0.19);
      head.add(snout);

      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), darkMat);
      nose.position.set(0, 0.11, 0.29);
      head.add(nose);

      // Ojos luminosos expresivos + cejas
      [-1, 1].forEach((side) => {
        const eyeSocket = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), darkMat);
        eyeSocket.position.set(side * 0.085, 0.16, 0.19);
        head.add(eyeSocket);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), eyeMat);
        pupil.position.set(side * 0.085, 0.16, 0.215);
        head.add(pupil);

        const brow = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, 0.03), darkMat);
        brow.position.set(side * 0.085, 0.205, 0.21);
        brow.rotation.z = side * -0.18;
        head.add(brow);
      });

      // Rasgos propios de especie (Sabueso / Zorra / Jabalí)
      if (cfg.species === 'hound') {
        [-1, 1].forEach((side) => {
          const ear = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, 0.09), furMat);
          ear.position.set(side * 0.22, 0.08, -0.02);
          ear.rotation.z = side * 0.22;
          head.add(ear);
        });
      } else if (cfg.species === 'fox') {
        [-1, 1].forEach((side) => {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 6), furMat);
          ear.position.set(side * 0.14, 0.34, -0.02);
          ear.rotation.z = side * -0.25;
          head.add(ear);
        });
      } else {
        // Jabalí: colmillos curvados y orejas cortas
        [-1, 1].forEach((side) => {
          const tusk = new THREE.Mesh(
            new THREE.ConeGeometry(0.024, 0.11, 8),
            new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.3 })
          );
          tusk.position.set(side * 0.075, 0.09, 0.25);
          tusk.rotation.x = 0.55;
          tusk.rotation.z = side * -0.35;
          head.add(tusk);
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 6), furMat);
          ear.position.set(side * 0.18, 0.27, -0.02);
          ear.rotation.z = side * -0.45;
          head.add(ear);
        });
      }

      // Brazos articulados
      const armL = new THREE.Group();
      armL.position.set(-0.34, 0.48, 0.04);
      const sleeveL = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.44, 10), suitMat);
      sleeveL.position.y = -0.2;
      armL.add(sleeveL);
      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), furMat);
      handL.position.y = -0.44;
      armL.add(handL);
      armL.rotation.x = -0.85;
      armL.rotation.z = 0.18;
      torso.add(armL);

      // Abanico de cartas en mano izquierda
      const fanGroup = new THREE.Group();
      fanGroup.position.set(0.04, -0.44, 0.08);
      for (let c = 0; c < 5; c++) {
        const card = new THREE.Mesh(
          new THREE.BoxGeometry(0.095, 0.135, 0.004),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 })
        );
        card.position.set((c - 2) * 0.024, 0.02, -c * 0.003);
        card.rotation.z = (c - 2) * -0.14;
        fanGroup.add(card);
      }
      armL.add(fanGroup);

      // Brazo derecho + pivote del revólver (empieza en la mesa y al disparar lo coge)
      const armR = new THREE.Group();
      armR.position.set(0.34, 0.48, 0.04);
      const sleeveR = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.44, 10), suitMat);
      sleeveR.position.y = -0.2;
      armR.add(sleeveR);
      const handR = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), furMat);
      handR.position.y = -0.44;
      armR.add(handR);
      armR.rotation.x = -0.62;
      armR.rotation.z = -0.14;
      torso.add(armR);

      // Revólver sobre la mesa frente al personaje (cuando dispara, se acopla a su mano)
      const gunRestPos = new THREE.Vector3(cfg.x * 0.62 + 0.18, 0.96, cfg.z * 0.62 + 0.12);
      const gun = this.createRevolverMesh();
      gun.position.copy(gunRestPos);
      gun.rotation.set(0, cfg.rotY + 0.4, Math.PI / 2);
      this.scene.add(gun);

      // Revólver en mano derecha + fogonazo visible al dispararse el bot
      const handGun = this.createRevolverMesh();
      handGun.position.set(0, -0.46, 0.09);
      handGun.rotation.set(-Math.PI / 2, 0, 0);
      handGun.visible = false;
      const handFlash = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0 })
      );
      handFlash.position.set(0, 0.045, 0.28);
      handGun.add(handFlash);
      armR.add(handGun);

      this.scene.add(root);
      return {
        id: cfg.id,
        root,
        torso,
        head,
        armL,
        armR,
        fanGroup,
        tableGun: gun,
        handGun,
        handFlash,
        gunRestPos,
        alive: true,
        phaseOffset: Math.random() * 6,
        throwTimer: 0
      };
    }

    buildCharacters() {
      const configs = [
        { idx: 1, id: 'bot1', species: 'hound', furColor: 0x6b4f3a, suitColor: 0x1e293b, accentColor: 0xdc2626, x: -1.62, z: -0.78, rotY: 0.96 },
        { idx: 2, id: 'bot2', species: 'fox',   furColor: 0xc2410c, suitColor: 0x3b0764, accentColor: 0xf59e0b, x: 0.0,   z: -1.78, rotY: 0.0 },
        { idx: 3, id: 'bot3', species: 'boar',  furColor: 0x3f2e26, suitColor: 0x18181b, accentColor: 0xf59e0b, x: 1.62,  z: -0.78, rotY: -0.96 }
      ];
      configs.forEach((cfg) => {
        this.characters[cfg.idx] = this.createCharacterRig(cfg);
      });
    }

    syncState(players, turnIdx, stage, lastPlay, revealedCards, tableRank) {
      if (!this.supported) return;
      this.activeTurnIdx = turnIdx;

      [1, 2, 3].forEach((idx) => {
        const rig = this.characters[idx];
        const p = players[idx];
        if (!rig || !p) return;
        rig.alive = p.alive;
        rig.fanGroup.visible = p.alive && p.hand.length > 0;
        rig.fanGroup.children.forEach((card, ci) => {
          card.visible = ci < p.hand.length;
        });
      });

      // Actualizar cartas en el centro de la mesa
      this.updateCenterCards(stage, lastPlay, revealedCards, tableRank);

      // Enfocar cámara suavemente hacia quien actúa o hacia la mesa
      if (!this.rouletteAnim) {
        if (stage === 'reveal') {
          this.camPosTarget.set(0, 2.05, 2.25);
          this.camTargetLook.set(0, 0.95, 0);
        } else if (turnIdx >= 1 && turnIdx <= 3 && this.characters[turnIdx]) {
          const c = this.characters[turnIdx].root.position;
          this.camPosTarget.set(c.x * 0.25, 2.28, 3.25);
          this.camTargetLook.set(c.x * 0.55, 1.18, c.z * 0.45);
        } else {
          this.camPosTarget.copy(this.camPosDefault);
          this.camTargetLook.set(0, 1.02, -0.35);
        }
      }
    }

    notifyThrow(playerIdx) {
      if (!this.supported) return;
      if (this.characters[playerIdx]) {
        this.characters[playerIdx].throwTimer = 0.55;
      }
    }

    updateCenterCards(stage, lastPlay, revealedCards, tableRank) {
      const THREE = global.THREE;
      while (this.centerCardsGroup.children.length > 0) {
        const old = this.centerCardsGroup.children[0];
        this.centerCardsGroup.remove(old);
        if (old.geometry) old.geometry.dispose();
        if (old.material) old.material.dispose();
      }
      if (stage === 'reveal' || stage === 'roulette') {
        const list = revealedCards || [];
        list.forEach((c, i) => {
          const isMatch = c.rank === tableRank || c.rank === 'J';
          const color = c.rank === 'J' ? 0xf59e0b : isMatch ? 0x10b981 : 0xef4444;
          const card = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.008, 0.26),
            new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: color, emissiveIntensity: 0.35, roughness: 0.3 })
          );
          card.position.set((i - (list.length - 1) / 2) * 0.23, 0.015 + i * 0.004, 0);
          card.rotation.y = (i - 1) * 0.12;
          card.castShadow = true;
          this.centerCardsGroup.add(card);
        });
      } else if (lastPlay && lastPlay.claimedCount > 0) {
        for (let i = 0; i < lastPlay.claimedCount; i++) {
          const card = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.008, 0.26),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45 })
          );
          card.position.set((i - (lastPlay.claimedCount - 1) / 2) * 0.14, 0.01 + i * 0.006, (i % 2) * 0.04);
          card.rotation.y = (i - 1) * 0.22;
          card.castShadow = true;
          this.centerCardsGroup.add(card);
        }
      }
    }

    spawnMuzzleSmoke(worldPos) {
      const THREE = global.THREE;
      for (let i = 0; i < 16; i++) {
        const p = new THREE.Mesh(
          new THREE.SphereGeometry(0.055 + Math.random() * 0.05, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xd1d5db, transparent: true, opacity: 0.65 })
        );
        p.position.copy(worldPos);
        p.userData.vel = new THREE.Vector3(
          (Math.random() - 0.5) * 1.4,
          0.6 + Math.random() * 1.2,
          (Math.random() - 0.5) * 1.4
        );
        p.userData.life = 1.0;
        this.scene.add(p);
        this.particles.push(p);
      }
    }

    playRussianRouletteAnim(victimIdx, dead) {
      if (!this.supported) {
        if (dead) BarSfx.playGunshot();
        else BarSfx.playDryClick();
        return;
      }
      this.rouletteAnim = {
        victimIdx,
        dead,
        t: 0,
        fired: false,
        spunSound: false
      };

      if (victimIdx === 0) {
        this.fpGunPivot.visible = true;
        this.fpGunPivot.position.set(0.32, -0.34, -0.78);
        this.fpGunPivot.rotation.set(0, 0, 0);
        if (this.fpFlashMesh) this.fpFlashMesh.material.opacity = 0;
        if (this.fpBulletMesh) {
          this.fpBulletMesh.material.opacity = 0;
          this.fpBulletMesh.position.set(0, 0.062, 0.32);
        }
        this.camPosTarget.copy(this.camPosDefault);
        this.camTargetLook.set(0, 1.15, -0.6);
      } else if (this.characters[victimIdx]) {
        const rig = this.characters[victimIdx];
        rig.tableGun.visible = false;
        rig.handGun.visible = true;
        if (rig.handFlash) rig.handFlash.material.opacity = 0;
        const pos = rig.root.position;
        this.camPosTarget.set(pos.x * 0.35, 1.95, pos.z + 1.95);
        this.camTargetLook.set(pos.x, 1.48, pos.z);
      }
    }

    endRussianRouletteAnim() {
      if (!this.rouletteAnim) return;
      const vIdx = this.rouletteAnim.victimIdx;
      if (vIdx === 0 && this.fpGunPivot) {
        this.fpGunPivot.visible = false;
        if (this.camera) this.camera.rotation.z = 0;
      } else if (this.characters[vIdx]) {
        const rig = this.characters[vIdx];
        rig.handGun.visible = false;
        rig.tableGun.visible = true;
        rig.armR.rotation.set(-0.62, 0, -0.14);
      }
      this.rouletteAnim = null;
    }

    update(dt) {
      this.clock += dt;

      // Parpadeo inquietante de la lámpara superior
      if (this.overheadSpot) {
        const flick = Math.sin(this.clock * 17) * Math.sin(this.clock * 43) > 0.88 ? 0.62 : 1.0;
        this.overheadSpot.intensity = 8.2 * flick;
      }
      this.camera.position.lerp(this.camPosTarget, Math.min(1, dt * 4.5));
      this.camLookNow.lerp(this.camTargetLook, Math.min(1, dt * 5.0));

      if (this.cameraShake > 0) {
        this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
        const s = this.cameraShake * 0.14;
        this.camera.position.x += (Math.random() - 0.5) * s;
        this.camera.position.y += (Math.random() - 0.5) * s;
      }
      this.camera.lookAt(this.camLookNow);

      // Flash de disparo 3D, bala hacia la cabeza y luz
      if (this.muzzleFlashTimer > 0) {
        this.muzzleFlashTimer -= dt;
        this.muzzleLight.intensity = Math.max(0, this.muzzleFlashTimer * 52);
        if (this.fpFlashMesh && this.fpGunPivot.visible) {
          this.fpFlashMesh.material.opacity = Math.min(1, this.muzzleFlashTimer * 7);
          const s = 1 + (0.28 - this.muzzleFlashTimer) * 11;
          this.fpFlashMesh.scale.set(s, s, s);
        }
        if (this.fpBulletMesh && this.fpGunPivot.visible) {
          this.fpBulletMesh.material.opacity = Math.min(1, this.muzzleFlashTimer * 6);
          this.fpBulletMesh.position.z += dt * 3.8;
        }
        [1, 2, 3].forEach((idx) => {
          const rig = this.characters[idx];
          if (rig && rig.handFlash && rig.handGun.visible) {
            rig.handFlash.material.opacity = Math.min(1, this.muzzleFlashTimer * 6);
            const s = 1 + (0.28 - this.muzzleFlashTimer) * 10;
            rig.handFlash.scale.set(s, s, s);
          }
        });
      } else {
        this.muzzleLight.intensity = 0;
        if (this.fpFlashMesh) this.fpFlashMesh.material.opacity = 0;
        if (this.fpBulletMesh) this.fpBulletMesh.material.opacity = 0;
        [1, 2, 3].forEach((idx) => {
          const rig = this.characters[idx];
          if (rig && rig.handFlash) rig.handFlash.material.opacity = 0;
        });
      }

      // Humo del disparo
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.userData.life -= dt * 0.9;
        p.position.addScaledVector(p.userData.vel, dt);
        p.scale.multiplyScalar(1 + dt * 1.6);
        p.material.opacity = Math.max(0, p.userData.life * 0.55);
        if (p.userData.life <= 0) {
          this.scene.remove(p);
          if (p.geometry) p.geometry.dispose();
          if (p.material) p.material.dispose();
          this.particles.splice(i, 1);
        }
      }

      // Animación de los 3 personajes 3D
      [1, 2, 3].forEach((idx) => {
        const rig = this.characters[idx];
        if (!rig) return;

        if (!rig.alive) {
          // Personaje desplomado sobre la silla tras perder la ruleta rusa
          rig.torso.rotation.x += (-0.72 - rig.torso.rotation.x) * Math.min(1, dt * 6);
          rig.torso.position.y += (0.65 - rig.torso.position.y) * Math.min(1, dt * 6);
          rig.head.rotation.x += (0.45 - rig.head.rotation.x) * Math.min(1, dt * 6);
          return;
        }

        // Respiración e inspección natural de bar
        const breath = Math.sin(this.clock * 1.9 + rig.phaseOffset) * 0.015;
        const isTurn = this.activeTurnIdx === idx && !this.rouletteAnim;
        const targetLean = isTurn ? 0.14 : 0.0;
        rig.torso.position.y = 0.92 + breath;
        rig.torso.rotation.x += (targetLean - rig.torso.rotation.x) * Math.min(1, dt * 5);

        // Mirar hacia la mesa o ligeramente a los lados con sospecha
        const lookSwing = Math.sin(this.clock * 0.8 + rig.phaseOffset) * (isTurn ? 0.06 : 0.18);
        rig.head.rotation.y += (lookSwing - rig.head.rotation.y) * Math.min(1, dt * 3);
        rig.head.rotation.x += ((isTurn ? 0.08 : 0.02) - rig.head.rotation.x) * Math.min(1, dt * 3);

        // Animación al lanzar carta a la mesa
        if (rig.throwTimer > 0) {
          rig.throwTimer -= dt;
          rig.armL.rotation.x = -1.45;
        } else {
          rig.armL.rotation.x += (-0.85 - rig.armL.rotation.x) * Math.min(1, dt * 6);
        }
      });

      // Animación de coger el revólver, girar tambor y disparar
      if (this.rouletteAnim) {
        const anim = this.rouletteAnim;
        anim.t += dt;

        if (!anim.spunSound && anim.t > 0.15) {
          anim.spunSound = true;
          BarSfx.playCylinderSpin();
        }

        if (anim.victimIdx === 0 && this.fpGunPivot) {
          // Vista 1ª persona real: levanta el SR.357 en ángulo claro, gira el tambor y dispara hacia ti
          if (anim.t < 0.55) {
            const p = Math.min(1, anim.t / 0.55);
            this.fpGunPivot.position.set(0.32 - p * 0.16, -0.34 + p * 0.22, -0.78 + p * 0.12);
            this.fpGunPivot.rotation.set(0, 0, p * 0.06);
            if (this.fpGun.userData.cylinder) this.fpGun.userData.cylinder.rotation.z += dt * 10;
          } else if (anim.t < 1.2) {
            const tremble = Math.sin(anim.t * 48) * 0.003;
            this.fpGunPivot.position.set(0.16 + tremble, -0.12 + tremble, -0.66);
            this.fpGunPivot.rotation.set(0, 0, 0.06);
            if (this.fpGun.userData.cylinder) this.fpGun.userData.cylinder.rotation.z += dt * 22;
          } else if (!anim.fired) {
            anim.fired = true;
            if (anim.dead) {
              BarSfx.playGunshot();
              this.cameraShake = 1.9;
              const worldGun = new global.THREE.Vector3();
              this.fpGunPivot.getWorldPosition(worldGun);
              this.muzzleLight.position.copy(worldGun);
              this.muzzleFlashTimer = 0.28;
              this.spawnMuzzleSmoke(worldGun);
              const bloodEl = document.getElementById('lb-blood-flash');
              if (bloodEl) {
                bloodEl.classList.add('active');
                setTimeout(() => bloodEl.classList.remove('active'), 950);
              }
            } else {
              BarSfx.playDryClick();
              this.fpGunPivot.rotation.x -= 0.14;
            }
          } else if (anim.dead) {
            // Retroceso fuerte y caída de cámara tras el disparo fatal
            this.fpGunPivot.rotation.x += dt * 1.8;
            this.fpGunPivot.position.z -= dt * 0.15;
            this.camera.rotation.z += dt * 0.35;
          } else {
            // Sobrevivió: baja el arma suavemente
            this.fpGunPivot.position.y -= dt * 0.35;
          }
        } else if (this.characters[anim.victimIdx]) {
          const rig = this.characters[anim.victimIdx];
          if (anim.t < 1.15) {
            // El personaje levanta el brazo derecho apuntándose con el revólver y gira el tambor
            const p = Math.min(1, anim.t / 0.65);
            rig.armR.rotation.x = -0.62 - p * 1.45;
            rig.armR.rotation.z = -0.14 + p * 0.62;
            rig.head.rotation.z = p * 0.16;
            if (rig.handGun.userData.cylinder) rig.handGun.userData.cylinder.rotation.z += dt * 18;
          } else if (!anim.fired) {
            anim.fired = true;
            if (anim.dead) {
              BarSfx.playGunshot();
              this.cameraShake = 1.1;
              const worldGun = new global.THREE.Vector3();
              rig.handGun.getWorldPosition(worldGun);
              this.muzzleLight.position.copy(worldGun);
              this.muzzleFlashTimer = 0.28;
              this.spawnMuzzleSmoke(worldGun);
              rig.alive = false;
            } else {
              BarSfx.playDryClick();
            }
          } else if (!anim.dead) {
            // Sobrevivió: baja el brazo con alivio
            rig.armR.rotation.x += (-0.62 - rig.armR.rotation.x) * Math.min(1, dt * 4);
            rig.armR.rotation.z += (-0.14 - rig.armR.rotation.z) * Math.min(1, dt * 4);
            rig.head.rotation.z += (0 - rig.head.rotation.z) * Math.min(1, dt * 4);
          }
        }
      }
    }
  }

  // ==================== CONTROLADOR DEL JUEGO LIAR'S BAR ====================
  class LiarsBarGame {
    constructor(host, wallet) {
      this.host = host;
      this.wallet = wallet;
      this.buyIn = 5000;
      this.stage = 'idle'; // 'idle' | 'playing' | 'reveal' | 'roulette' | 'finished'
      this.tableRank = 'A';
      this.roundNum = 0;
      this.pot = 0;
      this.players = [];
      this.turnIdx = 0;
      this.selectedIds = new Set();
      this.lastPlay = null;
      this.revealedCards = [];
      this.statusMsg = 'Entra al bar para jugar a Liar\'s Deck en 3D con revólver real.';
      this.log = [];
      this.winnerId = null;
      this.timer = null;
      this.busy = false;
      this.scene3d = null;
      this.mount();
    }

    mount() {
      if (!this.host) return;
      this.host.innerHTML = `
        <section class="panel liars-panel">
          <div class="stage-header">
            <div class="studio-tag">
              <span class="live-dot small"></span>
              <span>LIAR'S BAR 3D • WEBGL REAL</span>
              <span id="lb-rank-badge" class="phase-badge phase-betting">Objetivo: ${RANK_LABEL[this.tableRank]}</span>
            </div>
            <div class="wheel-meta-right">
              <span class="wheel-title">BOTE: <strong id="lb-pot-text" class="gold">${formatEuro(this.buyIn * 4)}</strong></span>
            </div>
          </div>

          <div class="lb-3d-viewport">
            <canvas id="lb-webgl-canvas" class="lb-webgl-canvas"></canvas>
            <div id="lb-blood-flash" class="lb-blood-flash"></div>
            <div id="lb-hud-overlay" class="lb-hud-overlay"></div>
          </div>
        </section>
      `;

      const canvas = this.host.querySelector('#lb-webgl-canvas');
      this.scene3d = new LiarsBarScene3D(canvas);
      global.addEventListener('resize', () => {
        if (this.scene3d) this.scene3d.resize();
      });
      this.render();
    }

    clearTimer() {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    }

    alivePlayers() {
      return this.players.filter((p) => p.alive);
    }

    pushLog(text) {
      this.log.unshift(text);
      if (this.log.length > 5) this.log.length = 5;
    }

    setRemoteRoom(roomState, mpClient) {
      if (!roomState || roomState.mode !== 'liarsbar' || !roomState.liarsbar) {
        const had = Boolean(this.remoteRoom);
        this.remoteRoom = null;
        this.mpClient = null;
        this.lastRemoteRouletteId = null;
        this.lastRemoteStage = '';
        if (had) {
          this.stage = 'idle';
          this.players = [];
          this.render();
        }
        return;
      }
      this.remoteRoom = roomState;
      this.mpClient = mpClient;
      const lb = roomState.liarsbar;
      const rPlayers = roomState.players || [];
      const youIdx = Math.max(0, rPlayers.findIndex((p) => p.id === roomState.youId));

      // Reordenar asientos para que tú seas siempre el índice 0 y tus amigos los índices 1..3
      const ordered = [];
      for (let offset = 0; offset < rPlayers.length; offset++) {
        const rp = rPlayers[(youIdx + offset) % rPlayers.length];
        ordered.push({
          id: rp.id,
          name: offset === 0 ? 'Tú' : rp.name,
          isHuman: offset === 0,
          alive: rp.lbAlive !== false,
          hand: offset === 0 ? (rp.lbHand || []) : Array.from({ length: rp.lbCardCount || 0 }, () => ({ id: 'x', rank: 'A' })),
          chambersUsed: rp.lbChambersUsed || 0,
          lastAction: rp.lbAction || ''
        });
      }
      // Mapear índices del servidor (turnIdx, lastPlay.playerIdx) al orden local centrado en ti
      const mapIdx = (srvIdx) => {
        if (typeof srvIdx !== 'number' || srvIdx < 0 || rPlayers.length === 0) return 0;
        return (srvIdx - youIdx + rPlayers.length) % rPlayers.length;
      };

      this.players = ordered;
      this.stage = lb.stage || 'idle';
      this.buyIn = lb.buyIn || this.buyIn;
      this.pot = lb.pot || 0;
      this.tableRank = lb.tableRank || 'A';
      this.roundNum = lb.roundNum || 0;
      this.turnIdx = mapIdx(lb.turnIdx);
      this.lastPlay = lb.lastPlay ? {
        playerIdx: mapIdx(lb.lastPlay.playerIdx),
        claimedCount: lb.lastPlay.claimedCount
      } : null;
      this.revealedCards = lb.revealedCards || [];
      this.statusMsg = lb.statusMsg || '';
      this.busy = this.stage === 'reveal' || this.stage === 'roulette';

      // Ocultar muñecos sobrantes si solo hay 2 o 3 amigos en la sala
      if (this.scene3d && this.scene3d.characters) {
        [1, 2, 3].forEach((slotIdx) => {
          const rig = this.scene3d.characters[slotIdx];
          if (rig && rig.root) {
            const present = Boolean(this.players[slotIdx]);
            rig.root.visible = present;
            if (rig.tableGun) rig.tableGun.visible = present && this.stage !== 'roulette';
          }
        });
      }

      if (this.stage === 'reveal' && this.lastRemoteStage !== 'reveal') {
        BarSfx.playAccuseSting();
      }
      this.lastRemoteStage = this.stage;

      if (lb.rouletteEvent && lb.rouletteEvent.id && lb.rouletteEvent.id !== this.lastRemoteRouletteId) {
        this.lastRemoteRouletteId = lb.rouletteEvent.id;
        const localVictimIdx = mapIdx(lb.rouletteEvent.victimIdx);
        BarSfx.playHeartbeat();
        if (this.scene3d) {
          this.scene3d.playRussianRouletteAnim(localVictimIdx, Boolean(lb.rouletteEvent.dead));
        }
      } else if (this.stage !== 'roulette' && this.scene3d) {
        this.scene3d.endRussianRouletteAnim();
      }

      this.render();
    }

    startGame(entry = this.buyIn) {
      BarSfx.preloadGunshot();
      BarSfx.getCtx();
      if (this.remoteRoom && this.mpClient) {
        this.mpClient.sendAction('lb_start', { buyIn: entry });
        return;
      }
      if (this.scene3d && this.scene3d.characters) {
        [1, 2, 3].forEach((idx) => {
          const rig = this.scene3d.characters[idx];
          if (rig && rig.root) rig.root.visible = true;
        });
      }
      this.clearTimer();
      if (this.scene3d) this.scene3d.endRussianRouletteAnim();
      const stake = Math.max(500, Number(entry) || 5000);
      if (this.wallet && this.wallet.getBalance() < stake) {
        this.statusMsg = `Necesitas ${formatEuro(stake)} para entrar a esta mesa.`;
        this.render();
        return;
      }
      this.buyIn = stake;
      if (this.wallet && this.wallet.adjustBalance) this.wallet.adjustBalance(-stake);
      this.pot = stake * 4;
      this.roundNum = 0;
      this.winnerId = null;
      this.log = [];
      this.players = [
        { id: 'you', name: 'Tú', isHuman: true, alive: true, hand: [], chambersUsed: 0, bulletAt: 1 + Math.floor(Math.random() * 6), lastAction: '' },
        { id: 'bot1', name: 'Víctor', isHuman: false, alive: true, hand: [], chambersUsed: 0, bulletAt: 1 + Math.floor(Math.random() * 6), lastAction: '' },
        { id: 'bot2', name: 'Mara', isHuman: false, alive: true, hand: [], chambersUsed: 0, bulletAt: 1 + Math.floor(Math.random() * 6), lastAction: '' },
        { id: 'bot3', name: 'Bruno', isHuman: false, alive: true, hand: [], chambersUsed: 0, bulletAt: 1 + Math.floor(Math.random() * 6), lastAction: '' }
      ];
      if (this.scene3d) {
        [1, 2, 3].forEach((idx) => {
          const rig = this.scene3d.characters[idx];
          if (rig) {
            rig.alive = true;
            rig.torso.rotation.set(0, 0, 0);
            rig.torso.position.y = 0.92;
            rig.head.rotation.set(0, 0, 0);
            rig.tableGun.visible = true;
            rig.handGun.visible = false;
          }
        });
      }
      this.pushLog(`Mesa abierta • Bote ${formatEuro(this.pot)}`);
      this.startRound();
    }

    startRound() {
      this.clearTimer();
      if (this.scene3d) this.scene3d.endRussianRouletteAnim();
      const alive = this.alivePlayers();
      if (alive.length <= 1) {
        this.finishMatch(alive[0] || this.players[0]);
        return;
      }
      this.roundNum++;
      this.stage = 'playing';
      this.busy = false;
      this.tableRank = RANKS[Math.floor(Math.random() * RANKS.length)];
      this.lastPlay = null;
      this.revealedCards = [];
      this.selectedIds.clear();

      const deck = buildDeck();
      this.players.forEach((p) => {
        p.hand = p.alive ? deck.splice(0, 5) : [];
        p.lastAction = p.alive ? '' : '☠️ Eliminado';
      });

      const firstAlive = this.players.findIndex((p) => p.alive);
      this.turnIdx = firstAlive >= 0 ? firstAlive : 0;
      this.statusMsg = `Ronda ${this.roundNum}: Mesa de ${RANK_LABEL[this.tableRank]}. Empieza ${this.players[this.turnIdx].name}.`;
      this.pushLog(`Ronda ${this.roundNum}: ${RANK_LABEL[this.tableRank]}`);
      this.render();
      this.maybeScheduleBot();
    }

    nextActiveIdx(fromIdx) {
      const len = this.players.length;
      for (let step = 1; step <= len; step++) {
        const idx = (fromIdx + step) % len;
        if (this.players[idx].alive && this.players[idx].hand.length > 0) {
          return idx;
        }
      }
      return -1;
    }

    toggleCard(cardId) {
      if (this.stage !== 'playing' || this.busy) return;
      const cur = this.players[this.turnIdx];
      if (!cur || !cur.isHuman) return;
      if (this.selectedIds.has(cardId)) {
        this.selectedIds.delete(cardId);
      } else if (this.selectedIds.size < 3) {
        this.selectedIds.add(cardId);
      }
      this.render();
    }

    playSelected() {
      BarSfx.preloadGunshot();
      if (this.stage !== 'playing' || this.busy) return;
      const cur = this.players[this.turnIdx];
      if (!cur || !cur.isHuman || this.selectedIds.size === 0) return;
      if (this.remoteRoom && this.mpClient) {
        const cardIds = [...this.selectedIds];
        this.selectedIds.clear();
        BarSfx.playCardSlap(cardIds.length);
        this.mpClient.sendAction('lb_play', { cardIds });
        return;
      }
      const cards = cur.hand.filter((c) => this.selectedIds.has(c.id));
      cur.hand = cur.hand.filter((c) => !this.selectedIds.has(c.id));
      this.selectedIds.clear();
      this.commitPlay(this.turnIdx, cards);
    }

    commitPlay(playerIdx, cards) {
      const p = this.players[playerIdx];
      this.lastPlay = { playerIdx, cards, claimedCount: cards.length };
      p.lastAction = `Echó ${cards.length} ("${this.tableRank}")`;
      this.statusMsg = `${p.name} echó ${cards.length} carta${cards.length > 1 ? 's' : ''} ("${this.tableRank}").`;
      this.pushLog(`${p.name}: ${cards.length}× ${this.tableRank}`);
      BarSfx.playCardSlap(cards.length);
      if (this.scene3d) this.scene3d.notifyThrow(playerIdx);

      const next = this.nextActiveIdx(playerIdx);
      if (next === -1 || next === playerIdx) {
        // El siguiente jugador vivo (sin cartas) desafía automáticamente la última jugada
        let challenger = playerIdx;
        for (let step = 1; step < this.players.length; step++) {
          const cand = (playerIdx + step) % this.players.length;
          if (this.players[cand].alive) {
            challenger = cand;
            break;
          }
        }
        this.callLiar(challenger);
        return;
      }
      this.turnIdx = next;
      this.render();
      this.maybeScheduleBot();
    }

    callLiar(accuserIdx = this.turnIdx) {
      BarSfx.preloadGunshot();
      if (this.stage !== 'playing' || !this.lastPlay || this.busy) return;
      if (this.remoteRoom && this.mpClient) {
        this.mpClient.sendAction('lb_liar', {});
        return;
      }
      this.busy = true;
      this.clearTimer();
      this.stage = 'reveal';

      const accuser = this.players[accuserIdx];
      const target = this.players[this.lastPlay.playerIdx];
      this.revealedCards = this.lastPlay.cards.slice();

      const hasLie = this.revealedCards.some((c) => c.rank !== this.tableRank && c.rank !== 'J');
      const victimIdx = hasLie ? this.lastPlay.playerIdx : accuserIdx;

      accuser.lastAction = '¡MENTIROSO!';
      this.statusMsg = hasLie
        ? `MENTIRA DETECTADA. ${target.name} debe coger el revólver.`
        : `ACUSACIÓN FALLIDA. ${accuser.name} debe coger el revólver.`;
      this.pushLog(`${accuser.name}: «MENTIROSO»`);
      BarSfx.playAccuseSting();
      this.render();

      this.timer = setTimeout(() => {
        this.triggerRussianRoulette(victimIdx);
      }, 1750);
    }

    triggerRussianRoulette(victimIdx) {
      this.stage = 'roulette';
      this.turnIdx = victimIdx;
      const victim = this.players[victimIdx];
      victim.chambersUsed++;
      const dead = victim.chambersUsed >= victim.bulletAt;

      if (this.scene3d) {
        this.scene3d.playRussianRouletteAnim(victimIdx, dead);
      }

      this.statusMsg = `${victim.name} coge el revólver y gira el tambor...`;
      BarSfx.playHeartbeat();
      this.render();

      // El disparo ocurre a los 1.25s de animación
      this.timer = setTimeout(() => {
        if (dead) {
          victim.alive = false;
          victim.lastAction = 'ELIMINADO';
          this.statusMsg = `DISPARO FATAL. ${victim.name} ha muerto en la mesa.`;
          this.pushLog(`${victim.name} eliminado (${victim.chambersUsed}/6)`);
        } else {
          victim.lastAction = `*Clic* (${victim.chambersUsed}/6)`;
          this.statusMsg = `*Clic* en vacío... ${victim.name} sobrevive (${victim.chambersUsed}/6).`;
          this.pushLog(`${victim.name} sobrevive (${victim.chambersUsed}/6)`);
        }
        this.render();

        this.timer = setTimeout(() => {
          if (this.scene3d) this.scene3d.endRussianRouletteAnim();
          const alive = this.alivePlayers();
          if (alive.length <= 1 || !this.players[0].alive) {
            this.finishMatch(alive[0] || this.players[0]);
          } else {
            this.startRound();
          }
        }, 1600);
      }, 1250);
    }

    finishMatch(winner) {
      this.clearTimer();
      if (this.scene3d) this.scene3d.endRussianRouletteAnim();
      this.stage = 'finished';
      this.busy = false;
      this.winnerId = winner ? winner.id : null;
      const userWon = winner && winner.isHuman;

      if (userWon && this.wallet) {
        if (this.wallet.adjustBalance) this.wallet.adjustBalance(this.pot, this.pot);
        if (this.wallet.recordGameStat) this.wallet.recordGameStat(true, this.pot, this.buyIn, "Liar's Bar");
        if (App.showBigWinBanner) App.showBigWinBanner("🔫 ¡SUPERVIVIENTE LIAR'S BAR!", this.pot);
        this.statusMsg = `🏆 ¡Has sobrevivido! Ganas ${formatEuro(this.pot)}.`;
      } else if (this.wallet) {
        if (this.wallet.recordGameStat) this.wallet.recordGameStat(false, 0, this.buyIn, "Liar's Bar");
        this.statusMsg = `☠️ Has caído. Ganador: ${winner ? winner.name : 'Rival'} (${formatEuro(this.pot)}).`;
      }
      this.render();
    }

    maybeScheduleBot() {
      if (this.stage !== 'playing' || this.busy) return;
      const cur = this.players[this.turnIdx];
      if (!cur || cur.isHuman || !cur.alive) return;
      this.clearTimer();
      this.timer = setTimeout(() => this.runBotTurn(), 1150);
    }

    runBotTurn() {
      if (this.stage !== 'playing' || this.busy) return;
      const bot = this.players[this.turnIdx];
      if (!bot || bot.isHuman || !bot.alive) return;

      if (this.lastPlay && this.lastPlay.playerIdx !== this.turnIdx) {
        const claimed = this.lastPlay.claimedCount;
        const myTruth = bot.hand.filter((c) => c.rank === this.tableRank || c.rank === 'J').length;
        let callChance = 0.14;
        if (claimed === 3) callChance = 0.56;
        else if (claimed === 2) callChance = 0.30;
        if (myTruth >= 3) callChance += 0.22;
        else if (myTruth >= 2) callChance += 0.08;
        if (bot.hand.length === 0) callChance = 1;

        if (Math.random() < callChance) {
          this.callLiar(this.turnIdx);
          return;
        }
      }

      const truthCards = bot.hand.filter((c) => c.rank === this.tableRank || c.rank === 'J');
      const lieCards = bot.hand.filter((c) => c.rank !== this.tableRank && c.rank !== 'J');
      let chosen = [];

      if (truthCards.length > 0 && Math.random() < 0.72) {
        const cnt = Math.min(truthCards.length, Math.random() < 0.38 ? 2 : 1);
        chosen = truthCards.slice(0, cnt);
      } else if (lieCards.length > 0) {
        const cnt = Math.min(lieCards.length, Math.random() < 0.25 ? 2 : 1);
        chosen = lieCards.slice(0, cnt);
      } else {
        chosen = bot.hand.slice(0, 1);
      }

      const ids = new Set(chosen.map((c) => c.id));
      bot.hand = bot.hand.filter((c) => !ids.has(c.id));
      this.commitPlay(this.turnIdx, chosen);
    }

    render() {
      if (!this.host) return;
      const overlay = this.host.querySelector('#lb-hud-overlay');
      const rankBadge = this.host.querySelector('#lb-rank-badge');
      const potText = this.host.querySelector('#lb-pot-text');
      if (rankBadge) rankBadge.textContent = `Objetivo: ${RANK_LABEL[this.tableRank]}`;
      if (potText) potText.textContent = formatEuro(this.pot || this.buyIn * 4);

      if (this.scene3d) {
        this.scene3d.resize();
        this.scene3d.syncState(this.players, this.turnIdx, this.stage, this.lastPlay, this.revealedCards, this.tableRank);
      }

      if (!overlay) return;
      const cur = this.players[this.turnIdx];
      const isMyTurn = this.stage === 'playing' && cur && cur.isHuman && !this.busy;
      const canCallLiar = isMyTurn && this.lastPlay && this.lastPlay.playerIdx !== this.turnIdx;
      const you = this.players[0] || { hand: [], chambersUsed: 0, alive: true };
      const bots = this.players.slice(1);

      const handArr = you.hand || [];
      const handMid = (handArr.length - 1) / 2;
      const fannedHandHtml = handArr.map((c, i) => {
        const offset = i - handMid;
        const rot = offset * 8;
        const drop = Math.abs(offset) * 9;
        return `
          <button class="lb-card hand-card lb-fan-card ${this.selectedIds.has(c.id) ? 'selected' : ''} ${c.rank === 'J' ? 'joker' : ''}" data-lb-card="${c.id}" type="button" ${!isMyTurn ? 'disabled' : ''} style="--fan-rot:${rot}deg; --fan-y:${drop}px;">
            <span class="lb-card-corner">${c.rank === 'J' ? '🃏' : c.rank}</span>
            <span class="lb-card-big">${RANK_SYM[c.rank]}</span>
            <small>${c.rank === 'J' ? 'Comodín' : c.rank}</small>
          </button>
        `;
      }).join('');

      const revealBanner = (this.stage === 'reveal' || this.stage === 'roulette') && this.revealedCards.length > 0
        ? `<div class="lb-reveal-strip">${this.revealedCards.map((c) => `<span class="lb-rev-pill ${c.rank === this.tableRank || c.rank === 'J' ? 'ok' : 'bad'}">${RANK_SYM[c.rank]}</span>`).join('')}</div>`
        : '';

      overlay.innerHTML = `
        <div class="lb-top-plates">
          ${bots.map((b, i) => {
            const idx = i + 1;
            const active = this.stage === 'playing' && this.turnIdx === idx && b.alive;
            return `
              <div class="lb-plate ${!b.alive ? 'dead' : ''} ${active ? 'is-turn' : ''}">
                <div class="lb-plate-row"><strong>${b.name}</strong><span class="lb-gun">${b.chambersUsed}/6</span></div>
                <div class="lb-plate-sub">${b.alive ? `${b.hand.length} cartas` : 'ELIMINADO'}${b.lastAction ? ` • ${b.lastAction}` : ''}</div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="lb-center-hud">
          ${revealBanner}
          <div class="lb-status-pill">${this.statusMsg}</div>
        </div>

        <div class="lb-bottom-hud">
          ${handArr.length > 0 && this.stage !== 'roulette' ? `<div class="lb-hand lb-hand-fan">${fannedHandHtml}</div>` : ''}
          <div class="lb-you-hud">
            <strong>Tú</strong>
            <span class="lb-gun">${you.chambersUsed || 0}/6</span>
            <small>${this.stage === 'playing' ? (isMyTurn ? 'Tu turno: elige 1–3 cartas' : 'Esperando al rival...') : (you.alive ? 'En mesa' : 'ELIMINADO')}</small>
          </div>
          <div class="lb-controls">
            ${this.stage === 'idle' || this.stage === 'finished' ? `
              <div class="lb-buyins">
                ${BUYINS.map((v) => `<button class="tourney-buyin-btn ${this.buyIn === v ? 'active' : ''}" data-lb-buyin="${v}" type="button">${formatEuro(v)}</button>`).join('')}
              </div>
              <button id="btn-lb-start" class="btn btn-spin" type="button">${this.stage === 'finished' ? 'Nueva partida' : 'Sentarse a la mesa'} (${formatEuro(this.buyIn)})</button>
            ` : `
              <div class="lb-action-row">
                <button id="btn-lb-play" class="btn btn-gold" type="button" ${!isMyTurn || this.selectedIds.size === 0 ? 'disabled' : ''}>
                  Echar ${this.selectedIds.size || ''} carta${this.selectedIds.size === 1 ? '' : 's'} ("${this.tableRank}")
                </button>
                <button id="btn-lb-liar" class="btn btn-danger-subtle" type="button" ${!canCallLiar ? 'disabled' : ''}>
                  ¡MENTIROSO!
                </button>
              </div>
            `}
          </div>
        </div>
      `;

      overlay.querySelectorAll('[data-lb-buyin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.buyIn = Number(btn.dataset.lbBuyin) || 5000;
          this.render();
        });
      });
      const startBtn = overlay.querySelector('#btn-lb-start');
      if (startBtn) startBtn.addEventListener('click', () => this.startGame(this.buyIn));

      overlay.querySelectorAll('[data-lb-card]').forEach((btn) => {
        btn.addEventListener('click', () => this.toggleCard(btn.dataset.lbCard));
      });
      const playBtn = overlay.querySelector('#btn-lb-play');
      if (playBtn) playBtn.addEventListener('click', () => this.playSelected());
      const liarBtn = overlay.querySelector('#btn-lb-liar');
      if (liarBtn) liarBtn.addEventListener('click', () => this.callLiar(this.turnIdx));
    }
  }

  App.LiarsBarGame = LiarsBarGame;
})(window);
