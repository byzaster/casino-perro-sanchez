(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const { formatEuro, cryptoRandomInt } = App.Constants;

  const SUITS = [
    { symbol: '♠', color: 'black', cls: 'suit-spades' },
    { symbol: '♥', color: 'red', cls: 'suit-hearts' },
    { symbol: '♦', color: 'red', cls: 'suit-diamonds' },
    { symbol: '♣', color: 'black', cls: 'suit-clubs' }
  ];

  const RANKS = [
    { label: 'A', val: 11 }, { label: '2', val: 2 }, { label: '3', val: 3 },
    { label: '4', val: 4 }, { label: '5', val: 5 }, { label: '6', val: 6 },
    { label: '7', val: 7 }, { label: '8', val: 8 }, { label: '9', val: 9 },
    { label: '10', val: 10 }, { label: 'J', val: 10 }, { label: 'Q', val: 10 },
    { label: 'K', val: 10 }
  ];

  function buildShoe() {
    const deck = [];
    for (let s = 0; s < 4; s++) {
      for (const suit of SUITS) {
        for (const rank of RANKS) {
          deck.push({ label: rank.label, val: rank.val, suit: suit.symbol, color: suit.color, cls: suit.cls });
        }
      }
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = cryptoRandomInt(i + 1);
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function scoreHand(cards) {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
      total += c.val;
      if (c.label === 'A') aces++;
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces--;
    }
    return total;
  }

  class BlackjackGame {
    constructor(containerEl, wallet) {
      this.container = containerEl;
      this.wallet = wallet;
      this.shoe = buildShoe();
      this.bet = 100;
      this.stage = 'betting'; // 'betting' | 'playing' | 'dealer' | 'done'
      this.dealerCards = [];
      this.hands = [{ cards: [], bet: 0, done: false, doubled: false, result: '' }];
      this.activeHandIdx = 0;
      this.statusMsg = 'Elige tu apuesta y pulsa "Repartir 21".';
      this.dealer = App.PokerDealer ? new App.PokerDealer() : null;
      this.dealerSpeech = '¡Bienvenidos a Blackjack 21! El Blackjack paga 3:2.';
      this.render();
    }

    drawCard() {
      if (this.shoe.length < 20) this.shoe = buildShoe();
      return this.shoe.pop();
    }

    setBet(amount) {
      if (this.stage !== 'betting' && this.stage !== 'done') return;
      this.bet = Math.max(10, Math.min(this.wallet.getBalance(), Math.floor(amount)));
      App.Audio.playChipPlace();
      this.render();
    }

    deal() {
      if (this.stage === 'playing' || this.stage === 'dealer') return;
      const bal = this.wallet.getBalance();
      if (bal < 10) {
        this.statusMsg = 'Saldo insuficiente. Reclama tu bonus o retira de la Bóveda.';
        this.render();
        return;
      }
      const stake = Math.min(bal, Math.max(10, this.bet));
      this.bet = stake;
      this.wallet.adjustBalance(-stake);

      this.dealerCards = [this.drawCard(), this.drawCard()];
      this.hands = [{ cards: [this.drawCard(), this.drawCard()], bet: stake, done: false, doubled: false, result: '' }];
      this.activeHandIdx = 0;
      this.stage = 'playing';

      App.Audio.playCardDeal(4);
      App.Audio.playChipToss(2);
      if (this.dealer) this.dealer.triggerDeal();
      this.dealerSpeech = 'Repartiendo tus cartas... ¡Mucha suerte!';

      const pScore = scoreHand(this.hands[0].cards);
      if (pScore === 21) {
        this.finishRound();
        return;
      }
      this.statusMsg = `Tu turno: tienes ${pScore}. ¿Pides carta, te plantas o doblas?`;
      this.render();
    }

    hit() {
      if (this.stage !== 'playing') return;
      const hand = this.hands[this.activeHandIdx];
      hand.cards.push(this.drawCard());
      App.Audio.playCardFlip(1);
      if (this.dealer) this.dealer.triggerDeal();
      const sc = scoreHand(hand.cards);
      if (sc >= 21) {
        hand.done = true;
        this.advanceHandOrDealer();
      } else {
        this.statusMsg = `Mano ${this.hands.length > 1 ? this.activeHandIdx + 1 : ''}: ${sc} puntos.`;
        this.render();
      }
    }

    stand() {
      if (this.stage !== 'playing') return;
      this.hands[this.activeHandIdx].done = true;
      App.Audio.playCheckTap();
      this.advanceHandOrDealer();
    }

    doubleDown() {
      if (this.stage !== 'playing') return;
      const hand = this.hands[this.activeHandIdx];
      if (hand.cards.length !== 2 || this.wallet.getBalance() < hand.bet) return;
      this.wallet.adjustBalance(-hand.bet);
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(this.drawCard());
      hand.done = true;
      App.Audio.playChipToss(3);
      App.Audio.playCardFlip(1);
      this.advanceHandOrDealer();
    }

    split() {
      if (this.stage !== 'playing' || this.hands.length > 1) return;
      const hand = this.hands[0];
      if (hand.cards.length !== 2 || hand.cards[0].val !== hand.cards[1].val) return;
      if (this.wallet.getBalance() < hand.bet) return;

      this.wallet.adjustBalance(-hand.bet);
      const c2 = hand.cards.pop();
      hand.cards.push(this.drawCard());
      this.hands.push({ cards: [c2, this.drawCard()], bet: hand.bet, done: false, doubled: false, result: '' });
      App.Audio.playChipToss(2);
      App.Audio.playCardDeal(2);
      this.statusMsg = 'Mano dividida. Juega la Mano 1.';
      this.render();
    }

    advanceHandOrDealer() {
      if (this.activeHandIdx + 1 < this.hands.length) {
        this.activeHandIdx++;
        this.statusMsg = `Turno de la Mano ${this.activeHandIdx + 1} (${scoreHand(this.hands[this.activeHandIdx].cards)}).`;
        this.render();
        return;
      }
      this.finishRound();
    }

    finishRound() {
      this.stage = 'done';
      const anyAlive = this.hands.some((h) => scoreHand(h.cards) <= 21);
      if (anyAlive) {
        while (scoreHand(this.dealerCards) < 17) {
          this.dealerCards.push(this.drawCard());
        }
      }

      const dScore = scoreHand(this.dealerCards);
      const dealerBJ = this.dealerCards.length === 2 && dScore === 21;
      let totalReturn = 0;
      let totalStaked = 0;

      this.hands.forEach((h) => {
        totalStaked += h.bet;
        const pScore = scoreHand(h.cards);
        const playerBJ = this.hands.length === 1 && h.cards.length === 2 && pScore === 21;
        if (pScore > 21) {
          h.result = 'Te pasaste';
        } else if (playerBJ && !dealerBJ) {
          const pay = Math.round(h.bet * 2.5);
          totalReturn += pay;
          h.result = `¡BLACKJACK! +${formatEuro(pay)}`;
        } else if (dScore > 21 || pScore > dScore) {
          const pay = h.bet * 2;
          totalReturn += pay;
          h.result = `Ganas +${formatEuro(pay)}`;
        } else if (pScore === dScore) {
          totalReturn += h.bet;
          h.result = 'Empate (Push)';
        } else {
          h.result = 'Gana la Banca';
        }
      });

      if (totalReturn > 0) {
        if (this.wallet.winWithAutoVault) {
          this.wallet.winWithAutoVault(totalReturn, totalStaked, 'poker');
        } else {
          this.wallet.adjustBalance(totalReturn, totalReturn);
        }
        if (totalReturn > totalStaked) {
          App.Audio.playWin(totalReturn >= totalStaked * 2.4);
          App.Audio.playPotSweep();
          if (this.dealer) this.dealer.triggerAward('user');
          this.dealerSpeech = `¡Enhorabuena! Cobras +${formatEuro(totalReturn)}.`;
        } else {
          this.dealerSpeech = 'Empate en esta mano. Recuperas tu apuesta.';
        }
        this.statusMsg = `Banca: ${dScore} • Premio total: +${formatEuro(totalReturn)}`;
      } else {
        this.dealerSpeech = `La banca suma ${dScore}. ¡Inténtalo en la siguiente!`;
        this.statusMsg = `Banca: ${dScore} • Sin premio en esta mano.`;
      }

      if (this.wallet.onMissionProgress) {
        this.wallet.onMissionProgress('blackjack_hands', 1);
      }
      this.render();
    }

    renderCard(card, hidden = false, delayIdx = 0, isPlayer = false) {
      const clsAnim = isPlayer ? 'card-pickup-peek' : 'card-slide-board';
      if (hidden) return `<div class="playing-card back ${clsAnim}" style="animation-delay:${delayIdx * 80}ms"><div class="card-back-pattern">✦</div></div>`;
      return `
        <div class="playing-card ${card.color} ${card.cls} ${clsAnim}" style="animation-delay:${delayIdx * 80}ms">
          <span class="card-corner top-left">${card.label}<small>${card.suit}</small></span>
          <span class="card-center-suit">${card.suit}</span>
          <span class="card-corner bottom-right">${card.label}<small>${card.suit}</small></span>
        </div>
      `;
    }

    render() {
      const dScore = this.stage === 'playing' ? this.dealerCards[0].val : scoreHand(this.dealerCards);
      const curHand = this.hands[this.activeHandIdx];
      const canDouble = this.stage === 'playing' && curHand && curHand.cards.length === 2 && this.wallet.getBalance() >= curHand.bet;
      const canSplit = this.stage === 'playing' && this.hands.length === 1 && curHand && curHand.cards.length === 2 && curHand.cards[0].val === curHand.cards[1].val && this.wallet.getBalance() >= curHand.bet;
      const betDiscs = this.bet >= 1000 ? ['tier-1000', 'tier-500', 'tier-100'] : this.bet >= 250 ? ['tier-500', 'tier-100', 'tier-25'] : ['tier-100', 'tier-25', 'tier-5'];

      this.container.innerHTML = `
        <section class="panel bj-panel">
          <div class="stage-header">
            <div class="studio-tag">
              <span class="live-dot small"></span>
              <span>BLACKJACK 21 • MESA VIP</span>
              <span class="phase-badge phase-betting">Blackjack paga 3:2</span>
            </div>
            <div class="wheel-meta-right">
              <span class="wheel-title">Apuesta actual: <strong class="gold">${formatEuro(this.bet)}</strong></span>
            </div>
          </div>

          <div class="bj-arena">
            <div class="bj-table-rim">
              <div class="bj-felt">
                <div class="bj-top-dealer-row">
                  <div class="poker-dealer-station">
                    <div class="poker-dealer-frame">
                      <canvas id="bj-dealer-canvas" width="290" height="190"></canvas>
                      <div class="poker-deck-shoe" title="Sabot de 4 barajas">
                        <div class="shoe-stack"><span>✦</span></div>
                        <small>Sabot</small>
                      </div>
                    </div>
                    <div class="poker-dealer-bubble">${this.dealerSpeech}</div>
                  </div>

                  <div class="bj-dealer-zone">
                    <span class="bj-zone-label">MANO DEL CRUPIER (${this.dealerCards.length ? dScore : 0})</span>
                    <div class="bj-cards-row">
                      ${this.dealerCards.length ? this.dealerCards.map((c, i) => this.renderCard(c, this.stage === 'playing' && i === 1, i)).join('') : '<div class="playing-card placeholder"></div><div class="playing-card placeholder"></div>'}
                    </div>
                  </div>
                </div>

                <div class="bj-arc-banner">BLACKJACK PAGA 3 A 2 &nbsp;•&nbsp; EL CRUPIER SE PLANTA EN 17</div>

                <div class="poker-status-banner">${this.statusMsg}</div>

                <div class="bj-player-hands">
                  ${this.hands.map((h, idx) => `
                    <div class="bj-hand-box ${this.stage === 'playing' && idx === this.activeHandIdx ? 'active' : ''}">
                      <div class="bj-bet-circle">
                        <span class="felt-chip-tower">
                          ${betDiscs.map((cls) => `<span class="felt-chip-disc ${cls}"></span>`).join('')}
                        </span>
                        <strong>${formatEuro(this.stage === 'playing' ? h.bet : this.bet)}</strong>
                      </div>
                      <div class="bj-cards-row">
                        ${h.cards.length ? h.cards.map((c, ci) => this.renderCard(c, false, ci, true)).join('') : '<div class="playing-card placeholder"></div><div class="playing-card placeholder"></div>'}
                      </div>
                      <span class="bj-zone-label">TU MANO (${h.cards.length ? scoreHand(h.cards) : 0}) ${h.result ? `• ${h.result}` : ''}</span>
                    </div>
                  `).join('')}
                </div>

                <div class="bj-controls">
                  ${
                    this.stage === 'playing'
                      ? `
                        <button id="bj-hit" class="btn btn-gold" type="button">🃏 Pedir carta</button>
                        <button id="bj-stand" class="btn btn-subtle" type="button">✋ Plantarse</button>
                        <button id="bj-double" class="btn btn-gold-outline" type="button" ${!canDouble ? 'disabled' : ''}>⚡ Doblar (x2)</button>
                        <button id="bj-split" class="btn btn-gold-outline" type="button" ${!canSplit ? 'disabled' : ''}>✂️ Dividir</button>
                      `
                      : `
                        <div class="bj-bet-chips">
                          ${[10, 50, 250, 1000, 5000].map((v) => `<button class="btn btn-subtle bj-chip-btn ${this.bet === v ? 'active' : ''}" data-bj-bet="${v}" type="button">${formatEuro(v)}</button>`).join('')}
                        </div>
                        <button id="bj-deal" class="btn btn-spin" type="button">🃏 Repartir 21 (${formatEuro(this.bet)})</button>
                      `
                  }
                </div>
              </div>
            </div>
          </div>
        </section>
      `;

      if (this.dealer) {
        this.dealer.attachCanvas(document.getElementById('bj-dealer-canvas'));
      }

      const dealBtn = document.getElementById('bj-deal');
      if (dealBtn) dealBtn.addEventListener('click', () => this.deal());
      const hitBtn = document.getElementById('bj-hit');
      if (hitBtn) hitBtn.addEventListener('click', () => this.hit());
      const standBtn = document.getElementById('bj-stand');
      if (standBtn) standBtn.addEventListener('click', () => this.stand());
      const dblBtn = document.getElementById('bj-double');
      if (dblBtn) dblBtn.addEventListener('click', () => this.doubleDown());
      const splitBtn = document.getElementById('bj-split');
      if (splitBtn) splitBtn.addEventListener('click', () => this.split());
      this.container.querySelectorAll('[data-bj-bet]').forEach((b) => {
        b.addEventListener('click', () => this.setBet(Number(b.dataset.bjBet)));
      });
    }
  }

  App.BlackjackGame = BlackjackGame;
})(window);
