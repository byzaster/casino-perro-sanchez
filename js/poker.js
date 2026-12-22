(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const { formatEuro, formatCompactChip, cryptoRandomInt } = App.Constants;

  const SUITS = [
    { id: 'spades', symbol: '♠', color: 'black' },
    { id: 'hearts', symbol: '♥', color: 'red' },
    { id: 'diamonds', symbol: '♦', color: 'red' },
    { id: 'clubs', symbol: '♣', color: 'black' }
  ];

  const RANKS = [
    { val: 2, label: '2' }, { val: 3, label: '3' }, { val: 4, label: '4' },
    { val: 5, label: '5' }, { val: 6, label: '6' }, { val: 7, label: '7' },
    { val: 8, label: '8' }, { val: 9, label: '9' }, { val: 10, label: '10' },
    { val: 11, label: 'J' }, { val: 12, label: 'Q' }, { val: 13, label: 'K' },
    { val: 14, label: 'A' }
  ];

  const HAND_NAMES = [
    'Carta Alta', 'Pareja', 'Doble Pareja', 'Trío', 'Escalera',
    'Color', 'Full House', 'Póker', 'Escalera de Color', 'Escalera Real'
  ];

  function createShuffledDeck(handNum) {
    const deck = [];
    let idx = 0;
    SUITS.forEach((suit) => {
      RANKS.forEach((rank) => {
        deck.push({
          uid: `h${handNum}-c${idx++}`,
          val: rank.val,
          label: rank.label,
          suit: suit.symbol,
          color: suit.color
        });
      });
    });
    for (let i = deck.length - 1; i > 0; i--) {
      const j = cryptoRandomInt(i + 1);
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function compareTuples(a, b) {
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const va = a[i] || 0;
      const vb = b[i] || 0;
      if (va !== vb) return va - vb;
    }
    return 0;
  }

  function evaluate5(cards) {
    const vals = cards.map((c) => c.val).sort((a, b) => b - a);
    const isFlush = cards.every((c) => c.suit === cards[0].suit);
    const unique = [...new Set(vals)];
    let straightHigh = 0;
    if (unique.length === 5) {
      if (unique[0] - unique[4] === 4) straightHigh = unique[0];
      else if (unique[0] === 14 && unique[1] === 5 && unique[4] === 2) straightHigh = 5;
    }

    const counts = new Map();
    vals.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
    const groups = [...counts.entries()].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : b[0] - a[0]));

    if (isFlush && straightHigh > 0) {
      const rank = straightHigh === 14 ? 9 : 8;
      return { rank, name: HAND_NAMES[rank], tuple: [rank, straightHigh] };
    }
    if (groups[0][1] === 4) return { rank: 7, name: HAND_NAMES[7], tuple: [7, groups[0][0], groups[1][0]] };
    if (groups[0][1] === 3 && groups[1][1] === 2) return { rank: 6, name: HAND_NAMES[6], tuple: [6, groups[0][0], groups[1][0]] };
    if (isFlush) return { rank: 5, name: HAND_NAMES[5], tuple: [5, ...vals] };
    if (straightHigh > 0) return { rank: 4, name: HAND_NAMES[4], tuple: [4, straightHigh] };
    if (groups[0][1] === 3) return { rank: 3, name: HAND_NAMES[3], tuple: [3, groups[0][0], groups[1][0], groups[2][0]] };
    if (groups[0][1] === 2 && groups[1][1] === 2) return { rank: 2, name: HAND_NAMES[2], tuple: [2, groups[0][0], groups[1][0], groups[2][0]] };
    if (groups[0][1] === 2) return { rank: 1, name: HAND_NAMES[1], tuple: [1, groups[0][0], groups[1][0], groups[2][0], groups[3][0]] };
    return { rank: 0, name: HAND_NAMES[0], tuple: [0, ...vals] };
  }

  function evaluateBestHand(cards) {
    if (!cards || cards.length < 5) return null;
    if (cards.some((c) => !c || c === 'BACK')) return null;
    if (cards.length === 5) return evaluate5(cards);
    let best = null;
    const n = cards.length;
    for (let a = 0; a < n - 4; a++)
      for (let b = a + 1; b < n - 3; b++)
        for (let c = b + 1; c < n - 2; c++)
          for (let d = c + 1; d < n - 1; d++)
            for (let e = d + 1; e < n; e++) {
              const res = evaluate5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
              if (!best || compareTuples(res.tuple, best.tuple) > 0) best = res;
            }
    return best;
  }

  function getChipTierClass(amount) {
    if (amount >= 5000) return 'tier-5000';
    if (amount >= 1000) return 'tier-1000';
    if (amount >= 500) return 'tier-500';
    if (amount >= 100) return 'tier-100';
    if (amount >= 25) return 'tier-25';
    if (amount >= 5) return 'tier-5';
    return 'tier-1';
  }

  const TOURNEY_LEVELS = [
    [100, 200],
    [150, 300],
    [250, 500],
    [500, 1000],
    [1000, 2000],
    [2000, 4000],
    [4000, 8000]
  ];
  const TOURNEY_BUYINS = [50, 500, 1000, 2500, 5000, 25000, 100000, 500000, 1000000, 5000000, 30000000, 100000000, 500000000];

  function formatChipsOnly(n) {
    return `${Math.max(0, Math.round(Number(n) || 0)).toLocaleString('es-ES')}`;
  }

  function estimateWinEquity(holeCards, community, oppCount = 1) {
    if (!holeCards || holeCards.length < 2 || holeCards.some((c) => !c || c === 'BACK')) return null;
    const opps = Math.max(1, Math.min(4, oppCount));
    if (community && community.length >= 3) {
      const ev = evaluateBestHand([...holeCards, ...community]);
      if (!ev) return null;
      const baseByRank = [22, 50, 72, 83, 88, 92, 96, 98.5, 99, 99.5];
      const base = baseByRank[ev.rank] || 25;
      const kickerBoost = Math.min(8, ((ev.tuple[1] || 7) - 7) * 1.1);
      const oppPenalty = (opps - 1) * (ev.rank <= 1 ? 7.5 : 3.5);
      const pct = Math.max(5, Math.min(99, Math.round(base + kickerBoost - oppPenalty)));
      return { label: ev.name, pct };
    }
    const [c1, c2] = holeCards;
    const high = Math.max(c1.val, c2.val);
    const low = Math.min(c1.val, c2.val);
    const pair = c1.val === c2.val;
    const suited = c1.suit === c2.suit;
    const connected = Math.abs(c1.val - c2.val) <= 2;
    let score = 28 + (high - 2) * 1.9 + (low - 2) * 0.9;
    if (pair) score += 22 + high * 0.6;
    if (suited) score += 5;
    if (connected) score += 3;
    score -= (opps - 1) * 6.5;
    const pct = Math.max(12, Math.min(86, Math.round(score)));
    const label = pair ? `Pareja de ${c1.label}` : high >= 12 ? `Carta Alta ${high === 14 ? 'A' : high === 13 ? 'K' : 'Q'}` : 'Mano Inicial';
    return { label, pct };
  }

  class PokerGame {
    constructor(containerEl, wallet) {
      this.container = containerEl;
      this.wallet = wallet;

      this.smallBlind = 25;
      this.bigBlind = 50;
      this.dealerIdx = 0;
      this.handNum = 0;

      this.players = [
        { id: 'user', avatar: 'TÚ', name: 'Tú', isHuman: true, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 0 },
        { id: 'bot1', avatar: 'S', name: 'Sofía (VIP)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 500000 },
        { id: 'bot2', avatar: 'C', name: 'Carlos (Pro)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 500000 }
      ];

      this.deck = [];
      this.community = [];
      this.pot = 0;
      this.currentBet = 0;
      this.raiseSliderAmt = 40;
      this.stage = 'idle';
      this.turnIdx = 0;
      this.statusMsg = 'Pulsa "Repartir mano" para empezar la partida.';
      this.winnerIds = new Set();

      this.animatedCards = new Set();
      this.revealedBotCards = new Set();
      this.pendingTosses = [];
      this.pendingPotSweepTo = null;
      this.tableTimers = {};
      this.focusedSoloMode = null;

      this.dealer = new App.PokerDealer();
      this.dealerSpeech = 'Listo para repartir cartas y entregar premios.';
      this.lastAward = null;

      // Estado multijugador remoto
      this.mpClient = null;
      this.remoteRoom = null;
      this.lastRemoteSig = '';
      this.lastRemoteBets = new Map();
      this.lastRemotePlayerMeta = new Map();
      this.lastRemoteFourColor = null;
      this.lastGiftId = null;
      this.lastThrowId = null;
      this.pendingThrowAnim = null;
      this.lastChatSig = '';
      this.soloMode = 'cash'; // 'cash' | 'cash5' | 'cashvip' | 'sng' | 'mtt'
      this.soloTables = {};
      this.tableBuyInCaps = {};
      this.soloSaveTimer = null;
      this.selectedBuyIn = 1000;
      this.tournament = {
        active: false,
        finished: false,
        mode: 'sng',
        buyIn: 1000,
        prizePool: 0,
        levelIdx: 0,
        levelEndsAt: 0,
        totalPlayers: 5,
        outerRemaining: 0,
        finishRank: null,
        prizeWon: 0
      };
      this.levelTimer = null;
      this.turnDeadline = 0;
      this.autoDealAt = 0;
      this.remoteTurnDeadline = 0;
      this.remoteAutoDealAt = 0;
      this.pokerClockTimer = null;

      this.soloChat = [
        { id: 'c0', sender: 'Crupier', text: 'Mesa PokerStars lista. ¡Buena suerte!', isSystem: true, time: 'Ahora' }
      ];
      this.soloStorageKey = 'casino_royale_poker_solo_v1';

      this.ensureWorkspace();
      this.loadSoloState();
      this.render();
      this.renderChatPanel();
      if (this.tournament.active) {
        this.startTournamentClock();
      }
      this.startPokerClock();
      this.resumeTableIfNeeded(this.soloMode);
      Object.keys(this.soloTables).forEach((m) => {
        if (m !== this.soloMode) this.runOnTable(m, () => this.resumeTableIfNeeded(m));
      });
    }

    ensureWorkspace() {
      if (this.tableHost && this.chatHost) return;
      this.container.innerHTML = `
        <div class="poker-workspace">
          <div class="poker-table-host"></div>
          <aside class="panel poker-chat-panel" aria-label="Chat en directo de la partida">
            <div class="stage-header poker-chat-header">
              <div class="studio-tag">
                <span class="live-dot small"></span>
                <span>CHAT EN DIRECTO</span>
              </div>
              <div class="poker-chat-head-right">
                <span id="poker-chat-mode-pill" class="chat-mode-pill">Mesa VIP</span>
                <button id="btn-poker-chat-toggle" class="btn btn-subtle chat-collapse-btn" type="button" title="Minimizar o expandir el chat">◧</button>
              </div>
            </div>
            <div id="poker-chat-messages" class="poker-chat-messages" aria-live="polite"></div>
            <div class="poker-chat-quick">
              <button class="chat-quick-btn" data-msg="👏 ¡Buena mano!" type="button">👏 Buena</button>
              <button class="chat-quick-btn" data-msg="🔥 ¡All-in!" type="button">🔥 All-in</button>
              <button class="chat-quick-btn" data-msg="😂 Jajaja" type="button">😂 Jaja</button>
              <button class="chat-quick-btn" data-msg="😎 ¡Suerte!" type="button">😎 Suerte</button>
            </div>
            <form id="poker-chat-form" class="poker-chat-form">
              <input id="poker-chat-input" class="poker-chat-input" type="text" maxlength="160" placeholder="Escribe un mensaje..." autocomplete="off" />
              <button class="btn btn-gold poker-chat-send" type="submit">Enviar</button>
            </form>
          </aside>
        </div>
      `;

      this.tableHost = this.container.querySelector('.poker-table-host');
      this.chatHost = this.container.querySelector('.poker-chat-panel');
      this.chatMessagesEl = document.getElementById('poker-chat-messages');
      this.chatModePillEl = document.getElementById('poker-chat-mode-pill');
      this.chatInputEl = document.getElementById('poker-chat-input');

      const form = document.getElementById('poker-chat-form');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const txt = this.chatInputEl ? this.chatInputEl.value.trim() : '';
          if (txt) {
            this.sendChatMessage(txt);
            if (this.chatInputEl) this.chatInputEl.value = '';
          }
        });
      }

      this.chatHost.querySelectorAll('.chat-quick-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sendChatMessage(btn.dataset.msg || '');
        });
      });

      const chatToggleBtn = document.getElementById('btn-poker-chat-toggle');
      if (chatToggleBtn) {
        chatToggleBtn.addEventListener('click', () => {
          const ws = this.container.querySelector('.poker-workspace');
          if (!ws) return;
          const collapsed = ws.classList.toggle('chat-collapsed');
          chatToggleBtn.textContent = collapsed ? '💬' : '◧';
          chatToggleBtn.title = collapsed ? 'Abrir chat en directo' : 'Minimizar chat';
        });
      }
    }

    sendChatMessage(text) {
      const clean = String(text || '').trim().slice(0, 160);
      if (!clean) return;

      if (this.remoteRoom && this.mpClient) {
        this.mpClient.sendAction('chat_send', { text: clean });
        return;
      }

      const profile = this.wallet.getProfile ? this.wallet.getProfile() : { name: 'Tú', avatarImg: '' };
      const nowTime = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      this.soloChat.push({
        id: 'u_' + Date.now() + Math.random(),
        sender: profile.name || 'Tú',
        text: clean,
        isSystem: false,
        isYou: true,
        time: nowTime
      });
      if (this.soloChat.length > 40) this.soloChat.shift();
      this.renderChatPanel();

      if (clean.includes('Suerte') || clean.includes('Buena') || clean.includes('All-in')) {
        setTimeout(() => {
          if (this.remoteRoom) return;
          const bot = Math.random() > 0.5 ? 'Sofía (VIP)' : 'Carlos (Pro)';
          const replies = ['¡Mucha suerte en esta mano!', '¡Vamos con todo!', 'Ojo que llevo buena jugada 😉', '¡Que gane el mejor!'];
          this.soloChat.push({
            id: 'b_' + Date.now(),
            sender: bot,
            text: replies[Math.floor(Math.random() * replies.length)],
            isSystem: false,
            time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
          });
          if (this.soloChat.length > 40) this.soloChat.shift();
          App.Audio.playChatPing();
          this.renderChatPanel();
        }, 700);
      }
    }

    renderChatPanel() {
      if (!this.chatMessagesEl) return;
      const isRemote = Boolean(this.remoteRoom);
      const msgs = isRemote ? (this.remoteRoom.chat || []) : this.soloChat;
      const viewerId = isRemote ? this.remoteRoom.youId : 'user';
      const youName = isRemote
        ? (this.remoteRoom.players.find((p) => p.id === viewerId)?.name || 'Tú')
        : 'Tú';

      if (this.chatModePillEl) {
        this.chatModePillEl.textContent = isRemote
          ? `Sala ${this.remoteRoom.code} • ${this.remoteRoom.players.length}/${this.remoteRoom.maxPlayers}`
          : 'Solo vs VIP';
      }

      const lastId = msgs.length > 0 ? msgs[msgs.length - 1].id : 'empty';
      const sig = `${isRemote ? this.remoteRoom.code : 'solo'}-${msgs.length}-${lastId}`;
      if (sig === this.lastChatSig) return;

      const lastMsg = msgs[msgs.length - 1];
      if (this.lastChatSig && lastMsg && !lastMsg.isSystem && lastMsg.sender !== youName && !lastMsg.isYou) {
        App.Audio.playChatPing();
      }
      this.lastChatSig = sig;

      this.chatMessagesEl.innerHTML = msgs
        .map((m) => {
          const mine = !m.isSystem && (m.isYou || (isRemote && m.sender === youName));
          return `
            <div class="chat-msg ${m.isSystem ? 'is-system' : mine ? 'is-you' : 'is-other'}">
              <div class="chat-msg-meta">
                <strong>${m.sender}</strong>
                <span>${m.time || ''}</span>
              </div>
              <div class="chat-msg-body">${String(m.text).replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
            </div>
          `;
        })
        .join('');

      this.chatMessagesEl.scrollTop = this.chatMessagesEl.scrollHeight;
    }

    loadSoloState() {
      try {
        const raw = localStorage.getItem(this.soloStorageKey);
        if (!raw) return;
        const s = JSON.parse(raw);
        if (!s || !Array.isArray(s.players) || s.players.length < 3) return;
        if (s.soloMode === 'sng' || s.soloMode === 'mtt') {
          this.soloMode = s.soloMode;
        }
        if (s.tournament && typeof s.tournament === 'object') {
          this.tournament = { ...this.tournament, ...s.tournament };
        }
        this.smallBlind = Number(s.smallBlind) || 10;
        this.bigBlind = Number(s.bigBlind) || 20;
        this.handNum = Number(s.handNum) || 0;
        this.dealerIdx = Number(s.dealerIdx) || 0;
        this.players = s.players;
        this.deck = Array.isArray(s.deck) ? s.deck : [];
        this.community = Array.isArray(s.community) ? s.community : [];
        this.pot = Number(s.pot) || 0;
        this.currentBet = Number(s.currentBet) || 0;
        this.stage = s.stage || 'idle';
        this.turnIdx = Number(s.turnIdx) || 0;
        this.statusMsg = s.statusMsg || this.statusMsg;
        this.dealerSpeech = s.dealerSpeech || this.dealerSpeech;
        this.winnerIds = new Set(Array.isArray(s.winnerIds) ? s.winnerIds : []);
        this.lastAward = s.lastAward
          ? { winnerIds: new Set(s.lastAward.winnerIds || []), amount: Number(s.lastAward.amount) || 0 }
          : null;
      } catch (_) {}
    }

    saveSoloState() {
      if (this.remoteRoom) return;
      if (this.soloSaveTimer) clearTimeout(this.soloSaveTimer);
      this.soloSaveTimer = setTimeout(() => {
        try {
          localStorage.setItem(this.soloStorageKey, JSON.stringify({
            soloMode: this.soloMode,
            tournament: this.tournament,
            smallBlind: this.smallBlind,
            bigBlind: this.bigBlind,
            handNum: this.handNum,
            dealerIdx: this.dealerIdx,
            players: this.players,
            deck: this.deck,
            community: this.community,
            pot: this.pot,
            currentBet: this.currentBet,
            stage: this.stage,
            turnIdx: this.turnIdx,
            statusMsg: this.statusMsg,
            dealerSpeech: this.dealerSpeech,
            winnerIds: [...this.winnerIds],
            lastAward: this.lastAward
              ? { winnerIds: [...this.lastAward.winnerIds], amount: this.lastAward.amount }
              : null
          }));
        } catch (_) {}
      }, 250);
    }

    /**
     * Sincroniza la mesa de póker con una sala multijugador (1v1 o 2v2).
     */
    setRemoteRoom(roomState, mpClient) {
      this.mpClient = mpClient;
      this.remoteRoom = roomState;

      if (!roomState || !['poker-1v1', 'poker-2v2', 'poker-5p', 'poker-sng'].includes(roomState.mode)) {
        const had = Boolean(this.remoteRoom);
        this.remoteRoom = null;
        this.mpClient = null;
        this.lastRemoteSig = '';
        this.lastRemoteBets.clear();
        this.lastRemotePlayerMeta.clear();
        this.lastRemoteFourColor = null;
        this.lastGiftId = null;
        this.lastThrowId = null;
        this.pendingThrowAnim = null;
        if (had) {
          this.render();
          this.renderChatPanel();
        }
        return;
      }

      this.renderChatPanel();

      if (typeof roomState.fourColorDeck === 'boolean' && roomState.fourColorDeck !== this.lastRemoteFourColor) {
        this.lastRemoteFourColor = roomState.fourColorDeck;
        if (App.Themes && App.Themes.fourColorDeck !== roomState.fourColorDeck) {
          App.Themes.setFourColorDeck(roomState.fourColorDeck);
        }
      }

      if (roomState.lastGift && roomState.lastGift.id && roomState.lastGift.id !== this.lastGiftId) {
        this.lastGiftId = roomState.lastGift.id;
        this.handleIncomingGift(roomState.lastGift, roomState.youId);
      }
      if (roomState.lastThrow && roomState.lastThrow.id && roomState.lastThrow.id !== this.lastThrowId) {
        this.lastThrowId = roomState.lastThrow.id;
        this.pendingThrowAnim = { fromId: roomState.lastThrow.fromId, toId: roomState.lastThrow.toId, emoji: roomState.lastThrow.emoji || '🥧' };
      }

      const pk = roomState.poker;
      if (pk.turnSecondsLeft > 0) {
        this.remoteTurnDeadline = Date.now() + pk.turnSecondsLeft * 1000;
      } else {
        this.remoteTurnDeadline = 0;
      }
      if (pk.autoDealSecondsLeft > 0) {
        this.remoteAutoDealAt = Date.now() + pk.autoDealSecondsLeft * 1000;
      } else {
        this.remoteAutoDealAt = 0;
      }
      const autoFlag = roomState.youAutoVaultPoker !== false ? '1' : '0';
      const fcFlag = roomState.fourColorDeck !== false ? '1' : '0';
      const sig = `${pk.handNum}-${pk.stage}-${pk.pot}-${pk.turnIdx}-${pk.community.length}-${autoFlag}-${fcFlag}-${roomState.players.map((p) => `${p.id}:${p.name}:${(p.avatarImg || '').length}:${p.balance}:${p.bet}:${p.folded}:${p.lastAction}`).join('|')}`;
      if (sig === this.lastRemoteSig) return;

      const prevStage = this.lastRemoteStage || 'idle';
      const prevHand = this.lastRemoteHand || 0;
      if (pk.handNum !== prevHand) {
        this.animatedCards.clear();
        this.revealedBotCards.clear();
        this.lastRemoteBets.clear();
        this.lastRemotePlayerMeta.clear();
      }
      let sawRemoteBet = false;
      let sawRemoteCheck = false;
      let sawRemoteFold = false;
      roomState.players.forEach((p) => {
        const prevBet = this.lastRemoteBets.get(p.id) || 0;
        const prevMeta = this.lastRemotePlayerMeta.get(p.id) || { folded: false, lastAction: '' };
        if (p.bet > prevBet) {
          this.pendingTosses.push({ seatId: p.id, amount: p.bet - prevBet });
          if (p.id !== roomState.youId) sawRemoteBet = true;
        }
        if (p.id !== roomState.youId) {
          if (!prevMeta.folded && p.folded && pk.handNum === prevHand) sawRemoteFold = true;
          else if (p.lastAction === 'Pasa' && prevMeta.lastAction !== 'Pasa' && pk.handNum === prevHand) sawRemoteCheck = true;
        }
        this.lastRemoteBets.set(p.id, p.bet || 0);
        this.lastRemotePlayerMeta.set(p.id, { folded: Boolean(p.folded), lastAction: p.lastAction || '' });
      });
      if (pk.handNum !== prevHand) {
        this.dealer.triggerDeal();
        App.Audio.playCardDeal(roomState.players.length * 2);
        App.Audio.playChipToss(3);
      } else if (pk.stage !== prevStage && ['flop', 'turn', 'river'].includes(pk.stage)) {
        this.dealer.triggerDeal();
        App.Audio.playCardFlip(pk.stage === 'flop' ? 3 : 1);
      } else if (sawRemoteBet) {
        App.Audio.playChipToss(3);
      } else if (sawRemoteFold) {
        App.Audio.playFoldSwish();
      } else if (sawRemoteCheck) {
        App.Audio.playCheckTap();
      }
      if (pk.stage === 'showdown' && prevStage !== 'showdown' && pk.lastAward) {
        this.pendingPotSweepTo = pk.lastAward.winnerIds[0];
        this.dealer.triggerAward(this.pendingPotSweepTo);
        App.Audio.playPotSweep();
        if (pk.lastAward.winnerIds.includes(roomState.youId)) {
          App.Audio.playWin(pk.lastAward.amount >= 150);
        }
      }

      this.lastRemoteStage = pk.stage;
      this.lastRemoteHand = pk.handNum;
      this.lastRemoteSig = sig;
      this.render();
      if (this.wallet.checkLuckyDrop) this.wallet.checkLuckyDrop();
    }

    isTournamentMode() {
      return !this.remoteRoom && (this.soloMode === 'sng' || this.soloMode === 'mtt');
    }

    getCashBlindsForMode(mode) {
      if (mode === 'cash1m') return [1000000, 2000000];
      if (mode === 'cash500k') return [500000, 1000000];
      if (mode === 'cash10k') return [10000, 20000];
      if (mode === 'cash5k') return [5000, 10000];
      if (mode === 'cashvip') return [500, 1000];
      if (mode === 'cash5') return [100, 200];
      return [25, 50];
    }

    createDefaultSoloTable(mode) {
      const isFive = ['cash5', 'cashvip', 'cash5k', 'cash10k', 'cash500k', 'cash1m', 'sng', 'mtt'].includes(mode);
      const isTourney = mode === 'sng' || mode === 'mtt';
      const [sb, bb] = isTourney ? [10, 20] : this.getCashBlindsForMode(mode);
      const botStack = isTourney ? 10000 : Math.max(500000, bb * 100);
      const basePlayers = [
        { id: 'user', avatar: 'TÚ', name: 'Tú', isHuman: true, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 0, eliminated: false },
        { id: 'bot1', avatar: 'S', name: 'Sofía (VIP)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: botStack, eliminated: false },
        { id: 'bot2', avatar: 'C', name: 'Carlos (Pro)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: botStack, eliminated: false }
      ];
      if (isFive) {
        basePlayers.push(
          { id: 'bot3', avatar: 'E', name: 'Elena (Shark)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: botStack, eliminated: false },
          { id: 'bot4', avatar: 'L', name: 'Lucas (Bluff)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: botStack, eliminated: false }
        );
      }
      return {
        soloMode: mode,
        smallBlind: sb,
        bigBlind: bb,
        dealerIdx: 0,
        handNum: 0,
        players: basePlayers,
        deck: [],
        community: [],
        pot: 0,
        currentBet: 0,
        raiseSliderAmt: 40,
        stage: 'idle',
        turnIdx: 0,
        turnDeadline: 0,
        autoDealAt: 0,
        statusMsg: mode === 'sng' || mode === 'mtt'
          ? `Elige tu entrada y pulsa "Inscribirse" para empezar el ${mode === 'sng' ? 'Sit & Go' : 'Torneo MTT'}.`
          : `Mesa ${mode === 'cash5' ? 'Cash 5-Max (4 bots)' : 'Cash 3-Max'} lista. Pulsa "Repartir mano" para jugar.`,
        dealerSpeech: 'Listo para repartir cartas y entregar premios.',
        winnerIds: [],
        lastAward: null,
        tournament: {
          active: false,
          finished: false,
          mode: mode === 'mtt' ? 'mtt' : 'sng',
          buyIn: 1000,
          prizePool: 0,
          levelIdx: 0,
          levelEndsAt: 0,
          totalPlayers: mode === 'mtt' ? 15 : 5,
          outerRemaining: 0,
          finishRank: null,
          prizeWon: 0
        }
      };
    }

    snapshotCurrentSoloTable() {
      return {
        soloMode: this.soloMode,
        smallBlind: this.smallBlind,
        bigBlind: this.bigBlind,
        dealerIdx: this.dealerIdx,
        handNum: this.handNum,
        players: this.players,
        deck: this.deck,
        community: this.community,
        pot: this.pot,
        currentBet: this.currentBet,
        raiseSliderAmt: this.raiseSliderAmt,
        stage: this.stage,
        turnIdx: this.turnIdx,
        turnDeadline: this.turnDeadline,
        autoDealAt: this.autoDealAt,
        statusMsg: this.statusMsg,
        dealerSpeech: this.dealerSpeech,
        winnerIds: [...this.winnerIds],
        lastAward: this.lastAward ? { winnerIds: [...this.lastAward.winnerIds], amount: this.lastAward.amount } : null,
        tournament: { ...this.tournament }
      };
    }

    applySoloTableSnapshot(snap) {
      this.soloMode = snap.soloMode || 'cash';
      this.smallBlind = Number(snap.smallBlind) || 10;
      this.bigBlind = Number(snap.bigBlind) || 20;
      this.dealerIdx = Number(snap.dealerIdx) || 0;
      this.handNum = Number(snap.handNum) || 0;
      this.players = Array.isArray(snap.players) ? snap.players : this.createDefaultSoloTable(this.soloMode).players;
      this.deck = Array.isArray(snap.deck) ? snap.deck : [];
      this.community = Array.isArray(snap.community) ? snap.community : [];
      this.pot = Number(snap.pot) || 0;
      this.currentBet = Number(snap.currentBet) || 0;
      this.raiseSliderAmt = Number(snap.raiseSliderAmt) || 40;
      this.stage = snap.stage || 'idle';
      this.turnIdx = Number(snap.turnIdx) || 0;
      this.turnDeadline = Number(snap.turnDeadline) || 0;
      this.autoDealAt = Number(snap.autoDealAt) || 0;
      this.statusMsg = snap.statusMsg || '';
      this.dealerSpeech = snap.dealerSpeech || 'Listo para repartir cartas.';
      this.winnerIds = new Set(Array.isArray(snap.winnerIds) ? snap.winnerIds : []);
      this.lastAward = snap.lastAward
        ? { winnerIds: new Set(snap.lastAward.winnerIds || []), amount: Number(snap.lastAward.amount) || 0 }
        : null;
      this.tournament = snap.tournament ? { ...snap.tournament } : this.createDefaultSoloTable(this.soloMode).tournament;
    }

    formatTableVal(amount) {
      return this.isTournamentMode() ? formatChipsOnly(amount) : formatEuro(amount);
    }

    getTourneyPayouts(mode, prizePool) {
      if (mode === 'mtt') {
        const p1 = Math.round(prizePool * 0.5);
        const p2 = Math.round(prizePool * 0.3);
        const p3 = Math.max(0, prizePool - p1 - p2);
        return [p1, p2, p3];
      }
      const p1 = Math.round(prizePool * 0.65);
      const p2 = Math.max(0, prizePool - p1);
      return [p1, p2];
    }

    getTourneyRemainingCount() {
      const tableAlive = this.players.filter((p) => !p.eliminated).length;
      return tableAlive + (this.tournament.mode === 'mtt' ? this.tournament.outerRemaining : 0);
    }

    handleIncomingGift(gift, youId) {
      App.Audio.playChipToss(4);
      if (gift.toId === youId) {
        App.Audio.playWin(false);
        const old = document.getElementById('gift-received-toast');
        if (old) old.remove();
        const toast = document.createElement('div');
        toast.id = 'gift-received-toast';
        toast.className = 'gift-received-toast';
        const safeFrom = String(gift.fromName || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        toast.innerHTML = `<strong>🎁 ¡REGALO RECIBIDO!</strong><span><b>${safeFrom}</b> te ha enviado <b class="emerald">+${formatEuro(gift.amount)}</b></span>`;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 5000);
      }
      this.pendingGiftAnim = { fromId: gift.fromId, toId: gift.toId, amount: gift.amount };
    }

    clearTableTimer(mode) {
      if (this.tableTimers && this.tableTimers[mode]) {
        clearTimeout(this.tableTimers[mode]);
        delete this.tableTimers[mode];
      }
    }

    scheduleTableTimer(mode, delayMs, fn) {
      this.clearTableTimer(mode);
      this.tableTimers[mode] = setTimeout(() => {
        delete this.tableTimers[mode];
        this.runOnTable(mode, fn);
      }, delayMs);
    }

    runOnTable(mode, fn) {
      if (!mode || mode === this.soloMode) {
        return fn();
      }
      const prevMode = this.soloMode;
      const hadFocus = this.focusedSoloMode;
      this.focusedSoloMode = hadFocus || prevMode;
      this.soloTables[prevMode] = this.snapshotCurrentSoloTable();
      const target = this.soloTables[mode] || this.createDefaultSoloTable(mode);
      this.applySoloTableSnapshot(target);
      this.soloTables[mode] = target;
      try {
        return fn();
      } finally {
        this.soloTables[mode] = this.snapshotCurrentSoloTable();
        this.applySoloTableSnapshot(this.soloTables[prevMode]);
        this.focusedSoloMode = hadFocus;
      }
    }

    isModeMyTurn(mode) {
      if (mode === this.soloMode) {
        return this.stage !== 'idle' && this.stage !== 'showdown' && this.turnIdx === 0 && this.players[0] && this.canAct(this.players[0]);
      }
      const t = this.soloTables[mode];
      if (!t || !t.players || !t.players[0]) return false;
      const p = t.players[0];
      return t.stage !== 'idle' && t.stage !== 'showdown' && t.turnIdx === 0 && !p.folded && !p.allIn;
    }

    findNextMyTurnMode(excludeMode = null) {
      const candidates = [];
      const allModes = ['cash', 'cash5', 'cashvip', 'cash5k', 'cash10k', 'cash500k', 'cash1m', 'sng', 'mtt'];
      allModes.forEach((m) => {
        if (m === excludeMode) return;
        if (!this.isModeMyTurn(m)) return;
        const deadline = m === this.soloMode ? (this.turnDeadline || 0) : ((this.soloTables[m] && this.soloTables[m].turnDeadline) || 0);
        candidates.push({ mode: m, deadline });
      });
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => a.deadline - b.deadline);
      return candidates[0].mode;
    }

    focusNextActionTable() {
      // Desactivado el salto automático: el jugador elige manualmente la mesa con los avisos ⚡
    }

    resumeTableIfNeeded(mode) {
      if (this.remoteRoom) return;
      if (this.stage !== 'idle' && this.stage !== 'showdown') {
        if (!this.turnDeadline || this.turnDeadline < Date.now()) {
          this.turnDeadline = Date.now() + 15000;
        }
        if (!this.tableTimers[mode]) {
          const canActCount = this.players.filter((p) => this.canAct(p)).length;
          if (canActCount < 2) {
            this.scheduleTableTimer(mode, 850, () => this.advanceStage());
          } else {
            this.advanceIfBotTurn();
          }
        }
      }
    }

    startPokerClock() {
      if (this.pokerClockTimer) clearInterval(this.pokerClockTimer);
      this.pokerClockTimer = setInterval(() => {
        const now = Date.now();
        if (this.remoteRoom) {
          const pk = this.remoteRoom.poker;
          if (!pk) return;
          if (pk.stage !== 'idle' && pk.stage !== 'showdown' && this.remoteTurnDeadline > 0) {
            const sec = Math.max(0, Math.ceil((this.remoteTurnDeadline - now) / 1000));
            const pct = Math.max(0, Math.min(100, ((this.remoteTurnDeadline - now) / 15000) * 100));
            this.updateTimerDom(sec, pct);
          } else if (pk.stage === 'showdown' && this.remoteAutoDealAt > 0) {
            const dealSec = Math.max(0, Math.ceil((this.remoteAutoDealAt - now) / 1000));
            const dealBtn = document.getElementById('btn-poker-deal');
            if (dealBtn && !dealBtn.disabled) {
              dealBtn.textContent = dealSec > 0 ? `🃏 Siguiente mano en ${dealSec}s (Repartir ya)` : '🃏 Repartiendo...';
            }
          }
          return;
        }

        if (this.stage !== 'idle' && this.stage !== 'showdown' && this.turnDeadline > 0) {
          const remMs = Math.max(0, this.turnDeadline - now);
          const sec = Math.ceil(remMs / 1000);
          const pct = Math.max(0, Math.min(100, (remMs / 15000) * 100));
          this.updateTimerDom(sec, pct, this.soloMode);

          if (remMs <= 0 && this.turnIdx === 0 && this.canAct(this.players[0])) {
            this.turnDeadline = 0;
            const toCall = Math.max(0, this.currentBet - (this.players[0].bet || 0));
            this.handleHumanAction(toCall === 0 ? 'call' : 'fold');
          }
        } else if (this.stage === 'showdown' && this.autoDealAt > 0) {
          const remMs = Math.max(0, this.autoDealAt - now);
          const sec = Math.ceil(remMs / 1000);
          const dealBtn = document.getElementById('btn-poker-deal');
          if (dealBtn && !dealBtn.disabled) {
            dealBtn.textContent = sec > 0 ? `🃏 Siguiente mano en ${sec}s (Repartir ya)` : '🃏 Repartiendo...';
          }
          if (remMs <= 0) {
            this.autoDealAt = 0;
            if (!this.isTournamentMode() || (this.tournament.active && !this.tournament.finished)) {
              this.startHand();
            }
          }
        }

        Object.keys(this.soloTables).forEach((m) => {
          if (m === this.soloMode) return;
          const t = this.soloTables[m];
          if (!t) return;
          if (t.stage !== 'idle' && t.stage !== 'showdown' && t.turnDeadline > 0) {
            const remMs = Math.max(0, t.turnDeadline - now);
            if (remMs <= 0 && t.turnIdx === 0 && t.players && t.players[0] && !t.players[0].folded && !t.players[0].allIn) {
              this.runOnTable(m, () => {
                this.turnDeadline = 0;
                const toCall = Math.max(0, this.currentBet - (this.players[0].bet || 0));
                this.handleHumanAction(toCall === 0 ? 'call' : 'fold');
              });
            }
          } else if (t.stage === 'showdown' && t.autoDealAt > 0 && now >= t.autoDealAt) {
            this.runOnTable(m, () => {
              this.autoDealAt = 0;
              if (!this.isTournamentMode() || (this.tournament.active && !this.tournament.finished)) {
                this.startHand();
              }
            });
          }
        });
      }, 250);
    }

    updateTimerDom(sec, pct) {
      const pill = document.getElementById('turn-timer-pill');
      if (pill) {
        pill.textContent = `⏱ ${sec}s`;
        pill.classList.toggle('urgent', sec <= 5);
      }
      const fill = this.tableHost ? this.tableHost.querySelector('.turn-timer-fill') : null;
      if (fill) {
        fill.style.width = `${pct}%`;
        fill.classList.toggle('urgent', sec <= 5);
      }
    }

    startTournamentClock() {
      if (this.levelTimer) clearInterval(this.levelTimer);
      this.levelTimer = setInterval(() => {
        if (!this.tournament.active || this.remoteRoom) {
          clearInterval(this.levelTimer);
          this.levelTimer = null;
      this.turnDeadline = 0;
      this.autoDealAt = 0;
      this.remoteTurnDeadline = 0;
      this.remoteAutoDealAt = 0;
      this.pokerClockTimer = null;
          return;
        }
        const remEl = document.getElementById('tourney-level-timer');
        if (remEl) {
          const sec = Math.max(0, Math.ceil((this.tournament.levelEndsAt - Date.now()) / 1000));
          const mm = String(Math.floor(sec / 60)).padStart(2, '0');
          const ss = String(sec % 60).padStart(2, '0');
          remEl.textContent = `${mm}:${ss}`;
        }
      }, 1000);
    }

    selectSoloMode(mode) {
      if (this.remoteRoom || !mode || mode === this.soloMode) return;
      // Guardar estado actual de la mesa sin reiniciarla ni pausar sus bots
      this.soloTables[this.soloMode] = this.snapshotCurrentSoloTable();

      const nextSnap = this.soloTables[mode] || this.createDefaultSoloTable(mode);
      this.applySoloTableSnapshot(nextSnap);
      this.soloTables[mode] = nextSnap;

      if (this.tournament.active) {
        this.startTournamentClock();
      } else if (this.levelTimer) {
        clearInterval(this.levelTimer);
        this.levelTimer = null;
      }

      this.render();
      this.resumeTableIfNeeded(mode);
    }

    leaveCurrentSoloTable() {
      if (this.remoteRoom) return;
      this.clearTableTimer(this.soloMode);
      if (this.isTournamentMode() && this.levelTimer) {
        clearInterval(this.levelTimer);
        this.levelTimer = null;
      }
      const fresh = this.createDefaultSoloTable(this.soloMode);
      this.soloTables[this.soloMode] = fresh;
      this.applySoloTableSnapshot(fresh);
      this.render();
    }

    startTournament(buyIn) {
      if (this.remoteRoom) return;
      const entry = Math.max(50, Number(buyIn) || this.selectedBuyIn || 1000);
      if (this.wallet.getBalance() < entry) {
        this.statusMsg = `Necesitas ${formatEuro(entry)} para inscribirte. Usa tu bonus o retira de tu Bóveda.`;
        this.render();
        return;
      }
      this.selectedBuyIn = entry;
      this.wallet.adjustBalance(-entry);

      const isMtt = this.soloMode === 'mtt';
      const totalPlayers = isMtt ? 15 : 5;
      this.tournament = {
        active: true,
        finished: false,
        mode: this.soloMode,
        buyIn: entry,
        prizePool: entry * totalPlayers,
        levelIdx: 0,
        levelEndsAt: Date.now() + 45000,
        totalPlayers,
        outerRemaining: isMtt ? 10 : 0,
        finishRank: null,
        prizeWon: 0
      };
      this.smallBlind = TOURNEY_LEVELS[0][0];
      this.bigBlind = TOURNEY_LEVELS[0][1];
      this.handNum = 0;
      this.dealerIdx = 0;
      this.players = [
        { id: 'user', avatar: 'TÚ', name: 'Tú', isHuman: true, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 10000, eliminated: false },
        { id: 'bot1', avatar: 'S', name: 'Sofía (VIP)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 10000, eliminated: false },
        { id: 'bot2', avatar: 'C', name: 'Carlos (Pro)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 10000, eliminated: false },
        { id: 'bot3', avatar: 'E', name: 'Elena (Shark)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 10000, eliminated: false },
        { id: 'bot4', avatar: 'L', name: 'Lucas (Bluff)', isHuman: false, cards: [], bet: 0, totalCommitted: 0, folded: false, allIn: false, acted: false, lastAction: '', virtualStack: 10000, eliminated: false }
      ];
      this.soloChat.push({
        id: `t-${Date.now()}`,
        sender: 'Crupier',
        text: `${isMtt ? 'Torneo MTT (15 jug.)' : 'Sit & Go (5 jug.)'} iniciado. Entrada: ${formatEuro(entry)} • Bote premios: ${formatEuro(this.tournament.prizePool)}.`,
        isSystem: true,
        time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      });
      this.renderChatPanel();
      this.startTournamentClock();
      this.startHand();
    }

    leaveTournament() {
      this.clearTableTimer(this.soloMode);
      if (this.levelTimer) {
        clearInterval(this.levelTimer);
        this.levelTimer = null;
      }
      this.turnDeadline = 0;
      this.autoDealAt = 0;
      this.remoteTurnDeadline = 0;
      this.remoteAutoDealAt = 0;
      this.tournament.active = false;
      this.tournament.finished = false;
      this.selectSoloMode('cash');
    }

    checkTournamentProgressAfterHand() {
      if (!this.isTournamentMode() || !this.tournament.active) return;
      this.players.forEach((p) => {
        if (p.virtualStack <= 0 && !p.eliminated) {
          p.eliminated = true;
          p.lastAction = 'Eliminado';
        }
      });

      if (this.tournament.mode === 'mtt' && this.tournament.outerRemaining > 0) {
        const drop = Math.min(this.tournament.outerRemaining, Math.random() < 0.65 ? 2 : 1);
        this.tournament.outerRemaining -= drop;
      }

      const aliveBots = this.players.filter((p) => !p.isHuman && !p.eliminated);
      const user = this.players[0];
      const payouts = this.getTourneyPayouts(this.tournament.mode, this.tournament.prizePool);

      if (user.eliminated) {
        const rank = Math.max(2, this.getTourneyRemainingCount() + 1);
        const prize = rank <= payouts.length ? payouts[rank - 1] : 0;
        this.tournament.active = false;
        this.tournament.finished = true;
        this.tournament.finishRank = rank;
        this.tournament.prizeWon = prize;
        if (this.levelTimer) { clearInterval(this.levelTimer); this.levelTimer = null; }
        if (prize > 0) {
          this.wallet.winWithAutoVault
            ? this.wallet.winWithAutoVault(prize, this.tournament.buyIn, 'poker')
            : this.wallet.adjustBalance(prize, prize);
          App.Audio.playWin(true);
          this.statusMsg = `¡Puesto #${rank}! Ganas un premio de ${formatEuro(prize)}.`;
          this.dealerSpeech = `¡Enhorabuena! Terminas #${rank} y cobras ${formatEuro(prize)}.`;
        } else {
          this.statusMsg = `Eliminado en el puesto #${rank} de ${this.tournament.totalPlayers}.`;
          this.dealerSpeech = `Fin del torneo para ti (#${rank}). ¡Suerte en el próximo!`;
        }
        return;
      }

      if (aliveBots.length === 0 && (this.tournament.mode !== 'mtt' || this.tournament.outerRemaining === 0)) {
        const prize = payouts[0];
        this.tournament.active = false;
        this.tournament.finished = true;
        this.tournament.finishRank = 1;
        this.tournament.prizeWon = prize;
        if (this.levelTimer) { clearInterval(this.levelTimer); this.levelTimer = null; }
        this.wallet.winWithAutoVault
          ? this.wallet.winWithAutoVault(prize, this.tournament.buyIn, 'poker')
          : this.wallet.adjustBalance(prize, prize);
        App.Audio.playPotSweep();
        App.Audio.playWin(true);
        this.statusMsg = `🏆 ¡CAMPEÓN DEL ${this.tournament.mode === 'mtt' ? 'TORNEO' : 'SIT & GO'}! Premio: ${formatEuro(prize)}.`;
        this.dealerSpeech = `🏆 ¡Campeón absoluto! Te llevas ${formatEuro(prize)}.`;
        this.soloChat.push({
          id: `win-${Date.now()}`,
          sender: 'Crupier',
          text: `🏆 ¡Has ganado el ${this.tournament.mode === 'mtt' ? 'Torneo MTT' : 'Sit & Go'}! Premio: ${formatEuro(prize)}.`,
          isSystem: true,
          time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        });
        this.renderChatPanel();
      }
    }

    getOtherTablesAllocated(excludeMode) {
      let sum = 0;
      ['cash', 'cash5', 'cashvip', 'cash5k', 'cash10k', 'cash500k', 'cash1m'].forEach((m) => {
        if (m !== excludeMode && typeof this.tableBuyInCaps[m] === 'number') {
          sum += Math.max(0, this.tableBuyInCaps[m]);
        }
      });
      return sum;
    }

    getTableStackForMode(mode) {
      const realBal = this.wallet.getBalance ? this.wallet.getBalance() : 0;
      const otherUsed = this.getOtherTablesAllocated(mode);
      const maxAvail = Math.max(0, realBal - otherUsed);
      if (typeof this.tableBuyInCaps[mode] === 'number') {
        return Math.min(maxAvail, Math.max(0, this.tableBuyInCaps[mode]));
      }
      return maxAvail;
    }

    getPlayerStack(p) {
      if (this.isTournamentMode()) return p.virtualStack;
      if (!p.isHuman) return p.virtualStack;
      return this.getTableStackForMode(this.soloMode);
    }

    deductChips(p, amount) {
      const stack = this.getPlayerStack(p);
      const actual = Math.min(stack, Math.max(0, Math.floor(amount)));
      if (actual <= 0) return 0;

      if (p.isHuman && !this.isTournamentMode()) {
        this.wallet.adjustBalance(-actual);
        if (typeof this.tableBuyInCaps[this.soloMode] === 'number') {
          this.tableBuyInCaps[this.soloMode] = Math.max(0, this.tableBuyInCaps[this.soloMode] - actual);
        }
      } else {
        p.virtualStack -= actual;
      }
      p.bet += actual;
      p.totalCommitted += actual;
      this.pot += actual;
      this.pendingTosses.push({ seatId: p.id, amount: actual });
      if (this.getPlayerStack(p) === 0) {
        p.allIn = true;
      }
      return actual;
    }

    startHand() {
      if (this.remoteRoom && this.mpClient) {
        this.mpClient.sendAction('poker_start');
        return;
      }

      this.clearTableTimer(this.soloMode);

      if (this.isTournamentMode()) {
        if (!this.tournament.active) {
          this.statusMsg = 'Inscríbete primero para comenzar el torneo.';
          this.render();
          return;
        }
        if (Date.now() >= this.tournament.levelEndsAt && this.tournament.levelIdx < TOURNEY_LEVELS.length - 1) {
          this.tournament.levelIdx++;
          this.tournament.levelEndsAt = Date.now() + 45000;
        }
        this.smallBlind = TOURNEY_LEVELS[this.tournament.levelIdx][0];
        this.bigBlind = TOURNEY_LEVELS[this.tournament.levelIdx][1];
      } else {
        const [sb, bb] = this.getCashBlindsForMode(this.soloMode);
        this.smallBlind = sb;
        this.bigBlind = bb;
        if (this.wallet.getBalance() < this.bigBlind) {
          this.statusMsg = `Necesitas al menos ${formatEuro(this.bigBlind)} para jugar. Usa tu bonus o retira de tu Bóveda.`;
          this.render();
          return;
        }
      }

      this.handNum++;
      if (this.animatedCards.size > 250) this.animatedCards.clear();
      this.revealedBotCards.clear();
      this.pendingTosses = [];
      this.pendingPotSweepTo = null;
      this.winnerIds.clear();
      this.lastAward = null;

      this.players.forEach((p) => {
        if (!this.isTournamentMode() && !p.isHuman && (p.virtualStack < this.bigBlind * 5 || (this.handNum === 1 && p.virtualStack <= 10000))) {
          p.virtualStack = 500000;
        }
        p.cards = [];
        p.bet = 0;
        p.totalCommitted = 0;
        p.folded = Boolean(p.eliminated);
        p.allIn = false;
        p.acted = Boolean(p.eliminated);
        p.lastAction = p.eliminated ? 'Eliminado' : '';
      });

      const nPlayers = this.players.length;
      const nextAliveAfter = (fromIdx) => {
        for (let step = 1; step <= nPlayers; step++) {
          const idx = (fromIdx + step) % nPlayers;
          if (!this.players[idx].eliminated) return idx;
        }
        return 0;
      };

      this.dealerIdx = nextAliveAfter(this.dealerIdx);
      this.deck = createShuffledDeck(this.handNum);
      this.community = [];
      this.pot = 0;
      this.currentBet = 0;
      this.raiseSliderAmt = this.bigBlind * 2;
      this.stage = 'preflop';

      for (let r = 0; r < 2; r++) {
        this.players.forEach((p) => {
          if (!p.eliminated) p.cards.push(this.deck.pop());
        });
      }

      const aliveCount = this.players.filter((p) => !p.eliminated).length;
      const sbIdx = aliveCount === 2 ? this.dealerIdx : nextAliveAfter(this.dealerIdx);
      const bbIdx = nextAliveAfter(sbIdx);

      const sbAmt = this.deductChips(this.players[sbIdx], this.smallBlind);
      this.players[sbIdx].lastAction = `Ciega peq. ${this.formatTableVal(sbAmt)}`;

      const bbAmt = this.deductChips(this.players[bbIdx], this.bigBlind);
      this.players[bbIdx].lastAction = `Ciega gde. ${this.formatTableVal(bbAmt)}`;

      this.currentBet = Math.max(this.players[sbIdx].bet, this.players[bbIdx].bet);
      this.turnIdx = nextAliveAfter(bbIdx);
      this.autoDealAt = 0;
      this.turnDeadline = Date.now() + 15000;

      App.Audio.playCardDeal(4);
      App.Audio.playChipToss(3);
      this.statusMsg = 'Pre-Flop: tus cartas están listas.';
      this.dealerSpeech = 'Repartiendo cartas desde el mazo...';
      this.dealer.triggerDeal();
      this.render();
      if (this.turnIdx === 0 && this.canAct(this.players[0])) {
        this.focusNextActionTable();
      } else {
        this.advanceIfBotTurn();
      }
    }

    activePlayers() {
      return this.players.filter((p) => !p.folded);
    }

    canAct(p) {
      return !p.folded && !p.allIn;
    }

    isBettingRoundComplete() {
      const active = this.activePlayers();
      if (active.length <= 1) return true;
      return active.every((p) => p.allIn || (p.acted && p.bet === this.currentBet));
    }

    advanceTurn() {
      const active = this.activePlayers();
      if (active.length === 1) {
        this.finishByFold(active[0]);
        return;
      }
      if (this.isBettingRoundComplete()) {
        this.advanceStage();
        return;
      }

      const nPlayers = this.players.length;
      let next = (this.turnIdx + 1) % nPlayers;
      let guard = 0;
      while (!this.canAct(this.players[next]) && guard < nPlayers + 1) {
        next = (next + 1) % nPlayers;
        guard++;
      }
      if (guard >= nPlayers + 1) {
        this.advanceStage();
        return;
      }

      this.turnIdx = next;
      this.turnDeadline = Date.now() + 15000;
      this.render();
      if (this.turnIdx === 0 && this.canAct(this.players[0])) {
        this.focusNextActionTable();
      } else {
        this.advanceIfBotTurn();
      }
    }

    advanceStage() {
      this.players.forEach((p) => {
        p.bet = 0;
        p.acted = false;
        if (!p.folded && !p.allIn) p.lastAction = '';
      });
      this.currentBet = 0;

      if (this.stage === 'preflop') {
        this.stage = 'flop';
        this.community.push(this.deck.pop(), this.deck.pop(), this.deck.pop());
        this.statusMsg = 'Flop sobre el tapete.';
        this.dealerSpeech = 'Repartiendo el Flop...';
        this.dealer.triggerDeal();
        App.Audio.playCardFlip(3);
      } else if (this.stage === 'flop') {
        this.stage = 'turn';
        this.community.push(this.deck.pop());
        this.statusMsg = 'Turn revelado.';
        this.dealerSpeech = 'Carta del Turn sobre la mesa.';
        this.dealer.triggerDeal();
        App.Audio.playCardFlip(1);
      } else if (this.stage === 'turn') {
        this.stage = 'river';
        this.community.push(this.deck.pop());
        this.statusMsg = 'River revelado. Última ronda de apuestas.';
        this.dealerSpeech = 'Última carta: el River.';
        this.dealer.triggerDeal();
        App.Audio.playCardFlip(1);
      } else if (this.stage === 'river') {
        this.resolveShowdown();
        return;
      }

      const canActCount = this.players.filter((p) => this.canAct(p)).length;
      if (canActCount < 2) {
        this.render();
        this.scheduleTableTimer(this.soloMode, 850, () => this.advanceStage());
        return;
      }

      const nPlayers = this.players.length;
      let first = (this.dealerIdx + 1) % nPlayers;
      let guard = 0;
      while (!this.canAct(this.players[first]) && guard < nPlayers + 1) {
        first = (first + 1) % nPlayers;
        guard++;
      }
      this.turnIdx = first;
      this.turnDeadline = Date.now() + 15000;
      this.render();
      if (this.turnIdx === 0 && this.canAct(this.players[0])) {
        this.focusNextActionTable();
      } else {
        this.advanceIfBotTurn();
      }
    }

    advanceIfBotTurn() {
      if (this.stage === 'idle' || this.stage === 'showdown') return;
      const botIdx = this.turnIdx;
      const current = this.players[botIdx];
      if (!current || current.isHuman || !this.canAct(current)) return;

      this.scheduleTableTimer(this.soloMode, 900, () => {
        const bot = this.players[botIdx];
        if (bot && !bot.isHuman && this.canAct(bot) && this.turnIdx === botIdx) {
          this.executeBotMove(bot);
        }
      });
    }

    estimateBotStrength(bot) {
      if (!bot || !Array.isArray(bot.cards) || bot.cards.length < 2) return 0.25;
      const cards = [...bot.cards, ...this.community];
      if (this.community.length >= 3) {
        const evalRes = evaluateBestHand(cards);
        let s = evalRes ? 0.2 + evalRes.rank * 0.145 : 0.15;

        // Kicker / high-card nuance for pairs and high card
        if (evalRes && evalRes.values && evalRes.values.length > 0) {
          s += (evalRes.values[0] - 2) / 140;
          if (evalRes.rank === 1 && evalRes.values[1]) {
            s += (evalRes.values[1] - 2) / 180;
          }
        }

        // Draw equity on flop / turn
        if (this.community.length < 5) {
          const streetBoost = this.community.length === 3 ? 1.0 : 0.55;
          const suitCounts = {};
          cards.forEach((c) => { suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1; });
          const maxSuit = Math.max(...Object.values(suitCounts));
          if (maxSuit === 4) s += 0.16 * streetBoost; // proyecto de color

          const uniqVals = [...new Set(cards.map((c) => c.val))].sort((a, b) => a - b);
          let consec = 1;
          let maxConsec = 1;
          for (let i = 1; i < uniqVals.length; i++) {
            if (uniqVals[i] === uniqVals[i - 1] + 1) {
              consec++;
              if (consec > maxConsec) maxConsec = consec;
            } else {
              consec = 1;
            }
          }
          if (maxConsec >= 4) s += 0.12 * streetBoost; // proyecto de escalera
        }

        return Math.max(0.05, Math.min(0.99, s));
      }

      // Preflop evaluation (Chen-style simplified)
      const [c1, c2] = bot.cards;
      const high = Math.max(c1.val, c2.val);
      const low = Math.min(c1.val, c2.val);
      const gap = high - low;
      const pair = high === low;
      const suited = c1.suit === c2.suit;

      if (pair) {
        return Math.min(0.98, 0.52 + ((high - 2) / 12) * 0.44);
      }

      let s = ((high - 2) / 12) * 0.42 + ((low - 2) / 12) * 0.2;
      if (suited) s += 0.085;
      if (gap === 1) s += 0.07;
      else if (gap === 2) s += 0.035;
      else if (gap >= 4) s -= 0.08;
      if (high >= 12 && low >= 10) s += 0.09; // Broadway (AK, AQ, KQ, QJ, etc.)
      if (high === 14 && low <= 5 && suited) s += 0.05; // Axs rueda
      return Math.max(0.06, Math.min(0.92, s));
    }

    getBotProfile(bot) {
      const id = (bot && bot.id) || '';
      if (id === 'bot1') return { agg: 0.42, bluff: 0.06, tightness: 0.02 };  // Sofía (VIP): sólida equilibrada
      if (id === 'bot2') return { agg: 0.38, bluff: 0.09, tightness: 0.0 };   // Carlos (Pro): nivel medio clásico
      if (id === 'bot3') return { agg: 0.52, bluff: 0.12, tightness: -0.02 }; // Elena (Shark): algo agresiva
      if (id === 'bot4') return { agg: 0.46, bluff: 0.16, tightness: -0.03 }; // Lucas (Bluff): farolero moderado
      return { agg: 0.42, bluff: 0.09, tightness: 0 };
    }

    executeBotMove(bot) {
      if (this.stage === 'idle' || this.stage === 'showdown') return;
      const toCall = Math.max(0, this.currentBet - bot.bet);
      const strength = this.estimateBotStrength(bot);
      const prof = this.getBotProfile(bot);
      const roll = Math.random();
      const potNow = Math.max(this.bigBlind * 2, this.pot || 0);
      const potOdds = toCall > 0 ? toCall / (potNow + toCall) : 0;
      const effBB = bot.virtualStack / Math.max(1, this.bigBlind);
      const isShortStack = effBB <= 12;
      const isPreflop = this.community.length === 0;

      // Helper para calcular tamaño de subida inteligente
      const calcRaiseExtra = (mult) => {
        if (isPreflop) {
          const base = Math.round(this.bigBlind * (2.2 + mult * 1.4));
          return Math.max(this.bigBlind, Math.min(bot.virtualStack - toCall, base));
        }
        const potBet = Math.round(potNow * (0.4 + mult * 0.45));
        return Math.max(this.bigBlind, Math.min(bot.virtualStack - toCall, potBet));
      };

      const doRaise = (extra, labelPrefix = 'Sube') => {
        const total = Math.min(bot.virtualStack, toCall + Math.max(this.bigBlind, extra));
        const paid = this.deductChips(bot, total);
        this.currentBet = Math.max(this.currentBet, bot.bet);
        this.players.forEach((p) => { if (p !== bot && this.canAct(p)) p.acted = false; });
        bot.acted = true;
        bot.lastAction = bot.allIn ? 'All-In' : `${labelPrefix} ${this.formatTableVal(paid)}`;
        App.Audio.playChipToss(4);
      };

      const doFold = () => {
        bot.folded = true;
        bot.acted = true;
        bot.lastAction = 'Se retira';
        App.Audio.playFoldSwish();
      };

      const doCall = () => {
        const paid = this.deductChips(bot, toCall);
        bot.acted = true;
        bot.lastAction = bot.allIn ? 'All-In' : `Iguala ${this.formatTableVal(paid)}`;
        App.Audio.playChipToss(3);
      };

      const doCheck = () => {
        bot.acted = true;
        bot.lastAction = 'Pasa';
        App.Audio.playCheckTap();
      };

      if (toCall === 0) {
        // Estrategia Push/Fold con pocas ciegas (torneos / SNG / MTT)
        if (isShortStack && strength > 0.62 + prof.tightness) {
          doRaise(bot.virtualStack, 'All-In');
        } else if (strength > 0.86 && roll > 0.68) {
          // Slow-play ocasional con mano monstruo para tender trampa
          doCheck();
        } else if (strength > 0.6 + prof.tightness && bot.virtualStack >= this.bigBlind) {
          doRaise(calcRaiseExtra(strength), 'Apuesta');
        } else if (roll < prof.bluff && strength > 0.25 && bot.virtualStack >= this.bigBlind * 2) {
          // Farol / c-bet selectivo
          doRaise(calcRaiseExtra(0.25), 'Apuesta');
        } else {
          doCheck();
        }
      } else {
        const stackRatio = toCall / Math.max(1, bot.virtualStack);
        const needToCall = potOdds + 0.02 + prof.tightness;

        // Re-subida fuerte o Push con pocas ciegas
        if (isShortStack && strength > 0.68 + prof.tightness && roll < prof.agg + 0.15) {
          doRaise(bot.virtualStack, 'All-In');
        } else if (strength > 0.80 && roll < prof.agg && bot.virtualStack > toCall + this.bigBlind * 2) {
          doRaise(calcRaiseExtra(strength * 0.85), 'Sube');
        } else if (strength > 0.48 && roll < prof.bluff * 0.4 && stackRatio < 0.25 && bot.virtualStack > toCall + this.bigBlind * 3) {
          // Semi-farol moderado
          doRaise(calcRaiseExtra(0.35), 'Sube');
        } else if (strength >= needToCall || (stackRatio < 0.1 && strength > 0.30)) {
          doCall();
        } else if (stackRatio > 0.40 && strength < 0.52 + prof.tightness) {
          doFold();
        } else if (strength < 0.34 + prof.tightness && roll > 0.22) {
          doFold();
        } else {
          doCall();
        }
      }

      const actedMode = this.soloMode;
      this.advanceTurn();
      this.focusNextActionTable(actedMode);
    }

    handleHumanAction(action, raiseExtra = 0) {
      if (this.remoteRoom && this.mpClient) {
        if (action === 'fold') App.Audio.playFoldSwish();
        else if (action === 'call') {
          const humanSeat = this.remoteRoom.players.find((p) => p.id === this.remoteRoom.youId);
          const toCallR = Math.max(0, (this.remoteRoom.poker.currentBet || 0) - (humanSeat?.bet || 0));
          if (toCallR === 0) App.Audio.playCheckTap();
          else App.Audio.playChipToss(3);
        } else {
          App.Audio.playChipToss(4);
        }
        this.mpClient.sendAction('poker_act', { move: action, extra: raiseExtra });
        return;
      }

      if (this.stage === 'idle' || this.stage === 'showdown') return;
      const user = this.players[0];
      if (this.turnIdx !== 0 || !this.canAct(user)) return;

      const toCall = Math.max(0, this.currentBet - user.bet);

      if (action === 'fold') {
        user.folded = true;
        user.acted = true;
        user.lastAction = 'Retirado';
        App.Audio.playFoldSwish();
      } else if (action === 'call') {
        const paid = this.deductChips(user, toCall);
        user.acted = true;
        user.lastAction = toCall === 0 ? 'Pasa' : user.allIn ? 'All-In' : `Iguala ${this.formatTableVal(paid)}`;
        if (paid > 0) App.Audio.playChipToss(3);
        else App.Audio.playCheckTap();
      } else if (action === 'raise') {
        const targetExtra = raiseExtra === 'allin' ? this.getPlayerStack(user) : toCall + raiseExtra;
        const paid = this.deductChips(user, targetExtra);
        if (user.bet > this.currentBet) {
          this.currentBet = user.bet;
          this.players.forEach((p) => { if (p !== user && this.canAct(p)) p.acted = false; });
        }
        user.acted = true;
        user.lastAction = user.allIn ? `All-In (${this.formatTableVal(paid)})` : `Sube a ${this.formatTableVal(user.bet)}`;
        App.Audio.playChipToss(paid >= 100 ? 5 : 4);
      }

      const actedMode = this.soloMode;
      this.advanceTurn();
      this.focusNextActionTable(actedMode);
    }

    finishByFold(winner) {
      this.stage = 'showdown';
      const won = this.pot;
      this.winnerIds = new Set([winner.id]);
      this.pendingPotSweepTo = winner.id;
      this.lastAward = { winnerIds: new Set([winner.id]), amount: won };
      this.dealer.triggerAward(winner.id);

      this.turnDeadline = 0;
      if (this.isTournamentMode()) {
        winner.virtualStack += won;
        App.Audio.playPotSweep();
        this.statusMsg = `${winner.name} recoge el bote de ${formatChipsOnly(won)} por retirada.`;
        this.dealerSpeech = `Entrego el bote de ${formatChipsOnly(won)} fichas a ${winner.name}.`;
        this.checkTournamentProgressAfterHand();
        this.autoDealAt = this.tournament.active && !this.tournament.finished ? Date.now() + 4000 : 0;
      } else if (winner.isHuman) {
        const res = this.wallet.winWithAutoVault
          ? this.wallet.winWithAutoVault(won, winner.totalCommitted || 0, 'poker')
          : (() => { this.wallet.adjustBalance(won, won); return { toBalance: won, toVault: 0 }; })();
        App.Audio.playPotSweep();
        App.Audio.playWin(won >= 150);
        const vaultNote = res.toVault > 0 ? ` (+${formatEuro(res.toVault)} a Bóveda)` : '';
        this.statusMsg = `¡Todos se retiraron! Recoges el bote de ${formatEuro(won)}${vaultNote}.`;
        this.dealerSpeech = res.toVault > 0
          ? `¡Ganas ${formatEuro(won)}! ${formatEuro(res.toVault)} guardados en tu Bóveda.`
          : `¡Ganas ${formatEuro(won)}! Aquí tienes tus fichas.`;
        this.autoDealAt = this.wallet.getBalance() >= this.bigBlind ? Date.now() + 4000 : 0;
      } else {
        winner.virtualStack += won;
        this.statusMsg = `${winner.name} recoge el bote de ${formatEuro(won)} por retirada.`;
        this.dealerSpeech = `Entrego el bote de ${formatEuro(won)} a ${winner.name}.`;
        this.autoDealAt = this.wallet.getBalance() >= this.bigBlind ? Date.now() + 4000 : 0;
      }
      this.render();
      if (this.wallet.checkLuckyDrop) this.wallet.checkLuckyDrop();
    }

    resolveShowdown() {
      this.stage = 'showdown';
      const contenders = this.activePlayers();
      const evalMap = new Map();
      const evaluated = contenders.map((p) => {
        const entry = {
          player: p,
          hand: evaluateBestHand([...p.cards, ...this.community])
        };
        evalMap.set(p.id, entry);
        return entry;
      });

      evaluated.sort((a, b) => compareTuples(b.hand.tuple, a.hand.tuple));

      const commitments = new Map();
      this.players.forEach((p) => {
        commitments.set(p.id, Math.max(0, Math.floor(p.totalCommitted || 0)));
      });
      const levels = Array.from(new Set(Array.from(commitments.values()).filter((v) => v > 0))).sort((a, b) => a - b);

      const winningsById = new Map();
      const refundsById = new Map();
      this.players.forEach((p) => {
        winningsById.set(p.id, 0);
        refundsById.set(p.id, 0);
      });

      let prevLevel = 0;
      let contestedPotTotal = 0;
      levels.forEach((lvl) => {
        const slice = lvl - prevLevel;
        prevLevel = lvl;
        if (slice <= 0) return;
        const contributors = this.players.filter((p) => commitments.get(p.id) >= lvl);
        const potSlice = slice * contributors.length;
        const eligible = contributors.filter((p) => !p.folded);
        if (eligible.length === 0) return;
        if (eligible.length === 1) {
          const sole = eligible[0];
          refundsById.set(sole.id, (refundsById.get(sole.id) || 0) + potSlice);
          return;
        }
        contestedPotTotal += potSlice;
        const potEvals = eligible.map((p) => evalMap.get(p.id)).sort((a, b) => compareTuples(b.hand.tuple, a.hand.tuple));
        const bestT = potEvals[0].hand.tuple;
        const potWinners = potEvals.filter((e) => compareTuples(e.hand.tuple, bestT) === 0);
        const share = Math.floor(potSlice / potWinners.length);
        let remainder = potSlice - share * potWinners.length;
        potWinners.forEach((pw) => {
          const prize = share + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder--;
          winningsById.set(pw.player.id, (winningsById.get(pw.player.id) || 0) + prize);
        });
      });

      const winIds = [];
      const winNames = [];
      const refundNotes = [];
      let humanWon = 0;
      let humanRefunded = 0;

      this.players.forEach((p) => {
        const refAmt = refundsById.get(p.id) || 0;
        if (refAmt > 0) {
          if (p.isHuman && !this.isTournamentMode()) humanRefunded += refAmt;
          else p.virtualStack += refAmt;
          refundNotes.push(`${p.name} (+${this.formatTableVal(refAmt)} devueltos)`);
        }
        const wonAmt = winningsById.get(p.id) || 0;
        if (wonAmt > 0) {
          if (p.isHuman && !this.isTournamentMode()) humanWon += wonAmt;
          else p.virtualStack += wonAmt;
          winIds.push(p.id);
          winNames.push(`${p.name} (${this.formatTableVal(wonAmt)})`);
        }
      });

      if (winIds.length === 0 && evaluated.length > 0) {
        winIds.push(evaluated[0].player.id);
        winNames.push(evaluated[0].player.name);
      }

      const displayAward = contestedPotTotal > 0 ? contestedPotTotal : this.pot;
      this.winnerIds = new Set(winIds);
      this.pendingPotSweepTo = winIds[0];
      this.lastAward = { winnerIds: new Set(this.winnerIds), amount: displayAward };
      this.dealer.triggerAward(winIds[0]);
      if (this.wallet && this.wallet.onMissionProgress) {
        this.wallet.onMissionProgress('poker_hands', 1);
        const humanSeat = this.players[0];
        if (humanSeat && this.winnerIds.has(humanSeat.id)) {
          this.wallet.onMissionProgress('poker_wins', 1);
        }
      }

      if (humanRefunded > 0) {
        this.wallet.adjustBalance(humanRefunded);
      }

      let vaultedAmt = 0;
      this.turnDeadline = 0;
      if (this.isTournamentMode()) {
        App.Audio.playPotSweep();
        const names = winNames.join(' y ');
        const handName = evaluated[0].hand.name;
        const refSuffix = refundNotes.length > 0 ? ` Sin igualar: ${refundNotes.join(', ')}.` : '';
        this.statusMsg = `¡Gana ${names} (${handName})!${refSuffix}`;
        this.dealerSpeech = `Bote de ${formatChipsOnly(displayAward)} fichas para ${winNames[0] || evaluated[0].player.name}.`;
        this.checkTournamentProgressAfterHand();
        this.autoDealAt = this.tournament.active && !this.tournament.finished ? Date.now() + 4000 : 0;
      } else {
        if (humanWon > 0) {
          const humanContested = Math.max(0, (commitments.get(this.players[0].id) || 0) - humanRefunded);
          const res = this.wallet.winWithAutoVault
            ? this.wallet.winWithAutoVault(humanWon, humanContested, 'poker')
            : (() => { this.wallet.adjustBalance(humanWon, humanWon); return { toBalance: humanWon, toVault: 0 }; })();
          vaultedAmt = res.toVault;
          App.Audio.playPotSweep();
          App.Audio.playWin(humanWon >= 200);
          this.dealerSpeech = vaultedAmt > 0
            ? `¡Enhorabuena! Ganas ${formatEuro(humanWon)} (${formatEuro(vaultedAmt)} guardados en Bóveda).`
            : `¡Enhorabuena! Aquí tienes tus fichas: +${formatEuro(humanWon)}.`;
        } else {
          this.dealerSpeech = `Entrego el bote de ${formatEuro(displayAward)} a ${winNames[0] || evaluated[0].player.name}.`;
        }

        const names = winNames.join(' y ');
        const handName = evaluated[0].hand.name;
        const vaultTag = vaultedAmt > 0 ? ` (+${formatEuro(vaultedAmt)} a Bóveda)` : '';
        const refSuffix = refundNotes.length > 0 ? ` Sin igualar: ${refundNotes.join(', ')}.` : '';
        this.statusMsg = `¡Gana ${names} (${handName})!${vaultTag}${refSuffix}`;
        this.autoDealAt = this.wallet.getBalance() >= this.bigBlind ? Date.now() + 4000 : 0;
      }

      this.render(evaluated);
      if (this.wallet.checkLuckyDrop) this.wallet.checkLuckyDrop();
    }

    renderCard(card, hidden = false, dealIndex = 0, isBoard = false) {
      if (!card) return `<div class="playing-card placeholder"></div>`;

      const isBack = hidden || card === 'BACK';
      const uid = isBack ? `back-${this.soloMode}-${dealIndex}-${this.handNum}` : `${this.soloMode}-${this.handNum}-${card.uid}`;

      let animClass = '';
      let delayStyle = '';
      if (!isBack && !this.animatedCards.has(uid)) {
        this.animatedCards.add(uid);
        animClass = isBoard ? 'card-slide-board' : 'card-pickup-peek';
        delayStyle = `style="animation-delay: ${dealIndex * 90}ms"`;
      }

      if (isBack) {
        return `<div class="playing-card back"><div class="card-back-pattern">✦</div></div>`;
      }

      const suitCls =
        card.suit === '♠'
          ? 'suit-spades'
          : card.suit === '♥'
            ? 'suit-hearts'
            : card.suit === '♦'
              ? 'suit-diamonds'
              : 'suit-clubs';

      return `
        <div class="playing-card ${card.color} ${suitCls} ${animClass}" ${delayStyle}>
          <span class="card-corner top-left">${card.label}<small>${card.suit}</small></span>
          <span class="card-center-suit">${card.suit}</span>
          <span class="card-corner bottom-right">${card.label}<small>${card.suit}</small></span>
        </div>
      `;
    }

    renderChipStackVisual(amount) {
      if (amount <= 0) return '';
      const discs = [];
      let rem = amount;
      [5000, 1000, 500, 100, 25, 5, 1].forEach((val) => {
        const cnt = Math.min(2, Math.floor(rem / val));
        for (let i = 0; i < cnt; i++) {
          if (discs.length < 6) discs.push(getChipTierClass(val));
        }
        rem -= cnt * val;
      });
      if (discs.length === 1 && amount >= 10) {
        discs.push('tier-5', 'tier-1');
      } else if (discs.length === 0) {
        discs.push(getChipTierClass(amount));
      }
      return `
        <div class="felt-bet-pill" title="Apuesta actual en esta ronda: ${formatEuro(amount)}">
          <span class="felt-chip-tower">
            ${discs.map((cls, i) => `<span class="felt-chip-disc ${cls}" style="--ci:${i}"></span>`).join('')}
          </span>
          <span class="felt-bet-amount">${formatEuro(amount)}</span>
        </div>
      `;
    }

    renderPotPile(pot) {
      if (pot <= 0) {
        return `<div class="pot-chip-pile empty"><span class="pot-label">Bote en mesa: <strong>0 €</strong></span></div>`;
      }
      const stacks = [[], [], []];
      let rem = pot;
      let idx = 0;
      [5000, 1000, 500, 100, 25, 5, 1].forEach((val) => {
        const count = Math.min(4, Math.floor(rem / val));
        for (let i = 0; i < count; i++) {
          stacks[idx % 3].push(getChipTierClass(val));
          idx++;
        }
        rem -= count * val;
      });
      if (idx <= 2) {
        stacks[0].push('tier-5', 'tier-1');
        stacks[1].push('tier-25', 'tier-100');
      }

      const towersHtml = stacks
        .filter((s) => s.length > 0)
        .map((s) => `
          <div class="pot-tower">
            ${s.map((cls, i) => `<span class="pot-tower-chip ${cls}" style="--ti:${i}"></span>`).join('')}
          </div>
        `)
        .join('');

      return `
        <div class="pot-chip-pile ps-pot-badge">
          <div class="pot-towers">${towersHtml}</div>
          <div class="pot-amount-block">
            <small>BOTE EN MESA</small>
            <strong>${formatEuro(pot)}</strong>
          </div>
        </div>
      `;
    }

    promptTableBuyIn(mode) {
      const realBal = this.wallet.getBalance ? this.wallet.getBalance() : 0;
      const otherUsed = this.getOtherTablesAllocated(mode);
      const maxAvail = Math.max(0, realBal - otherUsed);
      const curCap = this.getTableStackForMode(mode);
      const raw = global.prompt(`Saldo libre disponible: ${formatEuro(maxAvail)} (de ${formatEuro(realBal)} totales). ¿Cuántas fichas quieres poner en ${mode}?`, String(Math.min(maxAvail, curCap || 10000)));
      if (raw === null) return;
      const cleaned = String(raw).replace(/\./g, '').replace(/\s+/g, '').replace(/€/g, '').trim();
      const amt = Math.floor(Number(cleaned));
      if (!Number.isFinite(amt) || amt < this.bigBlind) return;
      this.tableBuyInCaps[mode] = Math.min(maxAvail, amt);
      App.Audio.playChipPlace();
      this.render();
    }

    triggerChipAnimations() {
      const host = this.tableHost || this.container;
      const arena = host.querySelector('.poker-felt-arena');
      const potEl = host.querySelector('.pot-chip-pile');
      if (!arena || !potEl) return;

      const arenaRect = arena.getBoundingClientRect();
      const potRect = potEl.getBoundingClientRect();
      const potCenterX = potRect.left - arenaRect.left + potRect.width / 2;
      const potCenterY = potRect.top - arenaRect.top + potRect.height / 2;

      if (this.pendingTosses.length > 0) {
        const tosses = [...this.pendingTosses];
        this.pendingTosses = [];

        tosses.forEach((toss, idx) => {
          const seatEl = host.querySelector(`[data-seat-id="${toss.seatId}"]`);
          if (!seatEl) return;
          const seatRect = seatEl.getBoundingClientRect();
          const startX = seatRect.left - arenaRect.left + seatRect.width / 2;
          const startY = seatRect.top - arenaRect.top + seatRect.height / 2;
          const chipCount = toss.amount >= 100 ? 3 : 2;

          for (let c = 0; c < chipCount; c++) {
            const chip = document.createElement('div');
            chip.className = `flying-poker-chip ${getChipTierClass(toss.amount)}`;
            chip.textContent = c === 0 ? formatCompactChip(toss.amount) : '';
            chip.style.left = `${startX + (c - 1) * 6}px`;
            chip.style.top = `${startY + (c - 1) * 4}px`;
            arena.appendChild(chip);

            setTimeout(() => {
              requestAnimationFrame(() => {
                chip.style.transform = `translate(${potCenterX - startX + (c - 1) * 8}px, ${potCenterY - startY - c * 4}px) scale(0.92)`;
                chip.style.opacity = '0.2';
              });
            }, idx * 65 + c * 45);

            setTimeout(() => chip.remove(), 560 + idx * 65 + c * 45);
          }
        });
      }

      if (this.pendingThrowAnim) {
        const th = this.pendingThrowAnim;
        this.pendingThrowAnim = null;
        const fromEl = host.querySelector(`[data-seat-id="${th.fromId}"]`) || host.querySelector('.user-seat');
        const toEl = host.querySelector(`[data-seat-id="${th.toId}"]`);
        if (fromEl && toEl) {
          const fRect = fromEl.getBoundingClientRect();
          const tRect = toEl.getBoundingClientRect();
          const sx = fRect.left - arenaRect.left + fRect.width / 2;
          const sy = fRect.top - arenaRect.top + fRect.height / 2;
          const ex = tRect.left - arenaRect.left + tRect.width / 2;
          const ey = tRect.top - arenaRect.top + tRect.height / 2;

          const item = document.createElement('div');
          item.className = 'flying-throwable';
          item.textContent = th.emoji || '🥧';
          item.style.left = `${sx}px`;
          item.style.top = `${sy}px`;
          arena.appendChild(item);

          App.Audio.playFoldSwish();
          requestAnimationFrame(() => {
            item.style.transform = `translate(${ex - sx}px, ${ey - sy}px) scale(1.45) rotate(20deg)`;
          });
          setTimeout(() => {
            item.classList.add('impact');
            App.Audio.playChipPlace();
          }, 420);
          setTimeout(() => item.remove(), 1150);
        }
      }

      if (this.pendingGiftAnim) {
        const g = this.pendingGiftAnim;
        this.pendingGiftAnim = null;
        const fromEl = host.querySelector(`[data-seat-id="${g.fromId}"]`);
        const toEl = host.querySelector(`[data-seat-id="${g.toId}"]`);
        if (fromEl && toEl) {
          const fRect = fromEl.getBoundingClientRect();
          const tRect = toEl.getBoundingClientRect();
          const sx = fRect.left - arenaRect.left + fRect.width / 2;
          const sy = fRect.top - arenaRect.top + fRect.height / 2;
          const ex = tRect.left - arenaRect.left + tRect.width / 2;
          const ey = tRect.top - arenaRect.top + tRect.height / 2;
          for (let i = 0; i < 5; i++) {
            const chip = document.createElement('div');
            chip.className = 'flying-poker-chip tier-1000';
            chip.textContent = i === 0 ? '🎁' : '';
            chip.style.left = `${sx}px`;
            chip.style.top = `${sy}px`;
            arena.appendChild(chip);
            setTimeout(() => {
              requestAnimationFrame(() => {
                chip.style.transform = `translate(${ex - sx + (i - 2) * 8}px, ${ey - sy - i * 4}px) scale(1.05)`;
                chip.style.opacity = '0.9';
              });
            }, i * 65);
            setTimeout(() => chip.remove(), 750 + i * 65);
          }
        }
      }

      if (this.pendingPotSweepTo) {
        const winId = this.pendingPotSweepTo;
        this.pendingPotSweepTo = null;
        const winCardsEl = host.querySelector(`[data-seat-id="${winId}"] .seat-cards`)
          || host.querySelector(`[data-seat-id="${winId}"]`);
        const dealerEl = host.querySelector('#poker-dealer-canvas') || potEl;
        if (!winCardsEl || !dealerEl) return;

        const dealerRect = dealerEl.getBoundingClientRect();
        const originX = dealerRect.left - arenaRect.left + dealerRect.width / 2;
        const originY = dealerRect.top - arenaRect.top + dealerRect.height * 0.82;

        const winRect = winCardsEl.getBoundingClientRect();
        const endX = winRect.right - arenaRect.left + 12;
        const endY = winRect.top - arenaRect.top + winRect.height / 2;

        for (let k = 0; k < 6; k++) {
          const chip = document.createElement('div');
          chip.className = `flying-poker-chip ${k % 2 === 0 ? 'tier-1000' : 'tier-25'}`;
          chip.textContent = k === 0 ? '€' : '★';
          chip.style.left = `${originX}px`;
          chip.style.top = `${originY}px`;
          arena.appendChild(chip);

          setTimeout(() => {
            requestAnimationFrame(() => {
              const jitterX = (k - 2.5) * 4;
              const jitterY = (k % 3 - 1) * 4;
              chip.style.transform = `translate(${endX - originX + jitterX}px, ${endY - originY + jitterY}px) scale(1.08)`;
              chip.style.opacity = '0.92';
            });
          }, 90 + k * 80);

          setTimeout(() => chip.remove(), 920 + k * 80);
        }
      }
    }

    renderSeatCard(seat, idx, isHumanViewer, dealerIdx, turnIdx, stage, winnerIds, lastAward, evalMap, betSide = 'auto', overrideMode = null) {
      if (!seat) {
        return `
          <div class="poker-seat empty-seat">
            <span class="empty-seat-label">Esperando jugador...</span>
            <small>Comparte el código de sala</small>
          </div>
        `;
      }

      const isTurn = stage !== 'idle' && stage !== 'showdown' && turnIdx === idx;
      const isWinner = winnerIds.has(seat.id);
      const reveal = isHumanViewer || (stage === 'showdown' && !seat.folded);
      const hasCards = Boolean(seat.cards && seat.cards.length > 0);
      const cardsHtml = hasCards
        ? seat.cards.map((c, ci) => this.renderCard(c, !reveal || c === 'BACK', idx + ci * 3, false)).join('')
        : '';

      const dealerTag = dealerIdx === idx ? `<span class="dealer-btn" title="Dealer">D</span>` : '';
      const teamBadge = seat.team
        ? `<span class="team-pill team-${seat.team.toLowerCase()}">${seat.team === 'A' ? 'Eq. Dorado' : 'Eq. Esmeralda'}</span>`
        : '';
      const handLabel = seat.handName || (evalMap && evalMap.get(seat.id)) || '';
      const evalTag = handLabel && reveal ? `<span class="poker-hand-tag">${handLabel}</span>` : '';
      const awardBadge =
        lastAward && lastAward.winnerIds.includes(seat.id)
          ? `<div class="award-chip-stack" title="Fichas entregadas por el crupier"><span class="mini-chip tier-1000">★</span><span>+${formatEuro(lastAward.amount)}</span></div>`
          : '';

      const profile = this.wallet.getProfile ? this.wallet.getProfile() : { name: seat.name, avatarImg: '' };
      const displayNameRaw = isHumanViewer && seat.isHuman ? (profile.name || seat.name) : seat.name;
      const displayName = String(displayNameRaw || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const avatarImg = isHumanViewer && seat.isHuman ? (profile.avatarImg || '') : (seat.avatarImg || '');
      let avatarInner = (seat.avatar || displayNameRaw.slice(0, 2)).toUpperCase();
      let avatarExtraCls = '';
      if (avatarImg.startsWith('data:image/')) {
        avatarInner = `<img src="${avatarImg}" alt="${displayName}" class="seat-avatar-img" />`;
        avatarExtraCls = 'has-photo';
      } else if (avatarImg.startsWith('preset:')) {
        avatarInner = `<span class="seat-avatar-emoji">${avatarImg.slice(7)}</span>`;
        avatarExtraCls = 'has-emoji';
      }

      const isTourneySeat = overrideMode ? (overrideMode === 'sng' || overrideMode === 'mtt') : this.isTournamentMode();
      const stackValue = seat.isHuman && !isTourneySeat && !this.remoteRoom ? this.getTableStackForMode(overrideMode || this.soloMode) : (seat.balance ?? seat.virtualStack ?? 0);
      const stackTxt = isTourneySeat && !this.remoteRoom ? formatChipsOnly(stackValue) : formatEuro(stackValue);
      const feltBetHtml = this.renderChipStackVisual(seat.bet);
      const sideClass = isHumanViewer
        ? 'wrap-user'
        : betSide === 'left'
          ? 'wrap-rival wrap-side-left'
          : betSide === 'right'
            ? 'wrap-rival wrap-side-right'
            : 'wrap-rival';
      const editAttr = isHumanViewer
        ? 'data-edit-profile="1" title="Haz clic para editar tu nombre o foto de perfil"'
        : (this.remoteRoom ? `data-gift-to="${seat.id}" data-gift-name="${displayName}" title="Haz clic en el perfil de ${displayName} para regalarle fichas"` : '');
      const profileCls = isHumanViewer ? 'editable-profile-trigger' : (this.remoteRoom ? 'clickable-profile' : '');

      return `
        <div class="poker-seat-wrap ${sideClass}">
          ${isHumanViewer && feltBetHtml ? `<div class="seat-felt-zone top">${feltBetHtml}</div>` : ''}
          <div class="poker-seat ps-seat-pod ${isHumanViewer ? 'user-seat' : 'bot-seat'} ${isTurn ? 'active-turn' : ''} ${isWinner ? 'winner-seat' : ''} ${seat.folded ? 'folded' : ''} ${hasCards ? 'has-cards' : 'no-cards'}" data-seat-id="${seat.id}">
            ${hasCards || awardBadge ? `<div class="seat-cards ps-fanned-cards">${cardsHtml}${awardBadge}</div>` : ''}
            <div class="ps-pod-plate">
              <div class="seat-header">
                <span class="seat-name ${profileCls}" ${editAttr}>
                  <span class="seat-avatar ${isHumanViewer ? 'user' : ''} ${avatarExtraCls}">${avatarInner}</span>
                  <span class="seat-name-wrap">
                    <span class="seat-name-text">${displayName}</span>
                    <span class="seat-badges-inline">${dealerTag} ${teamBadge}</span>
                  </span>
                </span>
                <span class="seat-stack ${isHumanViewer ? 'gold' : ''}">${stackTxt}</span>
              </div>
              <div class="seat-footer">
                <span class="seat-action-pill ${
                  isTurn
                    ? 'turn-pill'
                    : /pasa/i.test(seat.lastAction || '')
                      ? 'is-pass'
                      : /retir/i.test(seat.lastAction || '')
                        ? 'is-fold'
                        : /(iguala|sube|apuesta|all-in|ciega)/i.test(seat.lastAction || '')
                          ? 'is-call'
                          : ''
                }">${isTurn ? '● Pensando...' : (seat.lastAction || 'Listo')}</span>
                ${evalTag}
                ${!isHumanViewer ? `
                  <span class="seat-social-actions">
                    ${this.remoteRoom ? `<button class="btn-gift-chips" data-gift-to="${seat.id}" data-gift-name="${displayName}" type="button" title="Enviar fichas a ${displayName}">🎁 Enviar</button>` : ''}
                    <button class="btn-throw-emoji" data-throw-to="${seat.id}" data-throw-emoji="🥧" type="button" title="Tirar pastel">🥧</button>
                    <button class="btn-throw-emoji" data-throw-to="${seat.id}" data-throw-emoji="🍅" type="button" title="Tirar tomate">🍅</button>
                    <button class="btn-throw-emoji" data-throw-to="${seat.id}" data-throw-emoji="🥂" type="button" title="Brindar">🥂</button>
                    <button class="btn-throw-emoji" data-throw-to="${seat.id}" data-throw-emoji="🍀" type="button" title="Enviar suerte">🍀</button>
                  </span>
                ` : ''}
              </div>
              ${isTurn ? `<div class="turn-timer-bar"><div class="turn-timer-fill" style="width:100%"></div></div>` : ''}
            </div>
          </div>
          ${!isHumanViewer && feltBetHtml ? `<div class="seat-felt-zone bottom">${feltBetHtml}</div>` : ''}
        </div>
      `;
    }

    render(showdownEvals = null) {
      const isRemote = Boolean(this.remoteRoom);
      if (!isRemote) this.saveSoloState();
      const room = this.remoteRoom;
      const pk = isRemote ? room.poker : null;

      const stage = isRemote ? pk.stage : this.stage;
      const pot = isRemote ? pk.pot : this.pot;
      const currentBet = isRemote ? pk.currentBet : this.currentBet;
      const dealerIdx = isRemote ? pk.dealerIdx : this.dealerIdx;
      const turnIdx = isRemote ? pk.turnIdx : this.turnIdx;
      const community = isRemote ? pk.community : this.community;
      const statusMsg = isRemote ? pk.statusMsg : this.statusMsg;
      const dealerSpeech = isRemote ? pk.dealerSpeech : this.dealerSpeech;
      const winnerIds = isRemote ? new Set(pk.winnerIds) : this.winnerIds;
      const lastAward = isRemote
        ? pk.lastAward
        : this.lastAward
          ? { winnerIds: [...this.lastAward.winnerIds], amount: this.lastAward.amount }
          : null;

      let humanSeat, humanIdx, opponentSeats;
      if (isRemote) {
        humanIdx = Math.max(0, room.players.findIndex((p) => p.id === room.youId));
        humanSeat = room.players[humanIdx];
        opponentSeats = [];
        for (let offset = 1; offset < room.maxPlayers; offset++) {
          const targetIdx = (humanIdx + offset) % room.maxPlayers;
          const p = room.players[targetIdx] || null;
          opponentSeats.push({ seat: p, idx: targetIdx });
        }
      } else {
        humanIdx = 0;
        humanSeat = this.players[0];
        opponentSeats = this.players.slice(1).map((p, i) => ({ seat: p, idx: i + 1 }));
      }

      const evalMap = new Map();
      if (showdownEvals) {
        showdownEvals.forEach((item) => evalMap.set(item.player.id, item.hand.name));
      }

      const userEval =
        !isRemote && community.length >= 3 && !humanSeat.folded
          ? evaluateBestHand([...humanSeat.cards, ...community])
          : isRemote && community.length >= 3 && !humanSeat.folded && humanSeat.cards.length === 2
            ? evaluateBestHand([...humanSeat.cards, ...community])
            : null;
      if (userEval) evalMap.set(humanSeat.id, userEval.name);

      const aliveOpps = opponentSeats.filter((o) => o.seat && !o.seat.folded && !o.seat.eliminated).length;
      const equityInfo =
        stage !== 'idle' && !humanSeat.folded
          ? estimateWinEquity(humanSeat.cards, community, aliveOpps)
          : null;
      const equityColorCls = equityInfo
        ? (equityInfo.pct >= 62 ? 'high' : equityInfo.pct >= 38 ? 'mid' : 'low')
        : '';
      const equityBarHtml = equityInfo
        ? `
          <div class="zynga-hand-meter ${equityColorCls}" title="Probabilidad estimada de ganar esta mano">
            <div class="zynga-meter-top">
              <span class="zynga-hand-name">🃏 ${equityInfo.label}</span>
              <span class="zynga-win-pct">${equityInfo.pct}% de ganar</span>
            </div>
            <div class="zynga-meter-track">
              <div class="zynga-meter-fill" style="width:${equityInfo.pct}%"></div>
            </div>
          </div>
        `
        : '';

      const userBal = isRemote ? humanSeat.balance : this.getPlayerStack(humanSeat);
      const isUserTurn =
        stage !== 'idle' &&
        stage !== 'showdown' &&
        turnIdx === humanIdx &&
        !humanSeat.folded &&
        !humanSeat.allIn;
      const toCall = Math.max(0, currentBet - (humanSeat.bet || 0));
      const canPlayAgain = stage === 'idle' || stage === 'showdown';
      const canDealRemote = !isRemote || room.players.length >= 2;

      const seatHtml = (o, betSide = 'auto') =>
        this.renderSeatCard(o ? o.seat : null, o ? o.idx : -1, false, dealerIdx, turnIdx, stage, winnerIds, lastAward, evalMap, betSide);

      const boardHtml = Array.from({ length: 5 }, (_, i) => {
        const card = community[i];
        return this.renderCard(card, false, i % 3, true);
      }).join('');

      const dealerStationHtml = `
        <div class="poker-dealer-station" title="Crupier de Póker en vivo">
          <div class="poker-dealer-frame">
            <canvas id="poker-dealer-canvas" width="290" height="190"></canvas>
            <div class="poker-deck-shoe" title="Baraja de 52 cartas">
              <div class="shoe-stack"><span>✦</span></div>
              <small>Mazo</small>
            </div>
          </div>
          <div class="poker-dealer-bubble">${dealerSpeech}</div>
        </div>
      `;

      const boardAreaHtml = `
        <div class="poker-board-area clean-board">
          ${this.renderPotPile(pot)}
          <div class="poker-community-cards">${boardHtml}</div>
          <div class="poker-status-banner">${statusMsg}</div>
        </div>
      `;

      let upperTableHtml = '';
      if (opponentSeats.length === 1) {
        // 1 vs 1: rival arriba, crupier + cartas en medio, tú abajo
        upperTableHtml = `
          <div class="poker-top-center">${seatHtml(opponentSeats[0])}</div>
          <div class="poker-duel-middle">
            ${dealerStationHtml}
            ${boardAreaHtml}
          </div>
        `;
      } else if (opponentSeats.length === 2) {
        // 3 jugadores (Solo vs VIP): izquierda, crupier centro, derecha + cartas en medio
        upperTableHtml = `
          <div class="poker-top-stage">
            <div class="poker-side-slot">${seatHtml(opponentSeats[0])}</div>
            ${dealerStationHtml}
            <div class="poker-side-slot">${seatHtml(opponentSeats[1])}</div>
          </div>
          ${boardAreaHtml}
        `;
      } else if (opponentSeats.length === 3) {
        // 4 jugadores (2 vs 2): compañero arriba, rivales a izquierda/derecha, crupier + cartas centro
        upperTableHtml = `
          <div class="poker-top-center">${seatHtml(opponentSeats[1])}</div>
          <div class="poker-middle-band">
            <div class="poker-side-slot">${seatHtml(opponentSeats[0], 'left')}</div>
            <div class="poker-center-stack">
              ${dealerStationHtml}
              ${boardAreaHtml}
            </div>
            <div class="poker-side-slot">${seatHtml(opponentSeats[2], 'right')}</div>
          </div>
        `;
      } else {
        // 5 jugadores (poker-5p): 4 rivales distribuidos en las 4 esquinas/laterales sin amontonar
        upperTableHtml = `
          <div class="poker-top-stage">
            <div class="poker-side-slot">${seatHtml(opponentSeats[1])}</div>
            ${dealerStationHtml}
            <div class="poker-side-slot">${seatHtml(opponentSeats[2])}</div>
          </div>
          <div class="poker-middle-band">
            <div class="poker-side-slot">${seatHtml(opponentSeats[0], 'left')}</div>
            ${boardAreaHtml}
            <div class="poker-side-slot">${seatHtml(opponentSeats[3], 'right')}</div>
          </div>
        `;
      }

      const isTourney = this.isTournamentMode();
      const sbNow = isRemote ? 10 : this.smallBlind;
      const bbNow = isRemote ? 20 : this.bigBlind;
      const stepSmall = Math.max(10, sbNow);
      const raiseOptA = bbNow;
      const raiseOptB = Math.round(bbNow * 2.5);
      const maxExtraRaise = Math.max(bbNow, userBal - toCall);
      const sliderVal = Math.min(maxExtraRaise, Math.max(bbNow, this.raiseSliderAmt));

      const fmtVal = (n) => (isTourney ? formatChipsOnly(n) : formatEuro(n));

      const modeBadge = isRemote
        ? room.mode === 'poker-1v1'
          ? `Sala ${room.code} • 1 vs 1`
          : room.mode === 'poker-2v2'
            ? `Sala ${room.code} • 2 vs 2`
            : room.mode === 'poker-sng'
              ? `Sala ${room.code} • Sit & Go (${room.players.length}/5)`
              : `Sala ${room.code} • 5 Jugadores (${room.players.length}/5)`
        : this.soloMode === 'sng'
          ? 'Sit & Go (5 Jugadores)'
          : this.soloMode === 'mtt'
            ? 'Torneo MTT (15 Jugadores)'
            : this.soloMode === 'cash5'
              ? 'Mesa Cash 5-Max (4 bots)'
              : 'Mesa Cash 3-Max';

      const tourneySecLeft = this.tournament.active
        ? Math.max(0, Math.ceil((this.tournament.levelEndsAt - Date.now()) / 1000))
        : 0;
      const tourneyTimerStr = `${String(Math.floor(tourneySecLeft / 60)).padStart(2, '0')}:${String(tourneySecLeft % 60).padStart(2, '0')}`;
      const payoutsList = this.getTourneyPayouts(this.soloMode, this.selectedBuyIn * (this.soloMode === 'mtt' ? 15 : 5));
      const activePayouts = this.getTourneyPayouts(this.tournament.mode, this.tournament.prizePool);

      const isTableActive = (m) => {
        if (m === this.soloMode) return this.stage !== 'idle' || this.tournament.active;
        const t = this.soloTables[m];
        return Boolean(t && (t.stage !== 'idle' || (t.tournament && t.tournament.active)));
      };
      const pillTag = (m) => (this.isModeMyTurn(m) ? '⚡' : isTableActive(m) ? '●' : '');
      const pillTurnCls = (m) => (this.isModeMyTurn(m) && m !== this.soloMode ? 'has-turn-alert' : '');

      const soloModeBarHtml = !isRemote
        ? `
          <div class="poker-mode-bar">
            <div class="poker-mode-pills" role="tablist" aria-label="Lista de mesas de Póker">
              <button class="poker-mode-pill ${this.soloMode === 'cash' ? 'active' : ''} ${pillTurnCls('cash')}" data-poker-mode="cash" type="button">💵 25/50 ${pillTag('cash')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'cash5' ? 'active' : ''} ${pillTurnCls('cash5')}" data-poker-mode="cash5" type="button">💵 100/200 ${pillTag('cash5')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'cashvip' ? 'active' : ''} ${pillTurnCls('cashvip')}" data-poker-mode="cashvip" type="button">💎 500/1K ${pillTag('cashvip')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'cash5k' ? 'active' : ''} ${pillTurnCls('cash5k')}" data-poker-mode="cash5k" type="button">🔥 5K/10K ${pillTag('cash5k')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'cash10k' ? 'active' : ''} ${pillTurnCls('cash10k')}" data-poker-mode="cash10k" type="button">🔥 10K/20K ${pillTag('cash10k')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'cash500k' ? 'active' : ''} ${pillTurnCls('cash500k')}" data-poker-mode="cash500k" type="button">👑 500K/1M ${pillTag('cash500k')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'cash1m' ? 'active' : ''} ${pillTurnCls('cash1m')}" data-poker-mode="cash1m" type="button">👑 1M/2M ${pillTag('cash1m')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'sng' ? 'active' : ''} ${pillTurnCls('sng')}" data-poker-mode="sng" type="button">🏆 Sit &amp; Go ${pillTag('sng')}</button>
              <button class="poker-mode-pill ${this.soloMode === 'mtt' ? 'active' : ''} ${pillTurnCls('mtt')}" data-poker-mode="mtt" type="button">🏟️ Torneo MTT ${pillTag('mtt')}</button>
              ${this.stage !== 'idle' && !isTourney ? `<button id="btn-leave-solo-table" class="btn btn-danger-subtle tourney-leave-btn" type="button">🚪 Abandonar mesa</button>` : ''}
            </div>
            ${
              isTourney && this.tournament.active
                ? `
                  <div class="tourney-hud-bar">
                    <span>Nivel <strong>${this.tournament.levelIdx + 1}</strong> (${formatChipsOnly(sbNow)}/${formatChipsOnly(bbNow)})</span>
                    <span>⏱ <strong id="tourney-level-timer">${tourneyTimerStr}</strong></span>
                    <span>👥 Restantes: <strong>${this.getTourneyRemainingCount()}/${this.tournament.totalPlayers}</strong></span>
                    <span>🏆 Bote: <strong class="gold">${formatEuro(this.tournament.prizePool)}</strong> (${activePayouts.map((v, i) => `${i + 1}º ${formatEuro(v)}`).join(' • ')})</span>
                    <button id="btn-tourney-leave" class="btn btn-danger-subtle tourney-leave-btn" type="button">Abandonar</button>
                  </div>
                `
                : isTourney
                  ? `
                    <div class="tourney-lobby-bar">
                      <span class="tourney-lobby-info">${this.soloMode === 'sng' ? 'Sit & Go 5 Jugadores' : 'Torneo MTT 15 Jugadores'} • Stack: <strong>10.000 fichas</strong> • Premios: <strong class="gold">${payoutsList.map((v, i) => `${i + 1}º ${formatEuro(v)}`).join(' • ')}</strong></span>
                      <div class="tourney-buyin-group">
                        ${TOURNEY_BUYINS.map((b) => `<button class="tourney-buyin-btn ${this.selectedBuyIn === b ? 'active' : ''}" data-buyin="${b}" type="button">${formatEuro(b)}</button>`).join('')}
                        <button id="btn-tourney-register" class="btn btn-gold" type="button">🎟️ Inscribirse (${formatEuro(this.selectedBuyIn)})</button>
                      </div>
                    </div>
                  `
                  : ''
            }
          </div>
        `
        : '';

      const teamScoreBar =
        isRemote && room.mode === 'poker-2v2'
          ? `
            <div class="team-scoreboard">
              <span class="team-score-item team-a">Equipo Dorado: <strong>${pk.teamScores.A || 0}</strong></span>
              <span class="team-score-vs">VS</span>
              <span class="team-score-item team-b">Equipo Esmeralda: <strong>${pk.teamScores.B || 0}</strong></span>
            </div>
          `
          : '';

      const autoVaultPoker = isRemote
        ? room.youAutoVaultPoker !== false
        : this.wallet.getAutoVault
          ? this.wallet.getAutoVault('poker')
          : true;

      this.ensureWorkspace();
      this.renderChatPanel();

      const myTableBet = humanSeat.bet || 0;
      const previewRaiseTotal = Math.min(userBal, toCall + sliderVal);

      const prevScrollY = global.scrollY || 0;
      this.tableHost.innerHTML = `
        <section class="panel poker-panel">
          <div class="stage-header">
            <div class="studio-tag">
              <span class="live-dot small"></span>
              <span>PÓKER TEXAS HOLD'EM • ESTILO PRO</span>
              <span class="phase-badge phase-betting">${modeBadge}</span>
              ${teamScoreBar}
            </div>
            <div class="wheel-meta-right">
              ${!isRemote && !isTourney ? `<button id="btn-poker-buyin" class="btn btn-gold-outline poker-autovault-btn" type="button" title="Elige con cuántas fichas de tu saldo quieres sentarte en esta mesa">💰 Buy-in mesa</button>` : ''}
              <button id="btn-poker-fourcolor" class="btn btn-subtle poker-autovault-btn ${App.Themes && App.Themes.fourColorDeck ? 'autovault-on' : ''}" type="button" title="Alternar entre baraja PokerStars de 4 colores (♠♥♦♣) y 2 colores">
                ♠♥♦♣ 4 Colores: ${App.Themes && App.Themes.fourColorDeck ? 'SÍ' : 'NO'}
              </button>
              <button id="btn-autovault-poker" class="btn btn-subtle poker-autovault-btn ${autoVaultPoker ? 'autovault-on' : ''}" type="button" aria-pressed="${autoVaultPoker}" title="Si está activo, tus ganancias netas de cada mano ganada se guardan automáticamente en la Bóveda">
                🏦 Auto-Bóveda: ${autoVaultPoker ? 'SÍ' : 'NO'}
              </button>
              <span class="wheel-title">Ciegas ${fmtVal(sbNow)} / ${fmtVal(bbNow)} &nbsp;•&nbsp; BOTE: <strong class="gold">${fmtVal(pot)}</strong></span>
            </div>
          </div>
          ${soloModeBarHtml}
          <div class="poker-felt-arena">
            <div class="poker-table-rim">
              <div class="poker-table-felt">
                ${upperTableHtml}

                <div class="poker-user-area">
                  ${this.renderSeatCard(humanSeat, humanIdx, true, dealerIdx, turnIdx, stage, winnerIds, lastAward, evalMap)}
                  ${equityBarHtml}

                  <div class="poker-controls">
                    ${
                      isTourney && !this.tournament.active
                        ? `<button id="btn-tourney-register-main" class="btn btn-spin" type="button">
                            🎟️ ${this.tournament.finished ? 'Jugar otro' : 'Inscribirse y empezar'} (${formatEuro(this.selectedBuyIn)})
                          </button>`
                        : canPlayAgain
                          ? `<button id="btn-poker-deal" class="btn btn-spin" type="button" ${!canDealRemote ? 'disabled' : ''}>
                              ${
                                !canDealRemote
                                  ? '⏳ Esperando a que se una otro jugador...'
                                  : (stage === 'showdown' && ((isRemote && pk.autoDealSecondsLeft > 0) || (!isRemote && this.autoDealAt > Date.now())))
                                    ? `🃏 Siguiente mano en ${isRemote ? pk.autoDealSecondsLeft : Math.max(1, Math.ceil((this.autoDealAt - Date.now()) / 1000))}s (Repartir ya)`
                                    : '🃏 Repartir nueva mano'
                              }
                            </button>`
                          : `
                            <div class="poker-bet-summary">
                              <span class="bet-sum-chip">Apuesta rival: <strong class="gold">${fmtVal(currentBet)}</strong></span>
                              <span class="bet-sum-chip">Tu apuesta: <strong>${fmtVal(myTableBet)}</strong></span>
                              <span id="turn-timer-pill" class="turn-timer-pill">⏱ ${
                                isRemote
                                  ? Math.max(0, pk.turnSecondsLeft || 15)
                                  : Math.max(0, Math.ceil((this.turnDeadline - Date.now()) / 1000) || 15)
                              }s</span>
                              <span id="poker-bet-preview" class="bet-preview-pill ${isUserTurn && toCall > 0 ? 'needs-call' : ''}">${
                                isUserTurn
                                  ? (toCall > 0 ? `Tienes que igualar: ${fmtVal(Math.min(toCall, userBal))}` : 'Puedes pasar gratis (0 €)')
                                  : 'Esperando al rival...'
                              }</span>
                            </div>
                            <div class="poker-action-grid">
                              <button id="btn-poker-fold" class="btn btn-danger-subtle" type="button" ${!isUserTurn ? 'disabled' : ''}>Retirarse</button>
                              <button id="btn-poker-call" class="btn btn-gold" type="button" ${!isUserTurn ? 'disabled' : ''} data-preview="${toCall === 0 ? 'Pasar sin apostar fichas' : `Lanzas ${fmtVal(Math.min(toCall, userBal))} al bote`}">
                                ${toCall === 0 ? 'Pasar (Check)' : `Igualar ${fmtVal(Math.min(toCall, userBal))}`}
                              </button>
                              <button id="btn-poker-raise20" class="btn btn-gold-outline" type="button" ${!isUserTurn || userBal <= toCall ? 'disabled' : ''} data-preview="Lanzas ${fmtVal(Math.min(userBal, toCall + raiseOptA))} al tapete">Subir +${fmtVal(raiseOptA)}</button>
                              <button id="btn-poker-raise50" class="btn btn-gold-outline" type="button" ${!isUserTurn || userBal <= toCall + raiseOptA ? 'disabled' : ''} data-preview="Lanzas ${fmtVal(Math.min(userBal, toCall + raiseOptB))} al tapete">Subir +${fmtVal(raiseOptB)}</button>
                              <button id="btn-poker-allin" class="btn btn-subtle gold-text" type="button" ${!isUserTurn || userBal <= 0 ? 'disabled' : ''} data-preview="¡All-In! Lanzas todas tus ${fmtVal(userBal)}">All-In (${fmtVal(userBal)})</button>
                            </div>
                            <div class="poker-raise-bar">
                              <input id="poker-raise-slider" type="range" min="${bbNow}" max="${maxExtraRaise}" step="${stepSmall}" value="${sliderVal}" ${!isUserTurn || userBal <= toCall ? 'disabled' : ''} />
                              <button id="btn-poker-custom-raise" class="btn btn-subtle" type="button" ${!isUserTurn || userBal <= toCall ? 'disabled' : ''}>
                                Lanzar +<span id="poker-raise-label">${fmtVal(sliderVal)}</span>
                              </button>
                            </div>
                          `
                    }
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      `;

      const dealBtn = document.getElementById('btn-poker-deal');
      if (dealBtn) dealBtn.addEventListener('click', () => this.startHand());

      const foldBtn = document.getElementById('btn-poker-fold');
      if (foldBtn) foldBtn.addEventListener('click', () => this.handleHumanAction('fold'));

      const callBtn = document.getElementById('btn-poker-call');
      if (callBtn) callBtn.addEventListener('click', () => this.handleHumanAction('call'));

      const r20Btn = document.getElementById('btn-poker-raise20');
      if (r20Btn) r20Btn.addEventListener('click', () => this.handleHumanAction('raise', raiseOptA));

      const r50Btn = document.getElementById('btn-poker-raise50');
      if (r50Btn) r50Btn.addEventListener('click', () => this.handleHumanAction('raise', raiseOptB));

      const allinBtn = document.getElementById('btn-poker-allin');
      if (allinBtn) allinBtn.addEventListener('click', () => this.handleHumanAction('raise', 'allin'));

      const slider = document.getElementById('poker-raise-slider');
      const sliderLbl = document.getElementById('poker-raise-label');
      const previewEl = document.getElementById('poker-bet-preview');
      if (slider && sliderLbl) {
        slider.addEventListener('input', (e) => {
          this.raiseSliderAmt = Number(e.target.value);
          sliderLbl.textContent = formatEuro(this.raiseSliderAmt);
          if (previewEl) {
            const totalThrow = Math.min(userBal, toCall + this.raiseSliderAmt);
            previewEl.textContent = `Lanzas ${formatEuro(totalThrow)} en fichas al tapete`;
          }
        });
      }

      if (previewEl) {
        this.tableHost.querySelectorAll('[data-preview]').forEach((btn) => {
          btn.addEventListener('mouseenter', () => {
            if (!btn.disabled) previewEl.textContent = btn.dataset.preview;
          });
        });
      }

      const customRaiseBtn = document.getElementById('btn-poker-custom-raise');
      if (customRaiseBtn) {
        customRaiseBtn.addEventListener('click', () => this.handleHumanAction('raise', this.raiseSliderAmt));
      }

      const buyinBtn = document.getElementById('btn-poker-buyin');
      if (buyinBtn) {
        buyinBtn.addEventListener('click', () => this.promptTableBuyIn(this.soloMode));
      }
      this.tableHost.querySelectorAll('[data-split-buyin]').forEach((btn) => {
        btn.addEventListener('click', () => this.promptTableBuyIn(btn.dataset.splitBuyin));
      });

      const fourColorBtn = document.getElementById('btn-poker-fourcolor');
      if (fourColorBtn) {
        fourColorBtn.addEventListener('click', () => {
          const nextFc = App.Themes ? App.Themes.toggleFourColorDeck() : true;
          if (this.remoteRoom && this.mpClient) {
            this.lastRemoteFourColor = nextFc;
            this.remoteRoom.fourColorDeck = nextFc;
            this.mpClient.sendAction('set_four_color', { fourColorDeck: nextFc });
          }
          App.Audio.playChipPlace();
          this.render();
        });
      }

      const editTrigger = this.tableHost.querySelector('[data-edit-profile="1"]');
      if (editTrigger && this.wallet.openProfile) {
        editTrigger.addEventListener('click', () => this.wallet.openProfile());
      }

      const autoVaultBtn = document.getElementById('btn-autovault-poker');
      if (autoVaultBtn) {
        autoVaultBtn.addEventListener('click', () => {
          if (this.wallet.toggleAutoVault) {
            this.wallet.toggleAutoVault('poker');
          }
          this.render();
        });
      }

      this.tableHost.querySelectorAll('[data-poker-mode]').forEach((btn) => {
        btn.addEventListener('click', () => this.selectSoloMode(btn.dataset.pokerMode));
      });
      this.tableHost.querySelectorAll('[data-buyin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.selectedBuyIn = Number(btn.dataset.buyin) || 1000;
          this.render();
        });
      });
      const regBtn = document.getElementById('btn-tourney-register');
      if (regBtn) regBtn.addEventListener('click', () => this.startTournament(this.selectedBuyIn));
      const regMainBtn = document.getElementById('btn-tourney-register-main');
      if (regMainBtn) regMainBtn.addEventListener('click', () => this.startTournament(this.selectedBuyIn));
      const leaveTourneyBtn = document.getElementById('btn-tourney-leave');
      if (leaveTourneyBtn) leaveTourneyBtn.addEventListener('click', () => this.leaveTournament());
      const leaveSoloBtn = document.getElementById('btn-leave-solo-table');
      if (leaveSoloBtn) leaveSoloBtn.addEventListener('click', () => this.leaveCurrentSoloTable());

      this.tableHost.querySelectorAll('[data-gift-to]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const toId = btn.dataset.giftTo;
          const toName = btn.dataset.giftName || 'Jugador';
          this.openGiftChipsModal(toId, toName);
        });
      });

      this.tableHost.querySelectorAll('[data-throw-to]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const toId = btn.dataset.throwTo;
          const emoji = btn.dataset.throwEmoji || '🥧';
          if (this.remoteRoom && this.mpClient) {
            this.mpClient.sendAction('send_throwable', { toPlayerId: toId, emoji });
          } else {
            this.pendingThrowAnim = { fromId: 'user', toId, emoji };
            this.triggerChipAnimations();
          }
        });
      });

      this.dealer.attachCanvas(document.getElementById('poker-dealer-canvas'));
      this.triggerChipAnimations();
      if ((global.scrollY || 0) !== prevScrollY) global.scrollTo(0, prevScrollY);
    }

    openGiftChipsModal(toId, toName) {
      if (!this.mpClient || !toId) return;
      App.openGiftChipsModal(this.mpClient, toId, toName, this.wallet ? this.wallet.getBalance() : 0);
    }
  }

  App.openGiftChipsModal = function openGiftChipsModal(mpClient, toId, toName, myBalance) {
    if (!mpClient || !toId) return;
    const old = document.getElementById('gift-chips-modal');
    if (old) old.remove();

    const maxBal = Math.max(0, Math.floor(Number(myBalance) || 0));
    const safeName = String(toName || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const modal = document.createElement('div');
    modal.id = 'gift-chips-modal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:400px;">
        <div class="modal-header">
          <div>
            <h2>🎁 Regalar fichas</h2>
            <p class="modal-sub">Enviar fichas de tu saldo a <strong>${safeName}</strong></p>
          </div>
          <button id="gift-modal-close" class="btn-icon" type="button" aria-label="Cerrar">✕</button>
        </div>
        <div class="modal-body">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:13px;">
            <span>Tu saldo disponible:</span>
            <strong class="gold">${formatEuro(maxBal)}</strong>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
            ${[100, 500, 1000, 5000].map((v) => `<button class="btn btn-subtle gift-quick-btn" data-gift-amt="${v}" type="button" ${maxBal < v ? 'disabled' : ''}>${formatEuro(v)}</button>`).join('')}
          </div>
          <input id="gift-amt-input" class="mp-code-input" type="number" min="1" max="${maxBal}" value="${Math.min(500, maxBal)}" placeholder="Cantidad (€)" />
          <p id="gift-modal-err" class="auth-error hidden" style="margin-top:8px;"></p>
          <div style="display:flex;gap:10px;margin-top:14px;">
            <button id="gift-modal-send" class="btn btn-gold" style="flex:1;" type="button" ${maxBal < 1 ? 'disabled' : ''}>🎁 Enviar fichas</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const inputEl = document.getElementById('gift-amt-input');
    const errEl = document.getElementById('gift-modal-err');
    const close = () => modal.remove();
    document.getElementById('gift-modal-close').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    modal.querySelectorAll('.gift-quick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (inputEl) inputEl.value = btn.dataset.giftAmt;
      });
    });

    document.getElementById('gift-modal-send').addEventListener('click', () => {
      const amt = Math.floor(Number(inputEl ? inputEl.value : 0));
      if (!Number.isFinite(amt) || amt <= 0) {
        if (errEl) { errEl.textContent = 'Introduce una cantidad válida.'; errEl.classList.remove('hidden'); }
        return;
      }
      if (amt > maxBal) {
        if (errEl) { errEl.textContent = `No puedes regalar más de tu saldo (${formatEuro(maxBal)}).`; errEl.classList.remove('hidden'); }
        return;
      }
      mpClient.sendAction('send_chips', { toPlayerId: toId, amount: amt });
      App.Audio.playChipToss(3);
      close();
    });
  };

  App.PokerGame = PokerGame;
})(window);
