(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const { formatEuro, cryptoRandomInt } = App.Constants;

  const SYMBOLS = [
    { icon: '💎', name: 'Diamante', weight: 4, mult3: 40, mult4: 120, mult5: 500 },
    { icon: '👑', name: 'Corona', weight: 7, mult3: 20, mult4: 60, mult5: 200 },
    { icon: '7️⃣', name: 'Siete VIP', weight: 10, mult3: 12, mult4: 35, mult5: 100 },
    { icon: '🔔', name: 'Campana', weight: 14, mult3: 8, mult4: 20, mult5: 55 },
    { icon: '⚡', name: 'Relámpago', weight: 4, mult3: 6, mult4: 15, mult5: 40, scatter: true },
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
      this.bet = 250;
      this.spinning = false;
      this.freeSpins = 0;
      this.jackpot = 125000;
      this.lastWin = 0;
      this.statusMsg = 'Elige tu apuesta y pulsa GIRAR RODILLOS.';
      this.grid = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => pickSymbol()));
      this.winningCells = new Set();
      this.chat = [
        { id: 'sc0', sender: 'Crupier', text: '🎰 Slots VIP Global listo. ¡El bote sube con todas las apuestas!', isSystem: true, time: 'Ahora' }
      ];
      this.lastChatSig = '';
      this.loadLocalSlots();
      this.syncState();
      setInterval(() => {
        if (this.container && !this.container.classList.contains('hidden') && !this.spinning) {
          this.syncState();
        }
      }, 3000);
      this.render();
    }

    loadLocalSlots() {
      try {
        const raw = localStorage.getItem('casino_royale_slots_v1');
        if (!raw) return;
        const s = JSON.parse(raw);
        if (!s || typeof s !== 'object') return;
        if (Number.isFinite(Number(s.bet)) && Number(s.bet) >= 10) this.bet = Math.floor(Number(s.bet));
        if (Number.isFinite(Number(s.freeSpins)) && Number(s.freeSpins) >= 0) this.freeSpins = Math.floor(Number(s.freeSpins));
        if (Number.isFinite(Number(s.jackpot)) && Number(s.jackpot) >= 125000) this.jackpot = Math.floor(Number(s.jackpot));
        if (Array.isArray(s.grid) && s.grid.length === 3) this.grid = s.grid;
        if (typeof s.statusMsg === 'string' && s.statusMsg) this.statusMsg = s.statusMsg;
      } catch (_) {}
    }

    saveLocalSlots() {
      try {
        localStorage.setItem('casino_royale_slots_v1', JSON.stringify({
          bet: this.bet,
          freeSpins: this.freeSpins,
          jackpot: this.jackpot,
          grid: this.grid,
          statusMsg: this.statusMsg
        }));
      } catch (_) {}
    }

    async syncState() {
      try {
        const res = await fetch('/api/slots/state', { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        if (typeof d.jackpot === 'number' && d.jackpot >= 125000) {
          this.jackpot = Math.max(this.jackpot, d.jackpot);
          const jpEl = this.container ? this.container.querySelector('.slots-jackpot-pill strong') : null;
          if (jpEl) jpEl.textContent = formatEuro(this.jackpot);
          const mqEl = this.container ? this.container.querySelector('.slots-marquee-val') : null;
          if (mqEl) mqEl.textContent = `🏆 ${formatEuro(this.jackpot)}`;
        }
        if (Array.isArray(d.chat)) {
          this.chat = d.chat;
          this.renderChatOnly();
        }
      } catch (_) {}
    }

    async sendChat(text) {
      const clean = String(text || '').trim().slice(0, 160);
      if (!clean) return;
      const prof = this.wallet && this.wallet.getProfile ? this.wallet.getProfile() : { name: 'Jugador' };
      const sender = prof.name || 'Jugador';
      this.chat.push({
        id: 'loc_' + Date.now(),
        sender,
        text: clean,
        isSystem: false,
        time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      });
      if (this.chat.length > 30) this.chat.shift();
      this.renderChatOnly();
      try {
        await fetch('/api/slots/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sender, text: clean })
        });
      } catch (_) {}
    }

    renderChatOnly() {
      const box = document.getElementById('slots-chat-messages');
      if (!box) return;
      const sig = this.chat.map((m) => m.id).join('|');
      if (sig === this.lastChatSig) return;
      this.lastChatSig = sig;
      box.innerHTML = this.chat.map((m) => {
        const s = String(m.sender || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const t = String(m.text || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<div class="chat-msg ${m.isSystem ? 'sys' : ''}"><div class="chat-msg-head"><strong>${s}</strong><span>${m.time || ''}</span></div><div class="chat-msg-body">${t}</div></div>`;
      }).join('');
      box.scrollTop = box.scrollHeight;
    }

    async syncJackpot(delta = 0, reset = false) {
      try {
        const prof = this.wallet && this.wallet.getProfile ? this.wallet.getProfile() : { name: 'Jugador' };
        const res = delta > 0 || reset
          ? await fetch('/api/slots/jackpot', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ delta, reset, winnerName: reset ? (prof.name || 'Jugador') : '' })
            })
          : await fetch('/api/slots/jackpot', { cache: 'no-store' });
        if (res.ok) {
          const d = await res.json();
          if (typeof d.jackpot === 'number') {
            this.jackpot = d.jackpot;
            this.saveLocalSlots();
            const jpEl = this.container ? this.container.querySelector('.slots-jackpot-pill strong') : null;
            if (jpEl) jpEl.textContent = formatEuro(this.jackpot);
            const mqEl = this.container ? this.container.querySelector('.slots-marquee-val') : null;
            if (mqEl) mqEl.textContent = `🏆 ${formatEuro(this.jackpot)}`;
          }
        }
      } catch (_) {}
    }

    setBet(amt) {
      if (this.spinning) return;
      this.bet = Math.max(10, Math.min(Math.max(10, this.wallet.getBalance()), Math.floor(amt)));
      this.saveLocalSlots();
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
        const addJp = Math.round(stake * 0.20);
        this.jackpot += addJp;
        this.syncJackpot(addJp, false);
      } else {
        this.freeSpins--;
      }

      this.spinning = true;
      this.leverPulled = true;
      this.stoppedCols = [false, false, false, false, false];
      this.winningCells.clear();
      this.lastWin = 0;
      this.statusMsg = isFree ? `⚡ ¡TIRADA GRATIS! (${this.freeSpins} restantes)` : '🎰 Girando rodillos... ¡Mucha suerte!';
      App.Audio.playSpinLaunch();

      const liveLever = document.getElementById('btn-slots-lever');
      if (liveLever) liveLever.classList.add('is-pulled');

      setTimeout(() => {
        if (this.spinning) {
          this.leverPulled = false;
          const lv = document.getElementById('btn-slots-lever');
          if (lv) lv.classList.remove('is-pulled');
        }
      }, 480);

      this.render();
      const postLever = document.getElementById('btn-slots-lever');
      if (postLever && this.leverPulled) {
        const arm = postLever.querySelector('.slots-lever-arm');
        if (arm) {
          arm.style.transform = 'perspective(320px) rotateX(0deg)';
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              arm.style.transform = '';
            });
          });
        }
      }

      const finalGrid = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => pickSymbol()));
      const cycleTimer = setInterval(() => {
        for (let c = 0; c < 5; c++) {
          if (this.stoppedCols[c]) continue;
          for (let r = 0; r < 3; r++) {
            const sym = pickSymbol();
            const cellEl = this.container.querySelector(`[data-slot-cell="${r}-${c}"] .slot-icon`);
            if (cellEl) cellEl.textContent = sym.icon;
          }
        }
      }, 75);

      const stopDelays = [620, 820, 1020, 1220, 1420];
      stopDelays.forEach((delay, col) => {
        setTimeout(() => {
          this.stoppedCols[col] = true;
          for (let r = 0; r < 3; r++) {
            this.grid[r][col] = finalGrid[r][col];
            const box = this.container.querySelector(`[data-slot-cell="${r}-${col}"]`);
            if (box) {
              box.classList.remove('is-spinning');
              box.classList.add('is-landed');
              const ic = box.querySelector('.slot-icon');
              if (ic) ic.textContent = finalGrid[r][col].icon;
            }
          }
          if (App.Audio && App.Audio.playCheckTap) App.Audio.playCheckTap();
        }, delay);
      });

      setTimeout(() => {
        clearInterval(cycleTimer);
        this.leverPulled = false;
        this.spinning = false;
        this.evaluateWin(stake, isFree);
      }, 1520);
    }

    evaluateWin(stake, wasFree = false) {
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

      if (!wasFree && scatterCount >= 4) {
        const awarded = scatterCount >= 5 ? 6 : 3;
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
        if (totalWin >= stake * 5 && App.showBigWinBanner) {
          App.showBigWinBanner('🎰 ¡BIG WIN EN SLOTS!', totalWin);
        }
      } else if (!wasFree && scatterCount >= 4) {
        App.Audio.playWin(false);
        this.statusMsg = `⚡ ¡${winNotes.join(' • ')}! Pulsa para girar gratis.`;
      } else {
        this.statusMsg = 'Sin premio en esta tirada. ¡Prueba otra vez!';
      }

      if (this.wallet.recordGameStat) {
        this.wallet.recordGameStat(totalWin > 0, totalWin, stake, 'Slots VIP');
      }
      if (this.wallet.onMissionProgress) {
        this.wallet.onMissionProgress('slots_spins', 1);
        if (totalWin > 0) this.wallet.onMissionProgress('slots_wins', 1);
      }
      this.saveLocalSlots();
      this.render();
    }

    render() {
      const cellsHtml = [];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 5; c++) {
          const sym = this.grid[r][c];
          const isWin = this.winningCells.has(`${r}-${c}`);
          const isColSpinning = this.spinning && (!this.stoppedCols || !this.stoppedCols[c]);
          cellsHtml.push(`
            <div class="slot-cell ${isColSpinning ? 'is-spinning' : ''} ${isWin ? 'is-win' : ''}" data-slot-cell="${r}-${c}">
              <span class="slot-icon">${sym.icon}</span>
            </div>
          `);
        }
      }

      this.lastChatSig = '';
      this.container.innerHTML = `
        <div class="slots-workspace">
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
            <div class="slots-marquee">
              <div class="slots-marquee-sub">🎰 CASINO PERRO SÁNCHEZ • MEGA JACKPOT ACUMULADO</div>
              <div class="slots-marquee-val">🏆 ${formatEuro(this.jackpot)}</div>
            </div>

            <div class="slots-paytable-strip">
              <span>💎×5 = <strong>Bote + x500</strong></span>
              <span>👑×5 = <strong>x200</strong></span>
              <span>7️⃣×5 = <strong>x100</strong></span>
              <span>🔔×5 = <strong>x55</strong></span>
              <span>⚡×4+ = <strong>Tiradas Gratis</strong></span>
            </div>

            <div class="slots-cabinet-row">
              <div class="slots-reels-frame">
                <div class="slots-grid">${cellsHtml.join('')}</div>
              </div>
              <button id="btn-slots-lever" class="slots-lever-mount ${this.leverPulled ? 'is-pulled' : ''}" type="button" ${this.spinning ? 'disabled' : ''} title="Tira de la palanca hacia abajo para girar">
                <span class="slots-lever-base"></span>
                <span class="slots-lever-arm">
                  <span class="slots-lever-knob"></span>
                </span>
                <span class="slots-lever-label">${this.spinning ? 'GIRANDO' : 'TIRAR'}</span>
              </button>
            </div>

            <div class="poker-status-banner">${this.statusMsg}</div>

            <div class="slots-controls">
              <div class="bj-bet-chips">
                ${[50, 250, 1000, 5000, 10000, 25000, 50000].map((v) => `<button class="btn btn-subtle bj-chip-btn ${this.bet === v ? 'active' : ''}" data-slot-bet="${v}" type="button" ${this.spinning ? 'disabled' : ''}>${formatEuro(v)}</button>`).join('')}
              </div>
              <div class="slots-custom-bet">
                <input id="slots-custom-input" class="custom-bet-input" type="number" min="10" step="100" value="${this.bet}" placeholder="Otra apuesta" ${this.spinning ? 'disabled' : ''} />
                <button id="btn-slots-set-bet" class="btn btn-gold-outline" type="button" ${this.spinning ? 'disabled' : ''}>Fijar</button>
              </div>
              <button id="btn-slots-spin" class="btn btn-spin bj-deal-lg" type="button" ${this.spinning ? 'disabled' : ''}>
                ${this.spinning ? '🎰 Girando...' : this.freeSpins > 0 ? `⚡ TIRADA GRATIS (${this.freeSpins})` : `🎰 GIRAR (${formatEuro(this.bet)})`}
              </button>
            </div>
          </div>
        </section>
        <aside class="panel poker-chat-panel slots-chat-panel" aria-label="Chat global de Slots VIP">
          <div class="stage-header poker-chat-header">
            <div class="studio-tag">
              <span class="live-dot small"></span>
              <span>CHAT GLOBAL SLOTS</span>
            </div>
            <span class="chat-mode-pill">En Vivo</span>
          </div>
          <div id="slots-chat-messages" class="poker-chat-messages" aria-live="polite"></div>
          <div class="poker-chat-quick">
            <button class="chat-quick-btn" data-slot-msg="🎰 ¡Vamos a por el bote!" type="button">🎰 Bote</button>
            <button class="chat-quick-btn" data-slot-msg="💎 ¡Vaya premio!" type="button">💎 Premio</button>
            <button class="chat-quick-btn" data-slot-msg="🔥 ¡Suerte a todos!" type="button">🔥 Suerte</button>
          </div>
          <form id="slots-chat-form" class="poker-chat-form">
            <input id="slots-chat-input" class="poker-chat-input" type="text" maxlength="160" placeholder="Habla en el chat global..." autocomplete="off" />
            <button class="btn btn-gold poker-chat-send" type="submit">Enviar</button>
          </form>
        </aside>
        </div>
      `;
      this.renderChatOnly();
      const sChatForm = document.getElementById('slots-chat-form');
      const sChatInp = document.getElementById('slots-chat-input');
      if (sChatForm && sChatInp) {
        sChatForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const txt = sChatInp.value.trim();
          if (txt) {
            this.sendChat(txt);
            sChatInp.value = '';
          }
        });
      }
      this.container.querySelectorAll('[data-slot-msg]').forEach((b) => {
        b.addEventListener('click', () => this.sendChat(b.dataset.slotMsg));
      });

      const spinBtn = document.getElementById('btn-slots-spin');
      if (spinBtn) spinBtn.addEventListener('click', () => this.spin());
      const leverBtn = document.getElementById('btn-slots-lever');
      if (leverBtn) {
        const armEl = leverBtn.querySelector('.slots-lever-arm');
        let startY = null;
        let pulled = false;
        const onMove = (mv) => {
          if (startY === null || this.spinning || !armEl) return;
          const dy = Math.max(0, Math.min(95, mv.clientY - startY));
          const deg = Math.round((dy / 95) * 72);
          armEl.style.transition = 'none';
          armEl.style.transform = `perspective(320px) rotateX(${deg}deg)`;
          if (dy >= 36) pulled = true;
        };
        const onUp = (up) => {
          if (startY === null) return;
          const dy = up.clientY - startY;
          startY = null;
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          if (armEl) {
            armEl.style.transition = '';
            armEl.style.transform = '';
          }
          if (!this.spinning && (pulled || Math.abs(dy) < 10)) {
            this.spin();
          }
          pulled = false;
        };
        leverBtn.addEventListener('pointerdown', (e) => {
          if (this.spinning) return;
          e.preventDefault();
          startY = e.clientY;
          pulled = false;
          document.addEventListener('pointermove', onMove);
          document.addEventListener('pointerup', onUp);
        });
      }
      this.container.querySelectorAll('[data-slot-bet]').forEach((b) => {
        b.addEventListener('click', () => this.setBet(Number(b.dataset.slotBet)));
      });
      const setCustomBtn = document.getElementById('btn-slots-set-bet');
      const customInp = document.getElementById('slots-custom-input');
      if (setCustomBtn && customInp) {
        setCustomBtn.addEventListener('click', () => {
          const val = Math.floor(Number(customInp.value));
          if (Number.isFinite(val) && val >= 10) this.setBet(val);
        });
      }
    }
  }

  App.SlotsGame = SlotsGame;
})(window);
