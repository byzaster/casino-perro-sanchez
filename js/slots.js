(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const { formatEuro, cryptoRandomInt } = App.Constants;

  const SYMBOLS = [
    { icon: '💎', name: 'Diamante', weight: 4, mult3: 40, mult4: 120, mult5: 500 },
    { icon: '👑', name: 'Corona', weight: 7, mult3: 20, mult4: 60, mult5: 200 },
    { icon: '7️⃣', name: 'Siete VIP', weight: 10, mult3: 12, mult4: 35, mult5: 100 },
    { icon: '🔔', name: 'Campana', weight: 14, mult3: 8, mult4: 20, mult5: 55 },
    { icon: '⚡', name: 'Relámpago', weight: 12, mult3: 6, mult4: 15, mult5: 40, scatter: true },
    { icon: '🍒', name: 'Cereza', weight: 22, mult3: 4, mult4: 10, mult5: 25 },
    { icon: '🍋', name: 'Limón', weight: 25, mult3: 3, mult4: 7, mult5: 18 }
  ];

  const POOL = [];
  SYMBOLS.forEach((s) => {
    for (let i = 0; i < s.weight; i++) POOL.push(s);
  });

  function pickSymbol() {
    return POOL[cryptoRandomInt(POOL.length)];
  }

  class SlotsGame {
    constructor(containerEl, wallet) {
      this.container = containerEl;
      this.wallet = wallet;
      this.bet = 50;
      this.spinning = false;
      this.freeSpins = 0;
      this.jackpot = 125000;
      this.lastWin = 0;
      this.statusMsg = 'Elige tu apuesta y pulsa GIRAR RODILLOS.';
      this.grid = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => pickSymbol()));
      this.winningCells = new Set();
      this.syncJackpot();
      this.render();
    }

    async syncJackpot(delta = 0, reset = false) {
      try {
        const res = delta > 0 || reset
          ? await fetch('/api/slots/jackpot', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ delta, reset })
            })
          : await fetch('/api/slots/jackpot', { cache: 'no-store' });
        if (res.ok) {
          const d = await res.json();
          if (typeof d.jackpot === 'number') {
            this.jackpot = d.jackpot;
            const jpEl = this.container ? this.container.querySelector('.slots-jackpot-pill strong') : null;
            if (jpEl) jpEl.textContent = formatEuro(this.jackpot);
          }
        }
      } catch (_) {}
    }

    setBet(amt) {
      if (this.spinning) return;
      this.bet = Math.max(10, Math.min(Math.max(10, this.wallet.getBalance()), Math.floor(amt)));
      App.Audio.playChipPlace();
      this.render();
    }

    spin() {
      if (this.spinning) return;
      const isFree = this.freeSpins > 0;
      const bal = this.wallet.getBalance();
      if (!isFree && bal < 10) {
        this.statusMsg = 'Saldo insuficiente. Reclama tu bonus o retira de la Bóveda.';
        this.render();
        return;
      }

      const stake = isFree ? this.bet : Math.min(bal, Math.max(10, this.bet));
      if (!isFree) {
        this.bet = stake;
        this.wallet.adjustBalance(-stake);
        const addJp = Math.round(stake * 0.12);
        this.jackpot += addJp;
        this.syncJackpot(addJp, false);
      } else {
        this.freeSpins--;
      }

      this.spinning = true;
      this.winningCells.clear();
      this.lastWin = 0;
      this.statusMsg = isFree ? `⚡ ¡TIRADA GRATIS! (${this.freeSpins} restantes)` : '🎰 Girando rodillos... ¡Mucha suerte!';
      App.Audio.playSpinLaunch();
      this.render();

      const finalGrid = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => pickSymbol()));
      setTimeout(() => {
        this.grid = finalGrid;
        this.spinning = false;
        this.evaluateWin(stake);
      }, 950);
    }

    evaluateWin(stake) {
      let totalWin = 0;
      const winNotes = [];
      let scatterCount = 0;

      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 5; c++) {
          if (this.grid[r][c].scatter) scatterCount++;
        }
      }

      // Evaluar las 3 filas horizontales + 2 diagonales (V y ^)
      const lines = [
        [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
        [[1, 0], [1, 1], [1, 2], [1, 3], [1, 4]],
        [[2, 0], [2, 1], [2, 2], [2, 3], [2, 4]],
        [[0, 0], [1, 1], [2, 2], [1, 3], [0, 4]],
        [[2, 0], [1, 1], [0, 2], [1, 3], [2, 4]]
      ];

      lines.forEach((coords) => {
        const first = this.grid[coords[0][0]][coords[0][1]];
        let match = 1;
        for (let i = 1; i < coords.length; i++) {
          const sym = this.grid[coords[i][0]][coords[i][1]];
          if (sym.icon === first.icon) match++;
          else break;
        }
        if (match >= 3) {
          const mult = match === 5 ? first.mult5 : match === 4 ? first.mult4 : first.mult3;
          const lineWin = Math.round((stake / 5) * mult);
          totalWin += lineWin;
          for (let k = 0; k < match; k++) {
            this.winningCells.add(`${coords[k][0]}-${coords[k][1]}`);
          }
          winNotes.push(`${match}x ${first.icon} (+${formatEuro(lineWin)})`);
          if (match === 5 && first.icon === '💎') {
            totalWin += this.jackpot;
            winNotes.push(`🏆 ¡BOTE PROGRESIVO +${formatEuro(this.jackpot)}!`);
            this.jackpot = 125000;
            this.syncJackpot(0, true);
          }
        }
      });

      if (scatterCount >= 3) {
        const awarded = scatterCount >= 4 ? 8 : 5;
        this.freeSpins += awarded;
        winNotes.push(`⚡ +${awarded} Tiradas Gratis`);
      }

      this.lastWin = totalWin;
      if (totalWin > 0) {
        const res = this.wallet.winWithAutoVault
          ? this.wallet.winWithAutoVault(totalWin, stake, 'roulette')
          : (() => { this.wallet.adjustBalance(totalWin, totalWin); return { toBalance: totalWin, toVault: 0 }; })();
        App.Audio.playWin(totalWin >= stake * 5);
        this.statusMsg = `🎉 ¡PREMIO ${formatEuro(totalWin)}! ${winNotes.join(' • ')}${res.toVault > 0 ? ` (+${formatEuro(res.toVault)} a Bóveda)` : ''}`;
      } else if (scatterCount >= 3) {
        App.Audio.playWin(false);
        this.statusMsg = `⚡ ¡${winNotes.join(' • ')}! Pulsa para girar gratis.`;
      } else {
        this.statusMsg = 'Sin premio en esta tirada. ¡Prueba otra vez!';
      }

      if (this.wallet.recordGameStat) {
        this.wallet.recordGameStat(totalWin > 0, totalWin, stake);
      }
      this.render();
    }

    render() {
      const cellsHtml = [];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 5; c++) {
          const sym = this.grid[r][c];
          const isWin = this.winningCells.has(`${r}-${c}`);
          cellsHtml.push(`
            <div class="slot-cell ${this.spinning ? 'is-spinning' : ''} ${isWin ? 'is-win' : ''}" style="animation-delay:${c * 70}ms">
              <span class="slot-icon">${sym.icon}</span>
            </div>
          `);
        }
      }

      this.container.innerHTML = `
        <section class="panel slots-panel">
          <div class="stage-header">
            <div class="studio-tag">
              <span class="live-dot small"></span>
              <span>SLOTS VIP • PERRO SÁNCHEZ 5×3</span>
              <span class="phase-badge phase-betting">5 Líneas • Scatter ⚡</span>
            </div>
            <div class="wheel-meta-right">
              <span class="slots-jackpot-pill">🏆 BOTE PROGRESIVO: <strong class="gold">${formatEuro(this.jackpot)}</strong></span>
              ${this.freeSpins > 0 ? `<span class="slots-freespins-pill">⚡ ${this.freeSpins} Tiradas Gratis</span>` : ''}
            </div>
          </div>

          <div class="slots-machine-wrap">
            <div class="slots-paytable-strip">
              <span>💎×5 = <strong>Bote + x500</strong></span>
              <span>👑×5 = <strong>x200</strong></span>
              <span>7️⃣×5 = <strong>x100</strong></span>
              <span>🔔×5 = <strong>x55</strong></span>
              <span>⚡×3+ = <strong>Tiradas Gratis</strong></span>
            </div>

            <div class="slots-reels-frame">
              <div class="slots-grid">${cellsHtml.join('')}</div>
            </div>

            <div class="poker-status-banner">${this.statusMsg}</div>

            <div class="slots-controls">
              <div class="bj-bet-chips">
                ${[10, 50, 250, 1000, 5000].map((v) => `<button class="btn btn-subtle bj-chip-btn ${this.bet === v ? 'active' : ''}" data-slot-bet="${v}" type="button" ${this.spinning ? 'disabled' : ''}>${formatEuro(v)}</button>`).join('')}
              </div>
              <button id="btn-slots-spin" class="btn btn-spin bj-deal-lg" type="button" ${this.spinning ? 'disabled' : ''}>
                ${this.spinning ? '🎰 Girando...' : this.freeSpins > 0 ? `⚡ TIRADA GRATIS (${this.freeSpins})` : `🎰 GIRAR (${formatEuro(this.bet)})`}
              </button>
            </div>
          </div>
        </section>
      `;

      const spinBtn = document.getElementById('btn-slots-spin');
      if (spinBtn) spinBtn.addEventListener('click', () => this.spin());
      this.container.querySelectorAll('[data-slot-bet]').forEach((b) => {
        b.addEventListener('click', () => this.setBet(Number(b.dataset.slotBet)));
      });
    }
  }

  App.SlotsGame = SlotsGame;
})(window);
