(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const {
    EUROPEAN_SEQUENCE,
    getNumberColor,
    cryptoRandomInt
  } = App.Constants;

  const SLICE_COUNT = EUROPEAN_SEQUENCE.length; // 37
  const SLICE_ANGLE = (Math.PI * 2) / SLICE_COUNT;

  const IDLE_WHEEL_SPEED = 0.22; // Giro suave continuo en reposo
  const LAUNCH_DELAY = 0.92;     // Tiempo visible del dealer empujando el cilindro y lanzando la bola
  const SPIN_DURATION = 5.4;     // Recorrido de la bola hasta encajar en su casilla

  function normalizeAngle(rad) {
    const twoPi = Math.PI * 2;
    return ((rad % twoPi) + twoPi) % twoPi;
  }

  function quinticSmoothstep(t) {
    const c = Math.max(0, Math.min(1, t));
    return c * c * c * (10 + c * (-15 + 6 * c));
  }

  class RouletteWheel {
    constructor() {
      this.wheelAngle = -Math.PI / 2;
      this.wheelOmega = IDLE_WHEEL_SPEED;

      this.state = 'idle'; // 'idle' | 'launching' | 'spinning' | 'settled'
      this.spinTime = 0;
      this.winIdx = null;
      this.winningNumber = null;
      this.highlightedWinIdx = null;
      this.winPulse = 0;

      // Brazo de la torreta que agarra el crupier al iniciar el giro
      this.grabArmIdx = 2;

      // Parámetros deterministas por tirada
      this.wheelAngleAtDropStart = 0;
      this.wheelAngleAtSettle = 0;
      this.wStart = 2.85;
      this.wEnd = 0.36;
      this.ballAngle0 = Math.PI * 0.92;
      this.omegaB0 = -16.2;
      this.ballCorrection = 0;

      // Estado actual de la bola
      this.ballVisible = false;
      this.ballAngle = Math.PI;
      this.ballRadiusRatio = 0.845;
      this.ballAngularSpeed = 0;
      this.lastTickBucket = -1;

      this.onPhaseChange = null;
      this.onSpinComplete = null;
      this.noMoreBetsTriggered = false;
    }

    isBusy() {
      return this.state === 'launching' || this.state === 'spinning';
    }

    getLaunchDuration() {
      return LAUNCH_DELAY;
    }

    /**
     * Devuelve la posición exacta en el canvas del pomo de la torreta que empuja el crupier.
     */
    getTurretHandleWorldPos(cx, cy, R) {
      const ang = this.wheelAngle + (this.grabArmIdx * Math.PI) / 2;
      const r = R * 0.31;
      return {
        x: cx + Math.cos(ang) * r,
        y: cy + Math.sin(ang) * r
      };
    }

    /**
     * Devuelve el punto del carril izquierdo donde entra la bola lanzada por el crupier.
     */
    getBallEntryPos(cx, cy, R) {
      const ang = this.ballAngle0;
      const r = R * 0.845;
      return {
        x: cx + Math.cos(ang) * r,
        y: cy + Math.sin(ang) * r
      };
    }

    spin({ onPhaseChange, onSpinComplete, forcedWinIdx = null }) {
      if (this.isBusy()) return false;

      this.onPhaseChange = onPhaseChange;
      this.onSpinComplete = onSpinComplete;

      this.winIdx = Number.isInteger(forcedWinIdx) && forcedWinIdx >= 0 && forcedWinIdx < SLICE_COUNT
        ? forcedWinIdx
        : cryptoRandomInt(SLICE_COUNT);
      this.winningNumber = EUROPEAN_SEQUENCE[this.winIdx];
      this.highlightedWinIdx = null;
      this.winPulse = 0;

      // Elegir el brazo de la torreta más cercano al lado izquierdo (hacia el crupier)
      let bestArm = 0;
      let bestDist = Infinity;
      for (let i = 0; i < 4; i++) {
        const a = normalizeAngle(this.wheelAngle + (i * Math.PI) / 2);
        const d = Math.abs(a - Math.PI);
        if (d < bestDist) {
          bestDist = d;
          bestArm = i;
        }
      }
      this.grabArmIdx = bestArm;

      this.state = 'launching';
      this.spinTime = 0;
      this.noMoreBetsTriggered = false;
      this.ballVisible = false; // Durante 0..0.48s la bola está en los dedos del crupier
      this.lastTickBucket = -1;

      this.ballAngle0 = Math.PI * 0.95 + (Math.random() - 0.5) * 0.14;
      this.wStart = 2.75 + Math.random() * 0.35;
      this.wEnd = 0.36;
      this.omegaB0 = -(15.6 + Math.random() * 1.4);

      if (this.onPhaseChange) this.onPhaseChange('launching');
      return true;
    }

    computeWheelRotation(s) {
      const p = Math.min(1, Math.max(0, s / SPIN_DURATION));
      const oneMinusP = 1 - p;
      return (
        this.wEnd * s +
        (this.wStart - this.wEnd) * (SPIN_DURATION / 3) * (1 - oneMinusP * oneMinusP * oneMinusP)
      );
    }

    prepareBallTrajectory() {
      const D = SPIN_DURATION;
      this.wheelAngleAtDropStart = this.wheelAngle;
      this.wheelAngleAtSettle = this.wheelAngleAtDropStart + this.computeWheelRotation(D);

      const targetPocketAngle = this.wheelAngleAtSettle + this.winIdx * SLICE_ANGLE;

      const exp = 2.2;
      const baseDelta = D * (this.wEnd + (this.omegaB0 - this.wEnd) / (exp + 1));
      const rawEndAngle = this.ballAngle0 + baseDelta;

      const diff = normalizeAngle(targetPocketAngle - rawEndAngle);
      this.ballCorrection = diff > Math.PI ? diff - Math.PI * 2 : diff;
    }

    update(dt) {
      if (this.state === 'idle' || this.state === 'settled') {
        this.wheelOmega += (IDLE_WHEEL_SPEED - this.wheelOmega) * Math.min(1, dt * 2.2);
        this.wheelAngle += this.wheelOmega * dt;

        if (this.state === 'settled' && this.winIdx !== null) {
          this.ballAngle = this.wheelAngle + this.winIdx * SLICE_ANGLE;
          this.ballRadiusRatio = 0.555;
          this.ballAngularSpeed = this.wheelOmega;
          this.winPulse += dt * 4.2;
        }
        return;
      }

      this.spinTime += dt;

      if (this.state === 'launching') {
        // El crupier empuja la torreta en [0.08..0.52]s -> aceleración visible del cilindro
        const pushNorm = Math.max(0, Math.min(1, (this.spinTime - 0.06) / 0.48));
        this.wheelOmega = IDLE_WHEEL_SPEED + (this.wStart - IDLE_WHEEL_SPEED) * quinticSmoothstep(pushNorm);
        this.wheelAngle += this.wheelOmega * dt;

        // La bola sale de la mano del crupier hacia el carril a partir de t = 0.52s
        if (this.spinTime >= 0.52) {
          this.ballVisible = true;
          const entryT = Math.min(1, (this.spinTime - 0.52) / (LAUNCH_DELAY - 0.52));
          const eased = quinticSmoothstep(entryT);
          this.ballAngle = this.ballAngle0 + 0.55 * (1 - eased);
          this.ballRadiusRatio = 1.08 - eased * 0.235; // entra desde fuera hacia 0.845
          this.ballAngularSpeed = this.omegaB0 * eased;
        }

        if (this.spinTime >= LAUNCH_DELAY) {
          this.state = 'spinning';
          this.ballVisible = true;
          this.ballAngle = this.ballAngle0;
          this.prepareBallTrajectory();
          if (this.onPhaseChange) this.onPhaseChange('spinning');
        }
        return;
      }

      if (this.state === 'spinning') {
        const s = this.spinTime - LAUNCH_DELAY;
        const u = Math.min(1, s / SPIN_DURATION);

        if (!this.noMoreBetsTriggered && u >= 0.36) {
          this.noMoreBetsTriggered = true;
          if (this.onPhaseChange) this.onPhaseChange('locked');
        }

        this.wheelAngle = this.wheelAngleAtDropStart + this.computeWheelRotation(s);
        const oneMinusU = 1 - u;
        this.wheelOmega = this.wEnd + (this.wStart - this.wEnd) * oneMinusU * oneMinusU;

        const exp = 2.2;
        const baseProgress =
          this.wEnd * s +
          ((this.omegaB0 - this.wEnd) * SPIN_DURATION / (exp + 1)) * (1 - Math.pow(oneMinusU, exp + 1));

        let corrFactor = 0;
        if (u > 0.5) {
          corrFactor = quinticSmoothstep((u - 0.5) / 0.46);
        }

        const prevBallAngle = this.ballAngle;
        this.ballAngle = this.ballAngle0 + baseProgress + this.ballCorrection * corrFactor;
        this.ballAngularSpeed = (this.ballAngle - prevBallAngle) / Math.max(0.001, dt);

        if (u < 0.54) {
          this.ballRadiusRatio = 0.845;
          const bucket = Math.floor(Math.abs(this.ballAngle) / 1.05);
          if (bucket !== this.lastTickBucket) {
            this.lastTickBucket = bucket;
            App.Audio.playBallTick(0.28 * (1 - u));
          }
        } else if (u < 0.88) {
          const q = (u - 0.54) / 0.34;
          const dropEase = q * q * (3 - 2 * q);
          const bounce = Math.abs(Math.sin(q * Math.PI * 5.2)) * (1 - q) * 0.068;
          this.ballRadiusRatio = 0.845 - dropEase * (0.845 - 0.555) + bounce;

          const bucket = Math.floor(q * 11);
          if (bucket !== this.lastTickBucket) {
            this.lastTickBucket = bucket;
            App.Audio.playBallTick(0.65 * (1 - q * 0.6));
          }
        } else {
          const q2 = (u - 0.88) / 0.12;
          const settleBounce = Math.abs(Math.sin(q2 * Math.PI * 2)) * (1 - q2) * 0.016;
          this.ballRadiusRatio = 0.555 + settleBounce;
        }

        if (u >= 1) {
          this.state = 'settled';
          this.ballRadiusRatio = 0.555;
          this.ballAngle = this.wheelAngle + this.winIdx * SLICE_ANGLE;
          this.ballAngularSpeed = this.wheelOmega;
          this.highlightedWinIdx = this.winIdx;
          this.winPulse = 0;
          if (this.onPhaseChange) this.onPhaseChange('result');
          if (this.onSpinComplete) this.onSpinComplete(this.winningNumber);
        }
      }
    }

    /**
     * Dibuja la ruleta europea realista con iluminación 3D en (cx, cy) con radio R.
     */
    renderAt(ctx, cx, cy, R) {
      ctx.save();

      // 1. Sombra profunda proyectada sobre el tapete de la mesa
      const dropShadow = ctx.createRadialGradient(cx + R * 0.05, cy + R * 0.08, R * 0.72, cx + R * 0.04, cy + R * 0.06, R * 1.16);
      dropShadow.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
      dropShadow.addColorStop(0.7, 'rgba(0, 0, 0, 0.45)');
      dropShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = dropShadow;
      ctx.beginPath();
      ctx.arc(cx + R * 0.04, cy + R * 0.06, R * 1.16, 0, Math.PI * 2);
      ctx.fill();

      // 2. Cuenco exterior de madera caoba noble con biselado e iluminación de estudio
      const woodGrad = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.28, R * 0.2, cx, cy, R);
      woodGrad.addColorStop(0, '#7d3819');
      woodGrad.addColorStop(0.58, '#53210d');
      woodGrad.addColorStop(0.88, '#361306');
      woodGrad.addColorStop(0.96, '#210b03');
      woodGrad.addColorStop(1, '#100501');
      ctx.fillStyle = woodGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      // Vetas concéntricas sutiles en la madera
      ctx.strokeStyle = 'rgba(20, 6, 2, 0.28)';
      ctx.lineWidth = Math.max(1, R * 0.005);
      [0.955, 0.928, 0.905].forEach((rRatio) => {
        ctx.beginPath();
        ctx.arc(cx, cy, R * rRatio, 0, Math.PI * 2);
        ctx.stroke();
      });

      // Bisel exterior de latón pulido
      const rimGrad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      rimGrad.addColorStop(0, '#fff0b3');
      rimGrad.addColorStop(0.35, '#d4af37');
      rimGrad.addColorStop(0.7, '#755613');
      rimGrad.addColorStop(1, '#e8c458');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = Math.max(2, R * 0.015);
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.988, 0, Math.PI * 2);
      ctx.stroke();

      // 3. Carril cóncavo de la bola (Ball Track) con sombra interior
      const trackOuter = R * 0.892;
      const trackInner = R * 0.785;
      const trackGrad = ctx.createRadialGradient(cx - R * 0.14, cy - R * 0.14, trackInner * 0.85, cx, cy, trackOuter);
      trackGrad.addColorStop(0, '#140803');
      trackGrad.addColorStop(0.45, '#3b190b');
      trackGrad.addColorStop(0.82, '#271006');
      trackGrad.addColorStop(1, '#120602');
      ctx.fillStyle = trackGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, trackOuter, 0, Math.PI * 2);
      ctx.fill();

      // Aro dorado doble en el labio del carril
      ctx.strokeStyle = 'rgba(245, 215, 127, 0.65)';
      ctx.lineWidth = Math.max(1.2, R * 0.01);
      ctx.beginPath();
      ctx.arc(cx, cy, trackOuter, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 245, 200, 0.25)';
      ctx.lineWidth = Math.max(1, R * 0.005);
      ctx.beginPath();
      ctx.arc(cx, cy, trackOuter * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      // 4. 8 Deflectores metálicos 3D (rombos y canoas alternados) con sombra
      for (let d = 0; d < 8; d++) {
        const ang = (d * Math.PI) / 4;
        const dx = cx + Math.cos(ang) * (R * 0.836);
        const dy = cy + Math.sin(ang) * (R * 0.836);

        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(ang);

        // Sombra del deflector
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.beginPath();
        if (d % 2 === 0) {
          ctx.ellipse(2, 2, R * 0.018, R * 0.028, 0, 0, Math.PI * 2);
        } else {
          ctx.ellipse(2, 2, R * 0.016, R * 0.016, 0, 0, Math.PI * 2);
        }
        ctx.fill();

        const defGrad = ctx.createLinearGradient(-R * 0.02, -R * 0.025, R * 0.02, R * 0.025);
        defGrad.addColorStop(0, '#fff4c7');
        defGrad.addColorStop(0.5, '#d4af37');
        defGrad.addColorStop(1, '#6f5110');
        ctx.fillStyle = defGrad;

        ctx.beginPath();
        if (d % 2 === 0) {
          ctx.moveTo(0, -R * 0.027);
          ctx.lineTo(R * 0.016, 0);
          ctx.lineTo(0, R * 0.027);
          ctx.lineTo(-R * 0.016, 0);
        } else {
          ctx.roundRect(-R * 0.013, -R * 0.02, R * 0.026, R * 0.04, R * 0.01);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // 5. Cilindro giratorio (anillo de números + pozos de casillas)
      const wheelOuter = R * 0.778;
      const numberInner = R * 0.612;
      const pocketInner = R * 0.478;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.wheelAngle);

      for (let i = 0; i < SLICE_COUNT; i++) {
        const num = EUROPEAN_SEQUENCE[i];
        const colorType = getNumberColor(num);
        const startA = i * SLICE_ANGLE - SLICE_ANGLE / 2;
        const endA = startA + SLICE_ANGLE;

        let outerCol = '#141922';
        let innerCol = '#090c11';
        if (colorType === 'red') {
          outerCol = '#d62231';
          innerCol = '#7f0e18';
        } else if (colorType === 'green') {
          outerCol = '#16a35e';
          innerCol = '#09522f';
        }

        // Anillo exterior de número (esmalte brillante)
        ctx.fillStyle = outerCol;
        ctx.beginPath();
        ctx.arc(0, 0, wheelOuter, startA, endA);
        ctx.arc(0, 0, numberInner, endA, startA, true);
        ctx.closePath();
        ctx.fill();

        // Pozo interior de la casilla (más profundo y sombreado)
        ctx.fillStyle = innerCol;
        ctx.beginPath();
        ctx.arc(0, 0, numberInner, startA, endA);
        ctx.arc(0, 0, pocketInner, endA, startA, true);
        ctx.closePath();
        ctx.fill();

        // Filete metálico dorado separando cada casilla
        ctx.strokeStyle = 'rgba(245, 215, 127, 0.42)';
        ctx.lineWidth = Math.max(0.9, R * 0.005);
        ctx.beginPath();
        ctx.moveTo(Math.cos(startA) * pocketInner, Math.sin(startA) * pocketInner);
        ctx.lineTo(Math.cos(startA) * wheelOuter, Math.sin(startA) * wheelOuter);
        ctx.stroke();

        // Pulso dorado si es la casilla ganadora
        if (this.highlightedWinIdx === i) {
          const glowAlpha = 0.28 + 0.2 * Math.sin(this.winPulse);
          ctx.fillStyle = `rgba(255, 228, 120, ${glowAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(0, 0, wheelOuter, startA, endA);
          ctx.arc(0, 0, pocketInner, endA, startA, true);
          ctx.closePath();
          ctx.fill();
        }

        // Traste metálico divisor 3D (línea sombra + línea brillo dorado)
        const cosA = Math.cos(startA);
        const sinA = Math.sin(startA);

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = Math.max(1.8, R * 0.009);
        ctx.beginPath();
        ctx.moveTo(cosA * pocketInner, sinA * pocketInner);
        ctx.lineTo(cosA * wheelOuter, sinA * wheelOuter);
        ctx.stroke();

        ctx.strokeStyle = '#f3d274';
        ctx.lineWidth = Math.max(1, R * 0.0045);
        ctx.beginPath();
        ctx.moveTo(cosA * pocketInner, sinA * pocketInner);
        ctx.lineTo(cosA * wheelOuter, sinA * wheelOuter);
        ctx.stroke();

        // Número tipografía nítida con ligera sombra
        const midA = i * SLICE_ANGLE;
        const textR = (wheelOuter + numberInner) / 2;
        ctx.save();
        ctx.rotate(midA + Math.PI / 2);
        ctx.font = `800 ${Math.max(9.5, Math.round(R * 0.068))}px "Inter", "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillText(String(num), 0.7, -textR + 0.9);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(num), 0, -textR);
        ctx.restore();
      }

      // Aros dorados divisores de anillos
      ctx.strokeStyle = '#f3d274';
      ctx.lineWidth = Math.max(1.6, R * 0.009);
      ctx.beginPath();
      ctx.arc(0, 0, numberInner, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, wheelOuter, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();

      // 6. Sombra interior en pozos y reflejo de laca fijo en el mundo (da sensación 3D real al girar)
      const pocketShade = ctx.createRadialGradient(cx, cy, pocketInner, cx, cy, numberInner);
      pocketShade.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
      pocketShade.addColorStop(0.5, 'rgba(0, 0, 0, 0.05)');
      pocketShade.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
      ctx.fillStyle = pocketShade;
      ctx.beginPath();
      ctx.arc(cx, cy, numberInner, 0, Math.PI * 2);
      ctx.arc(cx, cy, pocketInner, 0, Math.PI * 2, true);
      ctx.fill();

      // Cono central 3D (caoba oscura + brillo fijo superior izquierdo)
      const coneGrad = ctx.createRadialGradient(
        cx - R * 0.14,
        cy - R * 0.14,
        R * 0.02,
        cx,
        cy,
        pocketInner
      );
      coneGrad.addColorStop(0, '#5a2b16');
      coneGrad.addColorStop(0.35, '#2b1309');
      coneGrad.addColorStop(0.85, '#120b08');
      coneGrad.addColorStop(1, '#070606');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, pocketInner, 0, Math.PI * 2);
      ctx.fill();

      // Aro de latón del cono
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = Math.max(2, R * 0.012);
      ctx.beginPath();
      ctx.arc(cx, cy, pocketInner, 0, Math.PI * 2);
      ctx.stroke();

      // 7. Torreta giratoria de latón esculpido (4 brazos con pomos)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.wheelAngle);

      // Sombra de los brazos sobre el cono
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      for (let t = 0; t < 4; t++) {
        ctx.save();
        ctx.rotate((t * Math.PI) / 2);
        ctx.beginPath();
        ctx.roundRect(R * 0.04, -R * 0.014 + R * 0.02, R * 0.29, R * 0.032, R * 0.015);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(R * 0.31, R * 0.02, R * 0.032, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Brazos dorados torneados
      for (let t = 0; t < 4; t++) {
        ctx.save();
        ctx.rotate((t * Math.PI) / 2);

        const armGrad = ctx.createLinearGradient(0, -R * 0.022, 0, R * 0.022);
        armGrad.addColorStop(0, '#fff2bd');
        armGrad.addColorStop(0.45, '#d4af37');
        armGrad.addColorStop(1, '#785712');
        ctx.fillStyle = armGrad;
        ctx.beginPath();
        ctx.roundRect(R * 0.05, -R * 0.016, R * 0.27, R * 0.032, R * 0.016);
        ctx.fill();

        // Anillo decorativo a mitad del brazo
        ctx.fillStyle = '#fff0b8';
        ctx.beginPath();
        ctx.roundRect(R * 0.16, -R * 0.022, R * 0.025, R * 0.044, R * 0.01);
        ctx.fill();

        // Pomo esférico en la punta (el que agarra el crupier)
        const knobGrad = ctx.createRadialGradient(
          R * 0.305,
          -R * 0.01,
          R * 0.004,
          R * 0.31,
          0,
          R * 0.032
        );
        knobGrad.addColorStop(0, '#fff9db');
        knobGrad.addColorStop(0.45, '#e2be4a');
        knobGrad.addColorStop(1, '#6e4e0d');
        ctx.fillStyle = knobGrad;
        ctx.beginPath();
        ctx.arc(R * 0.31, 0, R * 0.031, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      // Base central de la torreta
      const baseGrad = ctx.createRadialGradient(-R * 0.03, -R * 0.03, 1, 0, 0, R * 0.115);
      baseGrad.addColorStop(0, '#fff6cc');
      baseGrad.addColorStop(0.4, '#d4af37');
      baseGrad.addColorStop(0.85, '#7c5912');
      baseGrad.addColorStop(1, '#4a3307');
      ctx.fillStyle = baseGrad;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.11, 0, Math.PI * 2);
      ctx.fill();

      // Remate superior central
      const capGrad = ctx.createRadialGradient(-R * 0.02, -R * 0.02, 1, 0, 0, R * 0.058);
      capGrad.addColorStop(0, '#ffffff');
      capGrad.addColorStop(0.45, '#f2d06b');
      capGrad.addColorStop(1, '#856215');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.058, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // 8. Brillo de estudio fijo sobre todo el rotor (para realismo 3D)
      const studioSheen = ctx.createLinearGradient(cx - R * 0.7, cy - R * 0.7, cx + R * 0.6, cy + R * 0.6);
      studioSheen.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
      studioSheen.addColorStop(0.35, 'rgba(255, 255, 255, 0.0)');
      studioSheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
      ctx.fillStyle = studioSheen;
      ctx.beginPath();
      ctx.arc(cx, cy, wheelOuter, 0, Math.PI * 2);
      ctx.fill();

      // 9. Bola nacarada con estela sutil de velocidad y sombra direccional
      if (this.ballVisible) {
        const br = R * this.ballRadiusRatio;
        const bx = cx + Math.cos(this.ballAngle) * br;
        const by = cy + Math.sin(this.ballAngle) * br;
        const ballSize = Math.max(4.8, R * 0.032);

        // Estela sutil cuando gira rápido en el carril exterior
        const absSpeed = Math.abs(this.ballAngularSpeed);
        if (this.state === 'spinning' && absSpeed > 3.5) {
          const trailArc = Math.min(0.42, (absSpeed - 3.5) * 0.026);
          const dir = this.ballAngularSpeed < 0 ? 1 : -1;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = ballSize * 1.15;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(
            cx,
            cy,
            br,
            this.ballAngle,
            this.ballAngle + dir * trailArc,
            dir < 0
          );
          ctx.stroke();
        }

        // Sombra de la bola desplazada según la luz superior izquierda
        ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
        ctx.beginPath();
        ctx.arc(bx + ballSize * 0.34, by + ballSize * 0.42, ballSize * 1.04, 0, Math.PI * 2);
        ctx.fill();

        // Esfera de marfil con reflejo especular nítido
        const ballGrad = ctx.createRadialGradient(
          bx - ballSize * 0.36,
          by - ballSize * 0.36,
          ballSize * 0.1,
          bx,
          by,
          ballSize
        );
        ballGrad.addColorStop(0, '#ffffff');
        ballGrad.addColorStop(0.55, '#eef2f7');
        ballGrad.addColorStop(0.88, '#b6c0ce');
        ballGrad.addColorStop(1, '#7a8698');
        ctx.fillStyle = ballGrad;
        ctx.beginPath();
        ctx.arc(bx, by, ballSize, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  App.RouletteWheel = RouletteWheel;
})(window);
