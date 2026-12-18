(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});

  /**
   * Motor de sonido procedural limpio y cálido con Web Audio API.
   * Utiliza ruido filtrado, resonancias de madera/cerámica y eco suave sin ondas agresivas.
   */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.chimeBus = null;
      this.noiseBuffer = null;
      this.enabled = true;
    }

    ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        // Compresor suave para mantener el audio siempre limpio sin saturar
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.005;
        comp.release.value = 0.15;

        this.master = this.ctx.createGain();
        this.master.gain.value = 0.85;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);

        // Bus con eco cálido para premios y depósitos
        this.chimeBus = this.ctx.createGain();
        this.chimeBus.gain.value = 1.0;
        this.chimeBus.connect(this.master);

        const delay = this.ctx.createDelay(0.5);
        delay.delayTime.value = 0.13;
        const fb = this.ctx.createGain();
        fb.gain.value = 0.24;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2400;

        this.chimeBus.connect(delay);
        delay.connect(lp);
        lp.connect(fb);
        fb.connect(delay);
        lp.connect(this.master);

        // Buffer de ruido blanco reutilizable para impactos y rozamiento de la bola
        const len = Math.floor(this.ctx.sampleRate * 1.2);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
    }

    /**
     * Clic seco y limpio de ficha de ruleta online (sin barrido de tono).
     */
    triggerClayChipClick(time, gainScale = 1, pitchOffset = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      // 1) Clic corto y nítido de ficha sobre el paño
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const freq = 1850 + pitchOffset * 0.5 + Math.random() * 90;
      osc.frequency.setValueAtTime(freq, time);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.9, time + 0.01);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.085 * gainScale, time + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.012);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(time);
      osc.stop(time + 0.015);

      // 2) Golpe breve de madera/tapete
      const thud = ctx.createOscillator();
      const tg = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(160, time);
      thud.frequency.exponentialRampToValueAtTime(95, time + 0.014);
      tg.gain.setValueAtTime(0.075 * gainScale, time);
      tg.gain.exponentialRampToValueAtTime(0.0008, time + 0.016);
      thud.connect(tg);
      tg.connect(this.master);
      thud.start(time);
      thud.stop(time + 0.018);
    }

    playChipPlace() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this.triggerClayChipClick(ctx.currentTime, 1.0, 0);
    }

    playChipRemove() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1450, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.045);

      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    /**
     * Sonido limpio y realista del crupier impulsando el rotor y deslizando la bola por el carril de madera.
     */
    playSpinLaunch() {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const now = ctx.currentTime;

      // Rozamiento sedoso de la bola entrando en el carril
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.4;
      filter.frequency.setValueAtTime(360, now);
      filter.frequency.exponentialRampToValueAtTime(1180, now + 0.35);
      filter.frequency.exponentialRampToValueAtTime(520, now + 0.85);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      noise.start(now);
      noise.stop(now + 0.95);

      // Impulso suave de madera del cilindro
      const thump = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(135, now + 0.05);
      thump.frequency.exponentialRampToValueAtTime(68, now + 0.24);
      thumpGain.gain.setValueAtTime(0.001, now + 0.05);
      thumpGain.gain.linearRampToValueAtTime(0.11, now + 0.08);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      thump.connect(thumpGain);
      thumpGain.connect(this.master);
      thump.start(now + 0.05);
      thump.stop(now + 0.28);
    }

    /**
     * Tic limpio de bola de marfil sobre madera y latón (sin onda cuadrada agresiva).
     */
    playBallTick(intensity = 0.5) {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const now = ctx.currentTime;

      const level = Math.max(0.12, Math.min(1, intensity));

      // Cuerpo corto tipo madera/marfil
      const pop = ctx.createOscillator();
      const popGain = ctx.createGain();
      pop.type = 'sine';
      const f0 = 880 + Math.random() * 190;
      pop.frequency.setValueAtTime(f0, now);
      pop.frequency.exponentialRampToValueAtTime(360, now + 0.015);

      popGain.gain.setValueAtTime(0.055 * level, now);
      popGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.018);

      pop.connect(popGain);
      popGain.connect(this.master);
      pop.start(now);
      pop.stop(now + 0.02);

      // Chispazo breve de contacto limpio
      const clickNoise = ctx.createBufferSource();
      clickNoise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2300 + Math.random() * 400;
      bp.Q.value = 4.2;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.045 * level, now);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.014);

      clickNoise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.master);
      clickNoise.start(now);
      clickNoise.stop(now + 0.016);
    }

    /**
     * Sonido emocionante y cálido al ganar (arpegio armónico con cola envolvente).
     */
    playWin(isBigWin = false) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // Arpegio Do mayor 9 (luminoso, elegante y agradable)
      const notes = isBigWin
        ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98]
        : [523.25, 659.25, 783.99, 987.77, 1174.66];

      notes.forEach((freq, idx) => {
        const start = now + idx * 0.072;

        // Tono principal cálido
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(freq, start);

        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2, start); // armónico suave a la octava

        const g2 = ctx.createGain();
        g2.gain.value = 0.22;

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3400, start);
        filter.frequency.exponentialRampToValueAtTime(1400, start + 0.55);

        gain.gain.setValueAtTime(0.0008, start);
        gain.gain.linearRampToValueAtTime(0.11, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.62);

        osc1.connect(filter);
        osc2.connect(g2);
        g2.connect(filter);
        filter.connect(gain);
        gain.connect(this.chimeBus);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(start + 0.65);
        osc2.stop(start + 0.65);
      });
    }

    playCashier() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      [659.25, 987.77].forEach((freq, idx) => {
        const start = now + idx * 0.065;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.09, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.28);

        osc.connect(gain);
        gain.connect(this.chimeBus);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    }

    /**
     * Sonido realista de cartas deslizándose y abriéndose sobre el tapete (estilo PokerStars).
     */
    playCardDeal(count = 2) {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const base = ctx.currentTime;
      const n = Math.max(1, Math.min(6, count));

      for (let i = 0; i < n; i++) {
        const t = base + i * 0.075;
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 1.9;
        bp.frequency.setValueAtTime(1150, t);
        bp.frequency.exponentialRampToValueAtTime(3200, t + 0.045);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.075);

        noise.connect(bp);
        bp.connect(g);
        g.connect(this.master);
        noise.start(t);
        noise.stop(t + 0.082);

        // Chispazo de cartulina al caer
        const snap = ctx.createOscillator();
        const sg = ctx.createGain();
        snap.type = 'triangle';
        snap.frequency.setValueAtTime(380 + i * 25, t + 0.032);
        snap.frequency.exponentialRampToValueAtTime(140, t + 0.06);
        sg.gain.setValueAtTime(0.035, t + 0.032);
        sg.gain.exponentialRampToValueAtTime(0.0008, t + 0.065);
        snap.connect(sg);
        sg.connect(this.master);
        snap.start(t + 0.032);
        snap.stop(t + 0.07);
      }
    }

    playCardFlip(count = 1) {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const base = ctx.currentTime;
      const n = Math.max(1, Math.min(3, count));

      for (let i = 0; i < n; i++) {
        const t = base + i * 0.095;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 2.6;
        bp.frequency.setValueAtTime(2200, t);
        bp.frequency.exponentialRampToValueAtTime(4200, t + 0.035);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.065);

        src.connect(bp);
        bp.connect(g);
        g.connect(this.master);
        src.start(t);
        src.stop(t + 0.07);
      }
    }

    /**
     * Cascada seca y realista de fichas de arcilla estilo PokerStars al apostar o subir.
     */
    playChipToss(chipCount = 3) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const base = ctx.currentTime;
      const count = Math.max(2, Math.min(4, chipCount));

      for (let i = 0; i < count; i++) {
        const t = base + i * 0.036;
        const scale = 0.92 - i * 0.12;
        this.triggerClayChipClick(t, scale, i * 110);
      }
    }

    playPotSweep() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const base = ctx.currentTime;
      for (let i = 0; i < 5; i++) {
        const t = base + i * 0.035;
        this.triggerClayChipClick(t, 0.72, i * 85);
      }
    }

    playCheckTap() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const base = ctx.currentTime;
      [0, 0.115].forEach((offset) => {
        const t = base + offset;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(195, t);
        osc.frequency.exponentialRampToValueAtTime(75, t + 0.045);
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.06);
      });
    }

    playFoldSwish() {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(1800, t);
      bp.frequency.exponentialRampToValueAtTime(520, t + 0.11);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(t);
      src.stop(t + 0.13);
    }

    playLuckyDropFanfare() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const base = ctx.currentTime;
      // Melodía festiva de fanfarria (Do mayor ascendente + acorde final brillante)
      const melody = [
        [523.25, 0.0, 0.14],
        [659.25, 0.11, 0.14],
        [783.99, 0.22, 0.14],
        [1046.5, 0.34, 0.22],
        [783.99, 0.54, 0.14],
        [1046.5, 0.68, 0.45],
        [1318.5, 0.72, 0.55],
        [1567.98, 0.76, 0.65]
      ];
      melody.forEach(([freq, offset, dur]) => {
        const t = base + offset;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
        osc.connect(g);
        g.connect(this.chimeBus);
        osc.start(t);
        osc.stop(t + dur + 0.04);
      });
    }

    playChatPing() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(1174, t + 0.08);
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.15);
    }

    playCustomAudioFile(file) {
      if (!file) return false;
      this.stopAmbientMusic();
      if (!this.customAudio) {
        this.customAudio = new Audio();
        this.customAudio.loop = true;
        this.customAudio.volume = 0.28;
      }
      if (this.customAudioUrl) {
        try { URL.revokeObjectURL(this.customAudioUrl); } catch (_) {}
      }
      this.customAudioUrl = URL.createObjectURL(file);
      this.customAudio.src = this.customAudioUrl;
      this.musicTrack = 'custom_file';
      this.musicOn = true;
      this.customAudio.play().catch(() => {});
      return true;
    }

    setMusicTrack(trackId) {
      this.musicTrack = trackId || 'lounge';
      if (this.musicTrack === 'off') {
        this.musicOn = false;
        this.stopAmbientMusic();
        return false;
      }
      this.musicOn = true;
      this.stopAmbientMusic();
      this.startAmbientMusic();
      return true;
    }

    toggleMusic() {
      this.musicOn = !this.musicOn;
      if (this.musicOn) {
        if (!this.musicTrack || this.musicTrack === 'off') this.musicTrack = 'lounge';
        this.startAmbientMusic();
      } else {
        this.stopAmbientMusic();
      }
      return this.musicOn;
    }

    startAmbientMusic() {
      if (this.musicTimer) return;
      const track = this.musicTrack || 'lounge';

      if (track.startsWith('minecraft_')) {
        // Melodías nostálgicas de piano y sintetizador suave inspiradas en los clásicos de Minecraft
        const mcCatalog = {
          minecraft_sweden: [
            { pad: [220.00, 329.63], notes: [[440.00, 0.0], [493.88, 0.85], [554.37, 1.7], [440.00, 2.55]] },
            { pad: [185.00, 277.18], notes: [[369.99, 0.0], [440.00, 0.9], [493.88, 1.8], [329.63, 2.7]] },
            { pad: [146.83, 220.00], notes: [[293.66, 0.0], [369.99, 0.85], [440.00, 1.7], [554.37, 2.55]] },
            { pad: [164.81, 246.94], notes: [[329.63, 0.0], [493.88, 0.95], [440.00, 1.9], [369.99, 2.8]] }
          ],
          minecraft_wethands: [
            { pad: [220.00, 277.18], notes: [[440.00, 0.0], [554.37, 0.55], [659.25, 1.1], [493.88, 1.8], [440.00, 2.5]] },
            { pad: [185.00, 220.00], notes: [[369.99, 0.0], [440.00, 0.55], [554.37, 1.1], [493.88, 1.8], [369.99, 2.5]] },
            { pad: [146.83, 220.00], notes: [[293.66, 0.0], [369.99, 0.55], [440.00, 1.1], [554.37, 1.85], [440.00, 2.55]] },
            { pad: [164.81, 246.94], notes: [[329.63, 0.0], [415.30, 0.6], [493.88, 1.2], [659.25, 1.95], [554.37, 2.6]] }
          ],
          minecraft_subwoofer: [
            { pad: [196.00, 293.66], notes: [[587.33, 0.0], [523.25, 0.95], [493.88, 1.9], [392.00, 2.75]] },
            { pad: [174.61, 261.63], notes: [[523.25, 0.0], [440.00, 0.95], [392.00, 1.9], [349.23, 2.75]] },
            { pad: [146.83, 220.00], notes: [[440.00, 0.0], [392.00, 0.95], [349.23, 1.9], [329.63, 2.75]] },
            { pad: [130.81, 196.00], notes: [[392.00, 0.0], [329.63, 0.95], [293.66, 1.9], [261.63, 2.75]] }
          ],
          minecraft_livingmice: [
            { pad: [164.81, 246.94], notes: [[329.63, 0.0], [392.00, 0.85], [493.88, 1.75], [659.25, 2.6]] },
            { pad: [130.81, 196.00], notes: [[261.63, 0.0], [329.63, 0.85], [392.00, 1.75], [523.25, 2.6]] },
            { pad: [146.83, 220.00], notes: [[293.66, 0.0], [349.23, 0.85], [440.00, 1.75], [587.33, 2.6]] },
            { pad: [196.00, 293.66], notes: [[392.00, 0.0], [493.88, 0.9], [587.33, 1.8], [493.88, 2.65]] }
          ],
          minecraft_haggstrom: [
            { pad: [174.61, 261.63], notes: [[349.23, 0.0], [440.00, 0.6], [523.25, 1.2], [659.25, 1.8], [523.25, 2.5]] },
            { pad: [196.00, 293.66], notes: [[392.00, 0.0], [493.88, 0.6], [587.33, 1.2], [698.46, 1.8], [587.33, 2.5]] },
            { pad: [220.00, 329.63], notes: [[440.00, 0.0], [523.25, 0.6], [659.25, 1.2], [783.99, 1.8], [659.25, 2.5]] },
            { pad: [164.81, 246.94], notes: [[329.63, 0.0], [440.00, 0.7], [493.88, 1.4], [523.25, 2.1], [440.00, 2.75]] }
          ],
          minecraft_aria: [
            // Patrón rápido hipnótico estilo marimba/handpan en Do menor (C4-Eb4-G4-Bb4-D5-Eb5)
            { pad: [130.81, 196.00], fast: true, notes: [[261.63, 0.0], [311.13, 0.19], [392.00, 0.38], [466.16, 0.57], [587.33, 0.76], [622.25, 0.95], [587.33, 1.14], [466.16, 1.33], [392.00, 1.52], [311.13, 1.71], [392.00, 1.90], [466.16, 2.09], [587.33, 2.28], [622.25, 2.47], [783.99, 2.66], [622.25, 2.85]] },
            { pad: [155.56, 233.08], fast: true, notes: [[311.13, 0.0], [392.00, 0.19], [466.16, 0.38], [587.33, 0.57], [622.25, 0.76], [783.99, 0.95], [622.25, 1.14], [587.33, 1.33], [466.16, 1.52], [392.00, 1.71], [466.16, 1.90], [587.33, 2.09], [622.25, 2.28], [587.33, 2.47], [466.16, 2.66], [392.00, 2.85]] },
            { pad: [103.83, 155.56], fast: true, notes: [[207.65, 0.0], [261.63, 0.19], [311.13, 0.38], [392.00, 0.57], [523.25, 0.76], [622.25, 0.95], [523.25, 1.14], [392.00, 1.33], [311.13, 1.52], [261.63, 1.71], [311.13, 1.90], [392.00, 2.09], [523.25, 2.28], [622.25, 2.47], [783.99, 2.66], [523.25, 2.85]] },
            { pad: [116.54, 174.61], fast: true, notes: [[233.08, 0.0], [293.66, 0.19], [349.23, 0.38], [466.16, 0.57], [587.33, 0.76], [698.46, 0.95], [587.33, 1.14], [466.16, 1.33], [349.23, 1.52], [293.66, 1.71], [349.23, 1.90], [466.16, 2.09], [587.33, 2.28], [466.16, 2.47], [392.00, 2.66], [349.23, 2.85]] }
          ]
        };
        const phrases = track === 'minecraft_mix'
          ? Object.values(mcCatalog).flat()
          : (mcCatalog[track] || mcCatalog.minecraft_sweden);
        let step = 0;
        const playPhrase = () => {
          if (!this.musicOn) return;
          const ctx = this.ensureContext();
          if (!ctx) return;
          const now = ctx.currentTime;
          const ph = phrases[step % phrases.length];
          step++;

          ph.pad.forEach((pFreq) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(pFreq, now);
            g.gain.setValueAtTime(0.0004, now);
            g.gain.linearRampToValueAtTime(0.014, now + 0.8);
            g.gain.exponentialRampToValueAtTime(0.0004, now + 3.4);
            osc.connect(g);
            g.connect(this.master);
            osc.start(now);
            osc.stop(now + 3.5);
          });

          ph.notes.forEach(([nFreq, offset]) => {
            const t0 = now + offset;
            const osc = ctx.createOscillator();
            const filt = ctx.createBiquadFilter();
            const g = ctx.createGain();
            osc.type = ph.fast ? 'sine' : 'triangle';
            osc.frequency.setValueAtTime(nFreq, t0);
            filt.type = 'lowpass';
            filt.frequency.setValueAtTime(ph.fast ? 2600 : 1750, t0);
            filt.frequency.exponentialRampToValueAtTime(650, t0 + (ph.fast ? 0.38 : 1.4));
            g.gain.setValueAtTime(0.0005, t0);
            g.gain.linearRampToValueAtTime(ph.fast ? 0.032 : 0.026, t0 + (ph.fast ? 0.01 : 0.03));
            g.gain.exponentialRampToValueAtTime(0.0005, t0 + (ph.fast ? 0.45 : 1.65));
            osc.connect(filt);
            filt.connect(g);
            g.connect(this.master);
            osc.start(t0);
            osc.stop(t0 + (ph.fast ? 0.5 : 1.7));
          });
        };
        playPhrase();
        this.musicTimer = setInterval(playPhrase, 3500);
        return;
      }

      const bars = [
        // Progresión 1: Velvet Casino Jazz
        { bass: 130.81, chord: [261.63, 329.63, 392.00, 493.88], mel: [659.25, 587.33] },
        { bass: 110.00, chord: [220.00, 261.63, 329.63, 392.00], mel: [523.25, 659.25] },
        { bass: 146.83, chord: [293.66, 349.23, 440.00, 523.25], mel: [698.46, 659.25] },
        { bass: 98.00,  chord: [246.94, 293.66, 349.23, 440.00], mel: [587.33, 493.88] },
        // Progresión 2: Monte Carlo Bossa Lounge
        { bass: 174.61, chord: [261.63, 349.23, 440.00, 523.25], mel: [659.25, 783.99] },
        { bass: 164.81, chord: [246.94, 329.63, 392.00, 493.88], mel: [659.25, 587.33] },
        { bass: 146.83, chord: [220.00, 261.63, 349.23, 440.00], mel: [523.25, 587.33] },
        { bass: 196.00, chord: [246.94, 293.66, 392.00, 493.88], mel: [587.33, 523.25] },
        // Progresión 3: Late Night VIP Chill
        { bass: 116.54, chord: [233.08, 293.66, 349.23, 440.00], mel: [587.33, 698.46] },
        { bass: 130.81, chord: [233.08, 261.63, 329.63, 392.00], mel: [659.25, 587.33] },
        { bass: 174.61, chord: [261.63, 329.63, 440.00, 523.25], mel: [698.46, 659.25] },
        { bass: 196.00, chord: [246.94, 293.66, 349.23, 493.88], mel: [587.33, 493.88] }
      ];
      let step = 0;
      const playBar = () => {
        if (!this.musicOn) return;
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const bar = bars[step % bars.length];
        step++;

        // Bajo suave cálido
        const bOsc = ctx.createOscillator();
        const bGain = ctx.createGain();
        bOsc.type = 'triangle';
        bOsc.frequency.setValueAtTime(bar.bass, now);
        bGain.gain.setValueAtTime(0.0008, now);
        bGain.gain.linearRampToValueAtTime(0.024, now + 0.08);
        bGain.gain.exponentialRampToValueAtTime(0.0008, now + 2.8);
        bOsc.connect(bGain);
        bGain.connect(this.master);
        bOsc.start(now);
        bOsc.stop(now + 2.9);

        // Acorde tipo piano eléctrico suave
        bar.chord.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const filt = ctx.createBiquadFilter();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.09);
          filt.type = 'lowpass';
          filt.frequency.setValueAtTime(1400, now);
          g.gain.setValueAtTime(0.0005, now + idx * 0.09);
          g.gain.linearRampToValueAtTime(0.015, now + idx * 0.09 + 0.35);
          g.gain.exponentialRampToValueAtTime(0.0005, now + 3.0);
          osc.connect(filt);
          filt.connect(g);
          g.connect(this.master);
          osc.start(now + idx * 0.09);
          osc.stop(now + 3.1);
        });

        // Dos notas melódicas suaves
        bar.mel.forEach((mFreq, mIdx) => {
          const t0 = now + 0.75 + mIdx * 1.1;
          const mOsc = ctx.createOscillator();
          const mGain = ctx.createGain();
          mOsc.type = 'sine';
          mOsc.frequency.setValueAtTime(mFreq, t0);
          mGain.gain.setValueAtTime(0.0004, t0);
          mGain.gain.linearRampToValueAtTime(0.011, t0 + 0.12);
          mGain.gain.exponentialRampToValueAtTime(0.0004, t0 + 1.0);
          mOsc.connect(mGain);
          mGain.connect(this.master);
          mOsc.start(t0);
          mOsc.stop(t0 + 1.05);
        });
      };
      playBar();
      this.musicTimer = setInterval(playBar, 3200);
    }

    stopAmbientMusic() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
      if (this.customAudio) {
        this.customAudio.pause();
      }
    }
  }

  App.Audio = new SoundEngine();
})(window);
