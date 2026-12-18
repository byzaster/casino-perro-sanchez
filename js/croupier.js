(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});

  function lerp(a, b, t) {
    return a + (b - a) * Math.min(1, Math.max(0, t));
  }

  function smoothstep(t) {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  }

  function solve2BoneIK(sx, sy, tx, ty, len1, len2, bendSign) {
    const dx = tx - sx;
    const dy = ty - sy;
    const rawDist = Math.hypot(dx, dy);
    const maxReach = (len1 + len2) * 0.992;
    const minReach = Math.abs(len1 - len2) + 2;
    const dist = Math.max(minReach, Math.min(maxReach, rawDist));

    const ux = dx / (rawDist || 1);
    const uy = dy / (rawDist || 1);
    const clampedTx = sx + ux * dist;
    const clampedTy = sy + uy * dist;

    const baseAng = Math.atan2(clampedTy - sy, clampedTx - sx);
    const cosA = (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist);
    const angA = Math.acos(Math.max(-1, Math.min(1, cosA)));
    const shoulderAng = baseAng + bendSign * angA;

    const ex = sx + Math.cos(shoulderAng) * len1;
    const ey = sy + Math.sin(shoulderAng) * len1;
    return { ex, ey, hx: clampedTx, hy: clampedTy };
  }

  /**
   * Carga assets/croupier_face.jpg y genera un recorte limpio y difuminado de cabeza,
   * cuello y traje para integrarlo en tiempo real tanto en Ruleta como en Póker.
   */
  class CroupierPortraitLoader {
    constructor() {
      this.ready = false;
      this.cutoutCanvas = null;
      this.rawImg = new Image();
      this.rawImg.onload = () => this.buildCutout();
      this.rawImg.onerror = () => {
        this.ready = false;
      };
      this.rawImg.src = 'assets/croupier_face.jpg';
    }

    buildCutout() {
      const img = this.rawImg;
      const w = img.naturalWidth || img.width || 768;
      const h = img.naturalHeight || img.height || 630;

      // 1. Máscara vectorial Bezier suavizada con desenfoque gaussiano (cero bordes pixelados)
      const mask = document.createElement('canvas');
      mask.width = w;
      mask.height = h;
      const mctx = mask.getContext('2d');
      mctx.clearRect(0, 0, w, h);
      mctx.save();
      mctx.filter = 'blur(5px)';
      mctx.fillStyle = '#ffffff';
      mctx.beginPath();
      mctx.moveTo(w * 0.48, h * 0.015);
      mctx.bezierCurveTo(w * 0.62, h * 0.015, w * 0.675, h * 0.06, w * 0.682, h * 0.22);
      mctx.bezierCurveTo(w * 0.692, h * 0.34, w * 0.688, h * 0.46, w * 0.665, h * 0.56);
      mctx.bezierCurveTo(w * 0.648, h * 0.64, w * 0.625, h * 0.71, w * 0.625, h * 0.76);
      mctx.bezierCurveTo(w * 0.76, h * 0.80, w * 0.88, h * 0.88, w * 0.96, h * 0.99);
      mctx.lineTo(w * 0.02, h * 0.99);
      mctx.bezierCurveTo(w * 0.10, h * 0.88, w * 0.22, h * 0.80, w * 0.345, h * 0.76);
      mctx.bezierCurveTo(w * 0.345, h * 0.71, w * 0.315, h * 0.64, w * 0.295, h * 0.56);
      mctx.bezierCurveTo(w * 0.275, h * 0.46, w * 0.270, h * 0.34, w * 0.282, h * 0.22);
      mctx.bezierCurveTo(w * 0.290, h * 0.06, w * 0.34, h * 0.015, w * 0.48, h * 0.015);
      mctx.closePath();
      mctx.fill();
      mctx.restore();

      // 2. Recorte a resolución nativa 1:1 con suavizado de alta calidad
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      octx.drawImage(img, 0, 0, w, h);

      // Ligera gradación de estudio oscuro en la base inferior del traje
      const baseFade = octx.createLinearGradient(0, h * 0.80, 0, h);
      baseFade.addColorStop(0, 'rgba(10, 18, 28, 0)');
      baseFade.addColorStop(1, 'rgba(10, 18, 28, 0.35)');
      octx.fillStyle = baseFade;
      octx.fillRect(0, h * 0.80, w, h * 0.20);

      octx.globalCompositeOperation = 'destination-in';
      octx.drawImage(mask, 0, 0, w, h);
      octx.globalCompositeOperation = 'source-over';

      this.cutoutCanvas = off;
      this.ready = true;
    }

    /**
     * Dibuja el busto fotográfico nítido a escala natural directamente tras la barandilla.
     */
    drawIntegratedDealerBust(ctx, headTilt = 0, headShiftX = 0) {
      // Base de hombros oscura sutil por si se inclina lateralmente
      const suitGrad = ctx.createLinearGradient(-70, -45, 70, 24);
      suitGrad.addColorStop(0, '#23314a');
      suitGrad.addColorStop(0.5, '#192438');
      suitGrad.addColorStop(1, '#0f1625');
      ctx.fillStyle = suitGrad;
      ctx.beginPath();
      ctx.moveTo(-70, 24);
      ctx.quadraticCurveTo(-68, -32, -50, -48);
      ctx.lineTo(50, -48);
      ctx.quadraticCurveTo(68, -32, 70, 24);
      ctx.closePath();
      ctx.fill();

      if (this.ready && this.cutoutCanvas) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(headShiftX, -70);
        ctx.rotate(headTilt);

        const drawW = 160;
        const drawH = (drawW * this.cutoutCanvas.height) / this.cutoutCanvas.width;
        ctx.drawImage(this.cutoutCanvas, -drawW * 0.48, -drawH * 0.50, drawW, drawH);

        ctx.restore();
      }
    }
  }

  App.CroupierPortrait = new CroupierPortraitLoader();

  /**
   * Crupier en vivo para la Ruleta Europea.
   */
  class LiveCroupier {
    constructor(speechEl) {
      this.speechEl = speechEl;
      this.mood = 'betting';
      this.time = 0;
      this.moodTime = 0;

      this.pose = {
        headShiftX: 0,
        headTilt: 0,
        leanX: 0,
        spinBlend: 0,
        throwBlend: 0,
        waveBlend: 0,
        winGlow: 0
      };
    }

    setState(mood, speechText) {
      this.mood = mood;
      this.moodTime = 0;
      if (speechText && this.speechEl) {
        this.speechEl.textContent = speechText;
      }
    }

    update(dt) {
      this.time += dt;
      this.moodTime += dt;

      const breath = Math.sin(this.time * 1.65);
      let target = {
        headShiftX: Math.sin(this.time * 0.5) * 1.5,
        headTilt: breath * 0.012,
        leanX: 0,
        spinBlend: 0,
        throwBlend: 0,
        waveBlend: 0,
        winGlow: 0
      };

      if (this.mood === 'launching') {
        const t = this.moodTime;
        const pushIn = smoothstep(t / 0.16);
        const pushOut = 1 - smoothstep((t - 0.48) / 0.25);
        const spinActive = t < 0.48 ? pushIn : pushOut;

        const throwIn = smoothstep((t - 0.14) / 0.18);
        const throwOut = 1 - smoothstep((t - 0.58) / 0.26);
        const throwActive = t < 0.58 ? throwIn : throwOut;

        target.headShiftX = 5;
        target.headTilt = 0.05;
        target.leanX = 0.45 * Math.max(spinActive, throwActive);
        target.spinBlend = spinActive;
        target.throwBlend = throwActive;
      } else if (this.mood === 'spinning') {
        target.headShiftX = 3.5;
        target.headTilt = 0.03 + Math.sin(this.time * 1.8) * 0.015;
        target.leanX = 0.06;
      } else if (this.mood === 'locked') {
        target.headShiftX = 2;
        target.leanX = 0.03;
        target.waveBlend = Math.exp(-this.moodTime * 1.15);
      } else if (this.mood === 'win') {
        target.headTilt = Math.sin(this.moodTime * 3.8) * Math.exp(-this.moodTime * 0.85) * 0.04;
        target.winGlow = 1;
      }

      const speed = this.mood === 'launching' ? dt * 16 : dt * 7.5;
      Object.keys(this.pose).forEach((k) => {
        this.pose[k] = lerp(this.pose[k], target[k], speed);
      });
    }

    renderBehindWheel(ctx, layout) {
      const { dealerX, dealerY, scale, w, h, tableTopY } = layout;
      const p = this.pose;
      const breath = Math.sin(this.time * 1.65);

      const theme = App.Themes ? App.Themes.getTableTheme() : {
        feltLight: '#0f563d', feltMid: '#093827', feltDark: '#041a12',
        railTop: '#632911', railMid: '#3b1607', railBot: '#0d0401',
        stageCenter: '#165c41'
      };

      const feltGrad = ctx.createLinearGradient(0, tableTopY, 0, h);
      feltGrad.addColorStop(0, theme.feltLight);
      feltGrad.addColorStop(0.5, theme.feltMid);
      feltGrad.addColorStop(1, theme.feltDark);
      ctx.fillStyle = feltGrad;
      ctx.fillRect(0, tableTopY, w, h - tableTopY);

      const tableSpot = ctx.createRadialGradient(w * 0.55, tableTopY + 30, 20, w * 0.55, tableTopY + 40, w * 0.48);
      tableSpot.addColorStop(0, 'rgba(255, 236, 179, 0.08)');
      tableSpot.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = tableSpot;
      ctx.fillRect(0, tableTopY, w, h - tableTopY);

      const railGrad = ctx.createLinearGradient(0, tableTopY - 9, 0, tableTopY + 11);
      railGrad.addColorStop(0, theme.railTop);
      railGrad.addColorStop(0.45, theme.railMid);
      railGrad.addColorStop(1, theme.railBot);
      ctx.fillStyle = railGrad;
      ctx.fillRect(0, tableTopY - 8, w, 16);

      ctx.fillStyle = 'rgba(245, 215, 127, 0.42)';
      ctx.fillRect(0, tableTopY - 8, w, 1.4);

      const rimGlow = ctx.createRadialGradient(
        dealerX,
        dealerY - 62 * scale,
        12,
        dealerX,
        dealerY - 52 * scale,
        155 * scale
      );
      rimGlow.addColorStop(
        0,
        p.winGlow > 0.05
          ? `rgba(245, 215, 127, ${(0.28 * p.winGlow).toFixed(3)})`
          : 'rgba(255, 255, 255, 0.07)'
      );
      rimGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rimGlow;
      ctx.fillRect(0, 0, w, tableTopY);

      const cx = dealerX + p.leanX * 36 * scale;
      const cy = dealerY + breath * 1.4 * scale;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, tableTopY + 2);
      ctx.clip();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);

      App.CroupierPortrait.drawIntegratedDealerBust(ctx, p.headTilt, p.headShiftX);

      ctx.restore();
      ctx.restore();

      this._bodyState = {
        leftShoulder: { x: cx - 50 * scale, y: cy - 52 * scale },
        rightShoulder: { x: cx + 50 * scale, y: cy - 52 * scale },
        tableTopY: layout.tableTopY,
        scale
      };
    }

    renderArmsForeground(ctx, layout, wheel) {
      if (!this._bodyState) return;
      const { leftShoulder, rightShoulder, tableTopY, scale } = this._bodyState;
      const { wheelCx, wheelCy, wheelR } = layout;
      const p = this.pose;
      const breath = Math.sin(this.time * 1.65);

      const upperLen = 58 * scale;
      const foreLen = 56 * scale;

      const restLeftHand = {
        x: leftShoulder.x + 26 * scale,
        y: tableTopY + 11 * scale + breath * 1.2 * scale
      };
      const restRightHand = {
        x: rightShoulder.x - 18 * scale,
        y: tableTopY + 10 * scale - breath * 1.2 * scale
      };

      const turretTarget = wheel.getTurretHandleWorldPos(wheelCx, wheelCy, wheelR);
      const waveOffset = p.waveBlend * Math.sin(this.moodTime * 7) * 15 * scale;
      const waveTarget = {
        x: leftShoulder.x - 16 * scale + waveOffset,
        y: leftShoulder.y + 18 * scale
      };

      let leftHandTarget = {
        x: lerp(restLeftHand.x, turretTarget.x, p.spinBlend),
        y: lerp(restLeftHand.y, turretTarget.y, p.spinBlend)
      };
      if (p.waveBlend > 0.02) {
        leftHandTarget = {
          x: lerp(leftHandTarget.x, waveTarget.x, p.waveBlend),
          y: lerp(leftHandTarget.y, waveTarget.y, p.waveBlend)
        };
      }

      const ballEntry = wheel.getBallEntryPos(wheelCx, wheelCy, wheelR);
      const rightHandTarget = {
        x: lerp(restRightHand.x, ballEntry.x - 6 * scale, p.throwBlend),
        y: lerp(restRightHand.y, ballEntry.y - 2 * scale, p.throwBlend)
      };

      const leftIK = solve2BoneIK(
        leftShoulder.x,
        leftShoulder.y,
        leftHandTarget.x,
        leftHandTarget.y,
        upperLen + p.spinBlend * 14 * scale,
        foreLen + p.spinBlend * 14 * scale,
        1
      );

      const rightIK = solve2BoneIK(
        rightShoulder.x,
        rightShoulder.y,
        rightHandTarget.x,
        rightHandTarget.y,
        upperLen + p.throwBlend * 8 * scale,
        foreLen + p.throwBlend * 8 * scale,
        -1
      );

      this.drawArticulatedArm(ctx, leftShoulder, leftIK, scale, false, false);

      const showBallInHand = !wheel.ballVisible && (this.mood === 'betting' || this.mood === 'launching' || this.mood === 'loss');
      this.drawArticulatedArm(ctx, rightShoulder, rightIK, scale, true, showBallInHand);
    }

    drawArticulatedArm(ctx, shoulder, ik, scale, isRight, withBall) {
      const sleeveW = 15 * scale;
      const foreW = 12 * scale;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = sleeveW;
      ctx.beginPath();
      ctx.moveTo(shoulder.x + 2, shoulder.y + 4);
      ctx.lineTo(ik.ex + 2, ik.ey + 4);
      ctx.lineTo(ik.hx + 2, ik.hy + 4);
      ctx.stroke();

      ctx.strokeStyle = '#1b273e';
      ctx.lineWidth = sleeveW;
      ctx.beginPath();
      ctx.moveTo(shoulder.x, shoulder.y);
      ctx.lineTo(ik.ex, ik.ey);
      ctx.stroke();

      ctx.strokeStyle = '#172236';
      ctx.lineWidth = foreW;
      ctx.beginPath();
      ctx.moveTo(ik.ex, ik.ey);
      ctx.lineTo(ik.hx, ik.hy);
      ctx.stroke();

      const wristAng = Math.atan2(ik.hy - ik.ey, ik.hx - ik.ex);
      ctx.save();
      ctx.translate(ik.hx, ik.hy);
      ctx.rotate(wristAng);

      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.roundRect(-9 * scale, -5.5 * scale, 7 * scale, 11 * scale, 2 * scale);
      ctx.fill();

      ctx.fillStyle = '#d4af37';
      ctx.beginPath();
      ctx.arc(-5.5 * scale, isRight ? 4.2 * scale : -4.2 * scale, 1.5 * scale, 0, Math.PI * 2);
      ctx.fill();

      const handGrad = ctx.createRadialGradient(2 * scale, -1 * scale, 1, 3.5 * scale, 0, 9 * scale);
      handGrad.addColorStop(0, '#efc1a0');
      handGrad.addColorStop(1, '#ba815c');
      ctx.fillStyle = handGrad;
      ctx.beginPath();
      ctx.moveTo(-1 * scale, -4.5 * scale);
      ctx.quadraticCurveTo(6 * scale, -5 * scale, 10.5 * scale, -2.2 * scale);
      ctx.quadraticCurveTo(12 * scale, 0, 10.2 * scale, 3 * scale);
      ctx.quadraticCurveTo(5.5 * scale, 5 * scale, -1 * scale, 4.2 * scale);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(4.5 * scale, isRight ? -4.2 * scale : 4.2 * scale, 3.6 * scale, 1.6 * scale, isRight ? -0.35 : 0.35, 0, Math.PI * 2);
      ctx.fill();

      if (withBall) {
        const bx = 9.5 * scale;
        const by = -1.5 * scale;
        const br = 4.6 * scale;
        const ballGrad = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.35, 0.6, bx, by, br);
        ballGrad.addColorStop(0, '#ffffff');
        ballGrad.addColorStop(0.65, '#e8edf3');
        ballGrad.addColorStop(1, '#8592a2');
        ctx.fillStyle = ballGrad;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      ctx.restore();
    }
  }

  /**
   * Crupier en vivo dedicado a la mesa de Póker: reparte cartas y entrega fichas ganadas.
   */
  class PokerDealer {
    constructor() {
      this.canvas = null;
      this.ctx = null;
      this.mood = 'idle'; // 'idle' | 'dealing' | 'awarding'
      this.moodTime = 0;
      this.time = 0;
      this.awardDir = 0; // -1 izquierda (Sofía), +1 derecha (Carlos), 0 abajo (Tú)
      this.rafRunning = false;
      this._lastFrame = performance.now();
    }

    attachCanvas(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      if (this.canvas && !this.rafRunning) {
        this.rafRunning = true;
        this._lastFrame = performance.now();
        const tick = (now) => {
          const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) / 1000));
          this._lastFrame = now;
          this.update(dt);
          this.render();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    }

    triggerDeal() {
      this.mood = 'dealing';
      this.moodTime = 0;
    }

    triggerAward(winnerId) {
      this.mood = 'awarding';
      this.moodTime = 0;
      this.awardDir = winnerId === 'bot1' ? -1 : winnerId === 'bot2' ? 1 : 0;
    }

    update(dt) {
      this.time += dt;
      this.moodTime += dt;
      if (this.mood === 'dealing' && this.moodTime > 0.95) {
        this.mood = 'idle';
      } else if (this.mood === 'awarding' && this.moodTime > 1.5) {
        this.mood = 'idle';
      }
    }

    render() {
      if (!this.canvas || !this.ctx || !this.canvas.isConnected || this.canvas.offsetParent === null) return;
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const w = 320;
      const h = 215;
      if (this.canvas.width !== Math.round(w * dpr)) {
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const tTheme = App.Themes ? App.Themes.getTableTheme() : {
        stageCenter: '#14523a', railTop: '#5a240e', railMid: '#331205'
      };

      // Fondo radial suave integrado en el tapete (sin caja cuadrada)
      const bg = ctx.createRadialGradient(w / 2, h * 0.45, 16, w / 2, h * 0.52, w * 0.54);
      bg.addColorStop(0, tTheme.stageCenter);
      bg.addColorStop(0.7, 'rgba(0, 0, 0, 0.25)');
      bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const breath = Math.sin(this.time * 1.8);
      const tableY = h * 0.84;
      const scale = 1.18;

      let tilt = breath * 0.015;
      let shiftX = 0;
      let dealReach = 0;
      let awardReach = 0;

      if (this.mood === 'dealing') {
        dealReach = Math.sin(Math.min(1, this.moodTime / 0.85) * Math.PI);
        shiftX = Math.sin(this.moodTime * 10) * 3;
      } else if (this.mood === 'awarding') {
        awardReach = Math.sin(Math.min(1, this.moodTime / 1.35) * Math.PI);
        shiftX = this.awardDir * 5 * awardReach;
        tilt = this.awardDir * 0.04 * awardReach;
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, tableY + 2);
      ctx.clip();

      ctx.save();
      ctx.translate(w / 2 + shiftX * 0.5, tableY + 6 + breath);
      ctx.scale(scale, scale);
      App.CroupierPortrait.drawIntegratedDealerBust(ctx, tilt, shiftX);
      ctx.restore();
      ctx.restore();

      const rTheme = App.Themes ? App.Themes.getTableTheme() : { railTop: '#5a240e', railMid: '#331205' };
      // Barandilla elegante del crupier integrada
      const railGrad = ctx.createLinearGradient(0, tableY, 0, h);
      railGrad.addColorStop(0, rTheme.railTop);
      railGrad.addColorStop(0.45, rTheme.railMid);
      railGrad.addColorStop(1, 'rgba(16, 6, 2, 0)');
      ctx.fillStyle = railGrad;
      ctx.beginPath();
      ctx.roundRect(16, tableY, w - 32, h - tableY - 2, 10);
      ctx.fill();

      ctx.strokeStyle = 'rgba(245, 215, 127, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(22, tableY + 1);
      ctx.lineTo(w - 22, tableY + 1);
      ctx.stroke();

      // Manos activas repartiendo cartas o lanzando fichas al ganador
      const handY = tableY + 13 + dealReach * 10 + awardReach * 13;
      const leftHandX = w * 0.36 - dealReach * 14 + (this.awardDir < 0 ? -22 * awardReach : 0);
      const rightHandX = w * 0.64 + dealReach * 14 + (this.awardDir > 0 ? 22 * awardReach : 0);

      [leftHandX, rightHandX].forEach((hx, i) => {
        ctx.fillStyle = '#1b273e';
        ctx.beginPath();
        ctx.roundRect(hx - 7.5, tableY - 4, 15, handY - tableY + 6, 5);
        ctx.fill();

        ctx.fillStyle = '#e8b996';
        ctx.beginPath();
        ctx.ellipse(hx, handY, 7.5, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();

        if (this.mood === 'dealing' && i === 1) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.roundRect(hx + 4, handY - 6, 13, 18, 2.5);
          ctx.fill();
        }

        if (this.mood === 'awarding' && i === 1) {
          ctx.fillStyle = '#d4af37';
          ctx.beginPath();
          ctx.arc(hx + 10, handY, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      });

      ctx.restore();
    }
  }

  /**
   * Escenario unificado de transmisión en vivo (60 FPS) para la Ruleta.
   */
  class LiveStage {
    constructor(canvas, wheel, croupier) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.wheel = wheel;
      this.croupier = croupier;

      this.width = 960;
      this.height = 380;
      this.dpr = Math.min(global.devicePixelRatio || 1, 2);

      this._lastFrame = performance.now();
      this.setupResize();
      this.startLoop();
    }

    setupResize() {
      const resize = () => {
        if (!this.canvas || !this.canvas.parentElement) return;
        const rect = this.canvas.parentElement.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) return;
        this.width = Math.max(320, rect.width);
        this.height = Math.max(300, rect.height);
        this.dpr = Math.min(global.devicePixelRatio || 1, 2);
        this.canvas.width = Math.round(this.width * this.dpr);
        this.canvas.height = Math.round(this.height * this.dpr);
      };
      resize();
      if (global.ResizeObserver) {
        this.resizeObserver = new ResizeObserver(resize);
        this.resizeObserver.observe(this.canvas.parentElement);
      } else {
        global.addEventListener('resize', resize);
      }
    }

    computeLayout() {
      const w = this.width;
      const h = this.height;
      const isCompact = w < 760;

      if (isCompact) {
        const wheelR = Math.min(w * 0.30, h * 0.22);
        const wheelCx = w * 0.58;
        const wheelCy = h * 0.45;
        const dealerScale = Math.min(w / 420, h / 460, 1.05);
        const dealerX = Math.max(90, wheelCx - wheelR * 1.48);
        const dealerY = h * 0.34;
        return {
          w,
          h,
          wheelCx,
          wheelCy,
          wheelR,
          dealerX,
          dealerY,
          scale: dealerScale,
          tableTopY: h * 0.32
        };
      }

      const wheelR = Math.min(w * 0.165, h * 0.385);
      const wheelCx = w * 0.485;
      const wheelCy = h * 0.52;

      const tableTopY = h * 0.60;
      const maxSafeScale = Math.max(0.95, (tableTopY - 14) / 154);
      const dealerScale = Math.min(maxSafeScale, Math.max(1.12, h / 215));
      const dealerX = Math.max(w * 0.17, wheelCx - wheelR * 1.62);
      const dealerY = tableTopY + 3;

      const camX = Math.max(wheelCx + wheelR + 24, w * 0.695);
      const camW = Math.max(180, w - camX - 20);
      const camH = Math.min(h * 0.80, Math.max(170, camW * 0.72));
      const camY = (h - camH) * 0.5;

      return {
        w,
        h,
        isCompact: false,
        wheelCx,
        wheelCy,
        wheelR,
        dealerX,
        dealerY,
        scale: dealerScale,
        tableTopY,
        cam: { x: camX, y: camY, w: camW, h: camH }
      };
    }

    startLoop() {
      const tick = (now) => {
        try {
          const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) / 1000));
          this._lastFrame = now;

          this.wheel.update(dt);
          this.croupier.update(dt);
          if (this.canvas && this.canvas.offsetParent !== null) {
            this.render();
          }
        } catch (err) {
          console.error('[StageLoop]', err);
        }

        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    render() {
      const ctx = this.ctx;
      const layout = this.computeLayout();

      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      ctx.clearRect(0, 0, layout.w, layout.h);

      const t = App.Themes ? App.Themes.getTableTheme() : { stageCenter: '#133b2c', stageMid: '#08181a' };
      const bg = ctx.createRadialGradient(
        layout.wheelCx * 0.82,
        layout.wheelCy * 0.78,
        25,
        layout.w * 0.5,
        layout.h * 0.5,
        Math.max(layout.w, layout.h) * 0.85
      );
      bg.addColorStop(0, t.stageCenter);
      bg.addColorStop(0.55, t.stageMid);
      bg.addColorStop(1, '#04070b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, layout.w, layout.h);

      ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)';
      ctx.lineWidth = 1.4;
      [0.08, 0.34, 0.94].forEach((xr) => {
        ctx.beginPath();
        ctx.moveTo(layout.w * xr, 0);
        ctx.lineTo(layout.w * xr, layout.tableTopY);
        ctx.stroke();
      });

      this.croupier.renderBehindWheel(ctx, layout);
      this.wheel.renderAt(ctx, layout.wheelCx, layout.wheelCy, layout.wheelR);
      this.croupier.renderArmsForeground(ctx, layout, this.wheel);
      if (!layout.isCompact) {
        this.renderLeftBettingWidget(ctx, layout);
      }
      if (layout.cam) {
        this.renderBallZoomCamera(ctx, layout);
      }

      ctx.restore();
    }

    renderLeftBettingWidget(ctx, layout) {
      const boxW = Math.min(170, Math.max(120, layout.dealerX - 95));
      if (boxW < 110) return;
      const boxX = 16;
      const boxY = Math.max(18, layout.tableTopY - 148);
      const boxH = 128;
      const nowSec = performance.now() / 1000;
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 3.2);

      ctx.save();
      ctx.fillStyle = 'rgba(8, 13, 19, 0.78)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 14);
      ctx.fill();
      ctx.strokeStyle = `rgba(245, 215, 127, ${0.28 + pulse * 0.25})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Título animado
      ctx.fillStyle = '#f5d77f';
      ctx.font = '800 10.5px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔥 ZONA DE SUERTE', boxX + boxW * 0.5, boxY + 18);

      // Pila de fichas animada rebotando suavemente
      const chipColors = [
        ['#eab308', '#1e1b4b'],
        ['#dc2626', '#ffffff'],
        ['#059669', '#f8fafc'],
        ['#0284c7', '#e0f2fe']
      ];
      const cx = boxX + boxW * 0.5;
      const baseY = boxY + 74;
      chipColors.forEach(([fill, stripe], idx) => {
        const bounce = Math.sin(nowSec * 3.8 - idx * 0.7) * 2.2;
        const cy = baseY - idx * 7 + bounce;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 18, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = stripe;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      });

      // Badge x500 Verde
      ctx.fillStyle = `rgba(19, 122, 76, ${0.75 + pulse * 0.25})`;
      ctx.beginPath();
      ctx.roundRect(boxX + 14, boxY + boxH - 30, boxW - 28, 20, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 10px Inter, Segoe UI, sans-serif';
      ctx.fillText('VERDE 0 • x500', boxX + boxW * 0.5, boxY + boxH - 19.5);
      ctx.restore();
    }

    renderBallZoomCamera(ctx, layout) {
      const { x, y, w, h } = layout.cam;
      const wheel = this.wheel;
      const r = 16;

      ctx.save();
      ctx.fillStyle = '#060a0f';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();

      // Recorte interior de la cámara
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.clip();

      ctx.fillStyle = '#071117';
      ctx.fillRect(x, y, w, h);

      // Calcular punto de enfoque siguiendo la bola en tiempo real
      const zoom = 2.25;
      let focusAngle = wheel.ballAngle;
      let focusRatio = wheel.ballRadiusRatio;
      if (!wheel.ballVisible) {
        focusAngle = wheel.wheelAngle + Math.PI * 0.15;
        focusRatio = 0.68;
      }
      const focusX = layout.wheelCx + Math.cos(focusAngle) * layout.wheelR * focusRatio;
      const focusY = layout.wheelCy + Math.sin(focusAngle) * layout.wheelR * focusRatio;

      const camCenterX = x + w * 0.5;
      const camCenterY = y + h * 0.52;

      ctx.save();
      ctx.translate(camCenterX, camCenterY);
      ctx.scale(zoom, zoom);
      ctx.translate(-focusX, -focusY);
      wheel.renderAt(ctx, layout.wheelCx, layout.wheelCy, layout.wheelR);
      ctx.restore();

      // Viñeta cinematográfica suave
      const vig = ctx.createRadialGradient(camCenterX, camCenterY, Math.min(w, h) * 0.28, camCenterX, camCenterY, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(4, 7, 11, 0.58)');
      ctx.fillStyle = vig;
      ctx.fillRect(x, y, w, h);

      // Marcas de visor de cámara (crosshairs en las esquinas)
      ctx.strokeStyle = 'rgba(245, 215, 127, 0.55)';
      ctx.lineWidth = 1.6;
      const m = 14;
      const len = 14;
      [
        [x + m, y + m, 1, 1],
        [x + w - m, y + m, -1, 1],
        [x + m, y + h - m, 1, -1],
        [x + w - m, y + h - m, -1, -1]
      ].forEach(([cx, cy, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy + sy * len);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + sx * len, cy);
        ctx.stroke();
      });

      // Pill superior izquierda: CAM 2 • ZOOM BOLA
      const pillW = 142;
      ctx.fillStyle = 'rgba(8, 12, 18, 0.82)';
      ctx.beginPath();
      ctx.roundRect(x + 12, y + 10, pillW, 24, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 71, 87, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.006);
      ctx.fillStyle = `rgba(255, 71, 87, ${pulse})`;
      ctx.beginPath();
      ctx.arc(x + 25, y + 22, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 10.5px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('CAM 2 • ZOOM BOLA', x + 34, y + 22.5);

      // Etiqueta de estado abajo
      const statusTxt =
        wheel.state === 'spinning'
          ? 'SIGUIENDO LA BOLA EN DIRECTO'
          : wheel.state === 'settled' && wheel.winningNumber !== null
            ? `CAYÓ EN EL ${wheel.winningNumber}`
            : 'CÁMARA DE PRECISIÓN • 2.3x HD';
      ctx.fillStyle = 'rgba(8, 12, 18, 0.84)';
      ctx.beginPath();
      ctx.roundRect(x + 14, y + h - 34, w - 28, 22, 11);
      ctx.fill();
      ctx.fillStyle = wheel.state === 'settled' ? '#2ee59d' : '#f5d77f';
      ctx.font = '800 10px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(statusTxt, x + w * 0.5, y + h - 22.5);

      ctx.restore();

      // Borde exterior del monitor
      ctx.strokeStyle = wheel.state === 'settled' ? 'rgba(46, 229, 157, 0.72)' : 'rgba(245, 215, 127, 0.42)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.stroke();

      ctx.restore();
    }
  }

  App.LiveCroupier = LiveCroupier;
  App.PokerDealer = PokerDealer;
  App.LiveStage = LiveStage;
})(window);
