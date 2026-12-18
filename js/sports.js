(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const { formatEuro, cryptoRandomInt } = App.Constants;

  const FIXTURES_POOL = [
    {
      id: 'm1',
      sport: 'futbol',
      sportLabel: '⚽ Fútbol',
      league: 'LaLiga • Jornada VIP',
      live: true,
      clock: 'EN VIVO • 64\'',
      home: 'Real Madrid',
      away: 'FC Barcelona',
      options: [
        { code: '1', label: 'Real Madrid', odd: 2.05 },
        { code: 'X', label: 'Empate', odd: 3.45 },
        { code: '2', label: 'FC Barcelona', odd: 3.25 }
      ]
    },
    {
      id: 'm2',
      sport: 'futbol',
      sportLabel: '⚽ Fútbol',
      league: 'Champions League',
      live: false,
      clock: 'Hoy • 21:00',
      home: 'Atlético Madrid',
      away: 'Bayern Múnich',
      options: [
        { code: '1', label: 'Atlético', odd: 2.65 },
        { code: 'X', label: 'Empate', odd: 3.30 },
        { code: '2', label: 'Bayern', odd: 2.55 }
      ]
    },
    {
      id: 'm3',
      sport: 'futbol',
      sportLabel: '⚽ Fútbol',
      league: 'Premier League',
      live: true,
      clock: 'EN VIVO • 38\'',
      home: 'Manchester City',
      away: 'Arsenal',
      options: [
        { code: '1', label: 'Man. City', odd: 1.95 },
        { code: 'X', label: 'Empate', odd: 3.60 },
        { code: '2', label: 'Arsenal', odd: 3.70 }
      ]
    },
    {
      id: 'm4',
      sport: 'baloncesto',
      sportLabel: '🏀 Baloncesto',
      league: 'Euroliga',
      live: true,
      clock: 'EN VIVO • 3er Cuarto',
      home: 'Real Madrid Baloncesto',
      away: 'Olympiacos',
      options: [
        { code: '1', label: 'Real Madrid', odd: 1.72 },
        { code: '2', label: 'Olympiacos', odd: 2.12 }
      ]
    },
    {
      id: 'm5',
      sport: 'baloncesto',
      sportLabel: '🏀 Baloncesto',
      league: 'NBA',
      live: false,
      clock: 'Madrugada • 02:30',
      home: 'Boston Celtics',
      away: 'LA Lakers',
      options: [
        { code: '1', label: 'Celtics', odd: 1.62 },
        { code: '2', label: 'Lakers', odd: 2.30 }
      ]
    },
    {
      id: 'm6',
      sport: 'tenis',
      sportLabel: '🎾 Tenis',
      league: 'ATP Masters 1000',
      live: true,
      clock: 'EN VIVO • Set 2',
      home: 'Carlos Alcaraz',
      away: 'Jannik Sinner',
      options: [
        { code: '1', label: 'C. Alcaraz', odd: 1.85 },
        { code: '2', label: 'J. Sinner', odd: 1.95 }
      ]
    },
    {
      id: 'm7',
      sport: 'motor',
      sportLabel: '🏎️ Motor',
      league: 'Fórmula 1 • Gran Premio',
      live: false,
      clock: 'Domingo • 15:00',
      home: 'Fernando Alonso (Top 3)',
      away: 'Max Verstappen (Victoria)',
      options: [
        { code: '1', label: 'Podio Alonso', odd: 3.40 },
        { code: '2', label: 'Gana Verstappen', odd: 1.65 }
      ]
    }
  ];

  function pickWeightedWinner(options) {
    const weights = options.map((o) => 1 / o.odd);
    const totalW = weights.reduce((s, w) => s + w, 0);
    let r = (cryptoRandomInt(10000) / 10000) * totalW;
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) return options[i];
    }
    return options[0];
  }

  function generateScoreForOutcome(match, winningCode) {
    if (match.sport === 'futbol') {
      if (winningCode === 'X') {
        const g = cryptoRandomInt(3);
        return `${g} - ${g}`;
      }
      const loser = cryptoRandomInt(2);
      const winner = loser + 1 + cryptoRandomInt(2);
      return winningCode === '1' ? `${winner} - ${loser}` : `${loser} - ${winner}`;
    }
    if (match.sport === 'baloncesto') {
      const low = 76 + cryptoRandomInt(18);
      const high = low + 3 + cryptoRandomInt(12);
      return winningCode === '1' ? `${high} - ${low}` : `${low} - ${high}`;
    }
    if (match.sport === 'tenis') {
      const setsLoser = cryptoRandomInt(2);
      return winningCode === '1' ? `2 - ${setsLoser}` : `${setsLoser} - 2`;
    }
    return winningCode === '1' ? 'Alonso P3' : 'Verstappen P1';
  }

  class Sportsbook {
    constructor(containerEl, wallet) {
      this.container = containerEl;
      this.wallet = wallet;
      this.storageKey = 'casino_royale_sports_v1';

      this.activeSport = 'all';
      this.fixtures = FIXTURES_POOL.map((f) => ({ ...f, result: null }));
      this.slip = []; // [{ matchId, matchTitle, code, label, odd }]
      this.stake = 25;
      this.tickets = []; // [{ id, picks, stake, totalOdd, potentialWin, status: 'pending'|'won'|'lost', payout }]
      this.feedbackMsg = '';

      this.loadSportsState();
      this.render();
    }

    loadSportsState() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.tickets)) this.tickets = parsed.tickets.slice(0, 20);
        if (Array.isArray(parsed.fixtures) && parsed.fixtures.length === FIXTURES_POOL.length) {
          this.fixtures = parsed.fixtures;
        }
        if (Number(parsed.stake) > 0) this.stake = Number(parsed.stake);
      } catch (_) {}
    }

    saveSportsState() {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify({
          tickets: this.tickets.slice(0, 20),
          fixtures: this.fixtures,
          stake: this.stake
        }));
      } catch (_) {}
    }

    togglePick(matchId, optionCode) {
      const match = this.fixtures.find((m) => m.id === matchId);
      if (!match || match.result) return;
      const opt = match.options.find((o) => o.code === optionCode);
      if (!opt) return;

      const existingIdx = this.slip.findIndex((s) => s.matchId === matchId);
      if (existingIdx >= 0 && this.slip[existingIdx].code === optionCode) {
        this.slip.splice(existingIdx, 1);
        App.Audio.playChipRemove();
      } else {
        const pick = {
          matchId: match.id,
          matchTitle: `${match.home} vs ${match.away}`,
          code: opt.code,
          label: opt.label,
          odd: opt.odd
        };
        if (existingIdx >= 0) {
          this.slip[existingIdx] = pick;
        } else {
          this.slip.push(pick);
        }
        App.Audio.playChipPlace();
      }
      this.feedbackMsg = '';
      this.render();
    }

    getTotalOdd() {
      if (this.slip.length === 0) return 0;
      return this.slip.reduce((acc, p) => acc * p.odd, 1);
    }

    placeBet() {
      if (this.slip.length === 0) {
        this.feedbackMsg = 'Selecciona al menos una cuota del panel izquierdo.';
        this.render();
        return;
      }

      const stake = Math.floor(Number(this.stake));
      if (!Number.isFinite(stake) || stake <= 0) {
        this.feedbackMsg = 'Introduce un importe válido mayor que 0 €.';
        this.render();
        return;
      }

      if (stake > this.wallet.getBalance()) {
        this.feedbackMsg = 'Saldo insuficiente. Reclama tu bonus o retira fichas de tu Bóveda.';
        this.render();
        return;
      }

      const totalOdd = Number(this.getTotalOdd().toFixed(2));
      const potentialWin = Math.round(stake * totalOdd);

      this.wallet.adjustBalance(-stake);
      App.Audio.playChipPlace();

      this.tickets.unshift({
        id: `TK-${Date.now().toString().slice(-4)}`,
        picks: this.slip.map((s) => ({ ...s, outcome: null })),
        stake,
        totalOdd,
        potentialWin,
        status: 'pending',
        payout: 0
      });

      this.slip = [];
      this.feedbackMsg = `¡Boleto confirmado por ${formatEuro(stake)}! Pulsa "Simular resultados" para resolver.`;
      this.saveSportsState();
      this.render();
    }

    simulatePendingTickets() {
      const pending = this.tickets.filter((t) => t.status === 'pending');
      if (pending.length === 0) return;

      // Resolver cada partido pendiente una sola vez por ronda
      const matchResults = new Map();
      this.fixtures.forEach((m) => {
        if (!m.result) {
          const winner = pickWeightedWinner(m.options);
          const score = generateScoreForOutcome(m, winner.code);
          m.result = { code: winner.code, label: winner.label, score };
        }
        matchResults.set(m.id, m.result);
      });

      let totalPayout = 0;
      pending.forEach((ticket) => {
        let allWon = true;
        ticket.picks.forEach((pick) => {
          const res = matchResults.get(pick.matchId);
          pick.outcome = res;
          if (!res || res.code !== pick.code) {
            allWon = false;
          }
        });

        if (allWon) {
          ticket.status = 'won';
          ticket.payout = ticket.potentialWin;
          totalPayout += ticket.payout;
        } else {
          ticket.status = 'lost';
          ticket.payout = 0;
        }
      });

      if (totalPayout > 0) {
        this.wallet.adjustBalance(totalPayout, totalPayout);
        App.Audio.playWin(totalPayout >= 150);
        this.feedbackMsg = `¡Enhorabuena! Has ganado ${formatEuro(totalPayout)} en tus apuestas deportivas.`;
      } else {
        App.Audio.playChipRemove();
        this.feedbackMsg = 'Resultados simulados. Esta vez no hubo acierto; abre una nueva jornada.';
      }

      this.saveSportsState();
      this.render();
    }

    resetFixtures() {
      this.fixtures = FIXTURES_POOL.map((f) => ({
        ...f,
        result: null,
        options: f.options.map((o) => ({
          ...o,
          odd: Number(Math.max(1.25, o.odd + (Math.random() - 0.5) * 0.2).toFixed(2))
        }))
      }));
      this.slip = [];
      this.feedbackMsg = 'Nueva jornada lista con cuotas actualizadas.';
      this.saveSportsState();
      this.render();
    }

    render() {
      const visibleFixtures =
        this.activeSport === 'all'
          ? this.fixtures
          : this.fixtures.filter((f) => f.sport === this.activeSport);

      const totalOdd = this.getTotalOdd();
      const potential = Math.round((Number(this.stake) || 0) * totalOdd);
      const hasPendingTickets = this.tickets.some((t) => t.status === 'pending');

      const sportTabsHtml = [
        { id: 'all', label: 'Todos' },
        { id: 'futbol', label: '⚽ Fútbol' },
        { id: 'baloncesto', label: '🏀 Baloncesto' },
        { id: 'tenis', label: '🎾 Tenis' },
        { id: 'motor', label: '🏎️ Motor' }
      ]
        .map(
          (tab) => `
          <button class="btn btn-subtle sports-filter-btn ${this.activeSport === tab.id ? 'active-filter' : ''}" data-sport="${tab.id}" type="button">
            ${tab.label}
          </button>
        `
        )
        .join('');

      const matchesHtml = visibleFixtures
        .map((match) => {
          const selectedPick = this.slip.find((s) => s.matchId === match.id);
          const optsHtml = match.options
            .map((opt) => {
              const isSelected = selectedPick && selectedPick.code === opt.code;
              const isWinner = match.result && match.result.code === opt.code;
              return `
                <button
                  class="odd-btn ${isSelected ? 'selected' : ''} ${isWinner ? 'won-odd' : ''}"
                  data-match="${match.id}"
                  data-code="${opt.code}"
                  type="button"
                  ${match.result ? 'disabled' : ''}
                >
                  <span class="odd-label">${opt.code} · ${opt.label}</span>
                  <strong class="odd-val">${opt.odd.toFixed(2)}</strong>
                </button>
              `;
            })
            .join('');

          return `
            <article class="match-card">
              <div class="match-top">
                <span class="match-league">${match.sportLabel} · ${match.league}</span>
                ${
                  match.result
                    ? `<span class="match-result-pill">Final: ${match.result.score}</span>`
                    : `<span class="match-clock ${match.live ? 'is-live' : ''}">${match.clock}</span>`
                }
              </div>
              <div class="match-teams">
                <strong>${match.home}</strong>
                <span class="vs-sep">vs</span>
                <strong>${match.away}</strong>
              </div>
              <div class="match-odds-row">${optsHtml}</div>
            </article>
          `;
        })
        .join('');

      const slipItemsHtml =
        this.slip.length === 0
          ? `<p class="slip-empty">Pulsa sobre cualquier cuota para añadirla a tu boleto (simple o combinada).</p>`
          : this.slip
              .map(
                (pick) => `
              <div class="slip-item">
                <div>
                  <span class="slip-match">${pick.matchTitle}</span>
                  <strong class="slip-pick">${pick.code} · ${pick.label}</strong>
                </div>
                <div class="slip-right">
                  <span class="slip-odd">${pick.odd.toFixed(2)}</span>
                  <button class="btn-remove-pick" data-match="${pick.matchId}" type="button" title="Quitar selección">✕</button>
                </div>
              </div>
            `
              )
              .join('');

      const ticketsHtml =
        this.tickets.length === 0
          ? `<p class="slip-empty">No tienes apuestas realizadas todavía.</p>`
          : this.tickets
              .slice(0, 6)
              .map(
                (t) => `
              <div class="ticket-card ${t.status}">
                <div class="ticket-head">
                  <span>${t.id} • ${t.picks.length > 1 ? 'Combinada' : 'Simple'} (${t.picks.length})</span>
                  <strong class="ticket-status-label">
                    ${
                      t.status === 'pending'
                        ? 'En juego'
                        : t.status === 'won'
                        ? `Ganada +${formatEuro(t.payout)}`
                        : 'Fallada'
                    }
                  </strong>
                </div>
                <div class="ticket-picks">
                  ${t.picks
                    .map(
                      (p) => `
                    <div class="ticket-pick-line">
                      <span>${p.matchTitle}: <b>${p.label}</b> (${p.odd.toFixed(2)})</span>
                      ${p.outcome ? `<small>${p.outcome.score}</small>` : ''}
                    </div>
                  `
                    )
                    .join('')}
                </div>
                <div class="ticket-foot">
                  <span>Apostado: ${formatEuro(t.stake)}</span>
                  <span>Cuota: ${t.totalOdd.toFixed(2)}</span>
                </div>
              </div>
            `
              )
              .join('');

      this.container.innerHTML = `
        <div class="sports-grid">
          <section class="panel sports-fixtures-panel">
            <div class="stage-header">
              <div class="studio-tag">
                <span class="live-dot small"></span>
                <span>APUESTAS DEPORTIVAS • SIMULADOR EN VIVO</span>
              </div>
              <div class="sports-header-actions">
                <button id="btn-sports-new-round" class="btn btn-subtle" type="button">↻ Nueva jornada</button>
              </div>
            </div>

            <div class="sports-filter-bar">${sportTabsHtml}</div>
            <div class="matches-list">${matchesHtml}</div>
          </section>

          <aside class="panel sports-slip-panel">
            <div class="stage-header">
              <span class="wheel-title">BOLETO DE APUESTAS</span>
              <span class="demo-tag">${this.slip.length > 1 ? 'Combinada' : 'Simple'}</span>
            </div>

            <div class="slip-body">
              <div class="slip-items">${slipItemsHtml}</div>

              <div class="slip-stake-box">
                <div class="slip-presets">
                  ${[10, 25, 50, 100]
                    .map(
                      (v) => `<button class="btn btn-subtle slip-preset-btn" data-amt="${v}" type="button">${v} €</button>`
                    )
                    .join('')}
                </div>
                <div class="side-custom-deposit">
                  <input id="sports-stake-input" type="number" min="1" step="1" value="${this.stake}" aria-label="Importe de apuesta deportiva en euros" />
                  <button id="btn-place-sports-bet" class="btn btn-gold" type="button" ${this.slip.length === 0 ? 'disabled' : ''}>Apostar</button>
                </div>

                <div class="slip-summary">
                  <div><span>Cuota total:</span> <strong>${totalOdd ? totalOdd.toFixed(2) : '0.00'}</strong></div>
                  <div><span>Ganancia potencial:</span> <strong class="emerald">${formatEuro(potential)}</strong></div>
                </div>

                ${this.feedbackMsg ? `<p class="side-deposit-feedback success">${this.feedbackMsg}</p>` : ''}
              </div>

              <div class="tickets-section">
                <div class="tickets-header">
                  <span>Mis boletos</span>
                  <button id="btn-simulate-sports" class="btn btn-bonus ${hasPendingTickets ? 'ready' : 'cooldown'}" type="button" ${!hasPendingTickets ? 'disabled' : ''}>
                    ▶ Simular resultados
                  </button>
                </div>
                <div class="tickets-list">${ticketsHtml}</div>
              </div>
            </div>
          </aside>
        </div>
      `;

      // Bindings
      this.container.querySelectorAll('.sports-filter-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.activeSport = btn.dataset.sport;
          this.render();
        });
      });

      this.container.querySelectorAll('.odd-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.togglePick(btn.dataset.match, btn.dataset.code);
        });
      });

      this.container.querySelectorAll('.btn-remove-pick').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pick = this.slip.find((s) => s.matchId === btn.dataset.match);
          if (pick) this.togglePick(pick.matchId, pick.code);
        });
      });

      this.container.querySelectorAll('.slip-preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.stake = Number(btn.dataset.amt);
          this.render();
        });
      });

      const stakeInput = document.getElementById('sports-stake-input');
      if (stakeInput) {
        stakeInput.addEventListener('input', (e) => {
          this.stake = Math.max(0, Math.floor(Number(e.target.value) || 0));
          const sumEl = this.container.querySelector('.slip-summary .emerald');
          if (sumEl) {
            sumEl.textContent = formatEuro(Math.round(this.stake * this.getTotalOdd()));
          }
        });
      }

      const placeBtn = document.getElementById('btn-place-sports-bet');
      if (placeBtn) placeBtn.addEventListener('click', () => this.placeBet());

      const simBtn = document.getElementById('btn-simulate-sports');
      if (simBtn) simBtn.addEventListener('click', () => this.simulatePendingTickets());

      const newRoundBtn = document.getElementById('btn-sports-new-round');
      if (newRoundBtn) newRoundBtn.addEventListener('click', () => this.resetFixtures());
    }
  }

  App.Sportsbook = Sportsbook;
})(window);
