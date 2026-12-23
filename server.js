'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8765;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const savedAccounts = new Map();

function hashPassword(password) {
  const salt = crypto.randomBytes(8).toString('hex');
  const digest = crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex');
  return `${salt}:${digest}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expected] = stored.split(':', 2);
  const digest = crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex');
  return digest === expected;
}

function getPublicAccount(acc) {
  return {
    username: acc.username,
    displayName: acc.displayName,
    avatarImg: acc.avatarImg || '',
    balance: acc.balance,
    vault: acc.vault,
    bonusClaimsUsed: acc.bonusClaimsUsed,
    bonusClaimDate: acc.bonusClaimDate,
    lastBonusClaimAt: acc.lastBonusClaimAt,
    autoVaultPoker: acc.autoVaultPoker !== false,
    autoVaultRoulette: acc.autoVaultRoulette !== false,
    updatedAt: acc.updatedAt
  };
}

function loadAccountsDisk() {
  try {
    if (!fs.existsSync(ACCOUNTS_FILE)) return;
    const raw = fs.readFileSync(ACCOUNTS_FILE, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    Object.entries(parsed).forEach(([k, v]) => {
      if (v && typeof v === 'object') savedAccounts.set(k, v);
    });
  } catch (_) {}
}

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY || '';

async function cloudKvSave(key, payload) {
  if (!SUPABASE_URL || !SUPABASE_KEY || typeof fetch !== 'function') return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/casino_kv`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify({ key, data: payload, updated_at: new Date().toISOString() })
    });
  } catch (_) {}
}

async function cloudKvLoad(key) {
  if (!SUPABASE_URL || !SUPABASE_KEY || typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/casino_kv?key=eq.${encodeURIComponent(key)}&select=data`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0] ? rows[0].data : null;
  } catch (_) {
    return null;
  }
}

function saveAccountsDisk() {
  try {
    const obj = Object.fromEntries(savedAccounts);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(obj), 'utf8');
    cloudKvSave('accounts', obj);
  } catch (_) {}
}

(async () => {
  const cloudAcc = await cloudKvLoad('accounts');
  if (cloudAcc && typeof cloudAcc === 'object') {
    Object.entries(cloudAcc).forEach(([k, v]) => {
      if (v && typeof v === 'object' && !savedAccounts.has(k)) savedAccounts.set(k, v);
    });
  }
})();

function syncPlayerToProfile(player) {
  if (!player || !player.accountKey) return;
  const acc = savedAccounts.get(player.accountKey);
  if (!acc) return;
  acc.displayName = String(player.name || acc.username).trim();
  acc.avatarImg = sanitizeAvatarImg(player.avatarImg);
  acc.balance = Math.max(0, Math.floor(Number(player.balance) || 0));
  acc.vault = Math.max(0, Math.floor(Number(player.vault) || 0));
  acc.bonusClaimsUsed = Math.max(0, Math.floor(Number(player.bonusClaimsUsed) || 0));
  acc.bonusClaimDate = player.bonusClaimDate || getTodayKey();
  acc.lastBonusClaimAt = Number(player.lastBonusClaimAt) || 0;
  acc.autoVaultPoker = player.autoVaultPoker !== false;
  acc.autoVaultRoulette = player.autoVaultRoulette !== false;
  acc.updatedAt = Date.now();
  saveAccountsDisk();
}

loadAccountsDisk();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const EUROPEAN_SEQUENCE = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
];

const SUITS = [
  { symbol: '♠', color: 'black' },
  { symbol: '♥', color: 'red' },
  { symbol: '♦', color: 'red' },
  { symbol: '♣', color: 'black' }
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

const rooms = new Map();
const onlineUsers = new Map();
const globalWins = []; // code -> room

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(chars.length)];
  }
  return rooms.has(out) ? generateCode() : out;
}

let globalSlotsJackpot = 125000;
let globalSlotsChat = [
  { id: 'sc0', sender: 'Crupier', text: '🎰 Slots VIP Global listo. ¡El bote sube con todas las apuestas!', isSystem: true, time: 'Ahora' }
];
const SLOTS_STATE_FILE = path.join(DATA_DIR, 'slots_state.json');

function loadSlotsStateDisk() {
  try {
    if (!fs.existsSync(SLOTS_STATE_FILE)) return;
    const raw = fs.readFileSync(SLOTS_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.jackpot === 'number' && parsed.jackpot >= 125000) {
      globalSlotsJackpot = Math.round(parsed.jackpot);
    }
    if (parsed && Array.isArray(parsed.chat) && parsed.chat.length > 0) {
      globalSlotsChat = parsed.chat.slice(-30);
    }
  } catch (_) {}
}

function saveSlotsStateDisk() {
  try {
    ensureDataDir();
    fs.writeFileSync(SLOTS_STATE_FILE, JSON.stringify({ jackpot: globalSlotsJackpot, chat: globalSlotsChat.slice(-30) }), 'utf8');
  } catch (_) {}
}

loadSlotsStateDisk();

function rollServerLightningNumbers() {
  return [];
}

function createShuffledDeck(handNum) {
  const deck = [];
  let idx = 0;
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        uid: `mh${handNum}-c${idx++}`,
        val: rank.val,
        label: rank.label,
        suit: suit.symbol,
        color: suit.color
      });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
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
    const r = straightHigh === 14 ? 9 : 8;
    return { rank: r, name: HAND_NAMES[r], tuple: [r, straightHigh] };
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
  if (cards.length < 5) return null;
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

function sanitizeAvatarImg(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('preset:') && trimmed.length <= 24) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 65000) {
    return trimmed;
  }
  return '';
}

function getTodayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createRoomState(mode, hostName, hostBalance, hostMeta = {}) {
  const code = generateCode();
  const maxPlayers = mode === 'poker-1v1' ? 2 : (mode === 'poker-2v2' || mode === 'liarsbar') ? 4 : (mode === 'poker-5p' || mode === 'blackjack') ? 5 : 6;
  const hostId = 'p_' + crypto.randomBytes(4).toString('hex');
  const hostToken = crypto.randomBytes(8).toString('hex');
  const initBal =
    hostBalance !== undefined && hostBalance !== null && Number.isFinite(Number(hostBalance))
      ? Math.max(0, Math.round(Number(hostBalance)))
      : 1000;
  const initVault = Math.max(0, Math.round(Number(hostMeta.vault) || 0));
  const today = getTodayKey();
  const sameDay = !hostMeta.bonusClaimDate || hostMeta.bonusClaimDate === today;
  const initClaims = sameDay ? Math.max(0, Math.min(25, Math.floor(Number(hostMeta.bonusClaimsUsed) || 0))) : 0;
  const initLastClaim = Number(hostMeta.lastBonusClaimAt) || 0;

  const room = {
    code,
    mode, // 'poker-1v1' | 'poker-2v2' | 'poker-5p' | 'roulette'
    maxPlayers,
    hostId,
    fourColorDeck: hostMeta.fourColorDeck !== false,
    createdAt: Date.now(),
    players: [
      {
        id: hostId,
        token: hostToken,
        name: (hostName || 'Jugador 1').slice(0, 18),
        avatarImg: sanitizeAvatarImg(hostMeta.avatarImg),
        accountKey: hostMeta.accountKey || '',
        seatIndex: 0,
        team: mode === 'poker-2v2' ? 'A' : null,
        balance: initBal,
        vault: initVault,
        bonusClaimsUsed: initClaims,
        bonusClaimDate: today,
        lastBonusClaimAt: initLastClaim,
        autoVaultPoker: hostMeta.autoVaultPoker !== false,
        autoVaultRoulette: hostMeta.autoVaultRoulette !== false,
        cards: [],
        bet: 0,
        totalCommitted: 0,
        folded: false,
        allIn: false,
        acted: false,
        lastAction: '',
        handName: '',
        rouletteBets: {}, // spotId -> { id, label, numbers, amount }
        bjBet: 100,
        bjCards: [],
        bjDone: false,
        bjDoubled: false,
        bjResult: ''
      }
    ],
    // Estado Poker
    poker: {
      handNum: 0,
      dealerIdx: 0,
      stage: 'idle', // 'idle' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'
      pot: 0,
      currentBet: 0,
      turnIdx: 0,
      deck: [],
      community: [],
      statusMsg: 'Comparte el código de sala para que se unan tus amigos.',
      dealerSpeech: 'Esperando jugadores para repartir cartas.',
      winnerIds: [],
      lastAward: null,
      turnDeadline: 0,
      autoDealAt: 0,
      teamScores: { A: 0, B: 0 }
    },
    // Estado Ruleta compartida
    roulette: {
      spinId: 0,
      spinning: false,
      winningNumber: null,
      winIdx: null,
      history: [],
      lightningNumbers: rollServerLightningNumbers(),
      nextSpinAt: mode === 'roulette' ? Date.now() + 20000 : 0,
      statusMsg: 'Mesa compartida lista. Todos apuestan sobre la misma tirada.'
    },
    // Estado Blackjack multijugador
    blackjack: {
      roundNum: 0,
      stage: 'betting', // 'betting' | 'playing' | 'done'
      turnIdx: 0,
      shoe: [],
      dealerCards: [],
      statusMsg: 'Hagan sus apuestas y pulsen "Repartir 21".',
      dealerSpeech: '¡Bienvenidos a Blackjack 21 Multijugador! El Blackjack paga 3:2.'
    },
    liarsbar: {
      roundNum: 0,
      stage: 'idle', // 'idle' | 'playing' | 'reveal' | 'roulette' | 'finished'
      buyIn: 5000,
      pot: 0,
      tableRank: 'A',
      turnIdx: 0,
      lastPlay: null,
      revealedCards: [],
      rouletteEvent: null,
      winnerId: null,
      statusMsg: 'Esperando al anfitrión para empezar Liar\'s Bar (2–4 jugadores).'
    },
    chat: [
      {
        id: 'sys_' + Date.now(),
        sender: 'Crupier',
        text: `Sala ${code} lista. ¡Suerte en la mesa!`,
        isSystem: true,
        time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      }
    ],
    clients: new Map() // playerId -> res (SSE response)
  };

  rooms.set(code, room);
  return { room, playerId: hostId, token: hostToken };
}

function sanitizeRoomForPlayer(room, viewerId) {
  const isShowdown = room.poker.stage === 'showdown';
  const viewer = room.players.find((p) => p.id === viewerId);
  return {
    code: room.code,
    mode: room.mode,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    fourColorDeck: room.fourColorDeck !== false,
    youId: viewerId,
    youVault: viewer ? viewer.vault : 0,
    youBonusClaimsUsed: viewer ? viewer.bonusClaimsUsed : 0,
    youBonusClaimDate: viewer ? (viewer.bonusClaimDate || getTodayKey()) : getTodayKey(),
    youLastBonusClaimAt: viewer ? viewer.lastBonusClaimAt : 0,
    youAutoVaultPoker: viewer ? viewer.autoVaultPoker !== false : true,
    youAutoVaultRoulette: viewer ? viewer.autoVaultRoulette !== false : true,
    voicePeers: Object.keys(room.voicePeers || {}),
    voiceSignals: (room.voiceSignals || []).filter((s) => s.toId === viewerId),
    players: room.players.map((p) => {
      const revealCards = p.id === viewerId || (isShowdown && !p.folded);
      return {
        id: p.id,
        name: p.name,
        avatarImg: p.avatarImg || '',
        seatIndex: p.seatIndex,
        team: p.team,
        balance: p.balance,
        cards: p.cards.length > 0 ? (revealCards ? p.cards : ['BACK', 'BACK']) : [],
        bet: p.bet,
        folded: p.folded,
        allIn: p.allIn,
        acted: p.acted,
        lastAction: p.lastAction,
        handName: revealCards ? p.handName : '',
        rouletteTotalBet: Object.values(p.rouletteBets).reduce((s, b) => s + b.amount, 0),
        rouletteBets: p.rouletteBets,
        bjBet: p.bjBet || 100,
        bjCards: Array.isArray(p.bjCards) ? p.bjCards : [],
        bjDone: Boolean(p.bjDone),
        bjDoubled: Boolean(p.bjDoubled),
        bjResult: p.bjResult || '',
        lbHand: p.id === viewerId ? (Array.isArray(p.lbHand) ? p.lbHand : []) : [],
        lbCardCount: Array.isArray(p.lbHand) ? p.lbHand.length : 0,
        lbAlive: p.lbAlive !== false,
        lbChambersUsed: Number(p.lbChambersUsed) || 0,
        lbAction: p.lbAction || ''
      };
    }),
    poker: {
      handNum: room.poker.handNum,
      dealerIdx: room.poker.dealerIdx,
      stage: room.poker.stage,
      pot: room.poker.pot,
      currentBet: room.poker.currentBet,
      turnIdx: room.poker.turnIdx,
      turnSecondsLeft:
        room.poker.stage !== 'idle' && room.poker.stage !== 'showdown' && room.poker.turnDeadline > 0
          ? Math.max(0, Math.ceil((room.poker.turnDeadline - Date.now()) / 1000))
          : 0,
      autoDealSecondsLeft:
        room.poker.stage === 'showdown' && room.poker.autoDealAt > 0
          ? Math.max(0, Math.ceil((room.poker.autoDealAt - Date.now()) / 1000))
          : 0,
      community: room.poker.community,
      statusMsg: room.poker.statusMsg,
      dealerSpeech: room.poker.dealerSpeech,
      winnerIds: room.poker.winnerIds,
      lastAward: room.poker.lastAward,
      teamScores: room.poker.teamScores
    },
    lastGift: room.lastGift || null,
    lastThrow: room.lastThrow || null,
    roulette: (() => {
      const sharedBets = {};
      room.players.forEach((rp) => {
        Object.values(rp.rouletteBets || {}).forEach((b) => {
          if (b && b.amount > 0) {
            sharedBets[b.id] = (sharedBets[b.id] || 0) + b.amount;
          }
        });
      });
      return {
        spinId: room.roulette.spinId,
        spinning: room.roulette.spinning,
        winningNumber: room.roulette.winningNumber,
        winIdx: room.roulette.winIdx,
        history: room.roulette.history,
        lightningNumbers: Array.isArray(room.roulette.lightningNumbers) ? room.roulette.lightningNumbers : [],
        sharedBets,
        nextSpinSecondsLeft: room.roulette.spinning ? 0 : Math.max(0, Math.ceil(((room.roulette.nextSpinAt || 0) - Date.now()) / 1000)),
        statusMsg: room.roulette.statusMsg
      };
    })(),
    blackjack: room.blackjack ? {
      roundNum: room.blackjack.roundNum,
      stage: room.blackjack.stage,
      turnIdx: room.blackjack.turnIdx,
      dealerCards: room.blackjack.stage === 'playing' && room.blackjack.dealerCards.length >= 2
        ? [room.blackjack.dealerCards[0], 'BACK']
        : room.blackjack.dealerCards,
      statusMsg: room.blackjack.statusMsg,
      dealerSpeech: room.blackjack.dealerSpeech
    } : null,
    liarsbar: room.liarsbar ? {
      roundNum: room.liarsbar.roundNum,
      stage: room.liarsbar.stage,
      buyIn: room.liarsbar.buyIn,
      pot: room.liarsbar.pot,
      tableRank: room.liarsbar.tableRank,
      turnIdx: room.liarsbar.turnIdx,
      lastPlay: room.liarsbar.lastPlay ? {
        playerIdx: room.liarsbar.lastPlay.playerIdx,
        claimedCount: room.liarsbar.lastPlay.claimedCount
      } : null,
      revealedCards: (room.liarsbar.stage === 'reveal' || room.liarsbar.stage === 'roulette') ? room.liarsbar.revealedCards : [],
      rouletteEvent: room.liarsbar.rouletteEvent || null,
      winnerId: room.liarsbar.winnerId || null,
      statusMsg: room.liarsbar.statusMsg
    } : null,
    chat: room.chat.slice(-40)
  };
}

function addRoomChat(room, sender, text, isSystem = false) {
  const clean = String(text || '').trim().slice(0, 160);
  if (!clean) return;
  room.chat.push({
    id: crypto.randomBytes(4).toString('hex'),
    sender: String(sender || 'Jugador').slice(0, 20),
    text: clean,
    isSystem: Boolean(isSystem),
    time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  });
  if (room.chat.length > 40) room.chat.shift();
}

function broadcastRoom(room) {
  for (const [pid, res] of room.clients.entries()) {
    try {
      const payload = JSON.stringify(sanitizeRoomForPlayer(room, pid));
      res.write(`data: ${payload}\n\n`);
    } catch (_) {
      room.clients.delete(pid);
    }
  }
}

function triggerMultiplayerRouletteSpin(room, actorName = 'Crupier Automático') {
  if (!room || room.mode !== 'roulette' || room.roulette.spinning) return;
  const winIdx = crypto.randomInt(EUROPEAN_SEQUENCE.length);
  const winningNumber = EUROPEAN_SEQUENCE[winIdx];
  room.roulette.spinId++;
  room.roulette.spinning = true;
  room.roulette.winningNumber = winningNumber;
  room.roulette.winIdx = winIdx;
  room.roulette.nextSpinAt = 0;
  room.roulette.statusMsg = `${actorName} lanzó la bola. ¡No va más!`;
  broadcastRoom(room);

  setTimeout(() => {
    room.roulette.spinning = false;
    room.roulette.history.unshift(winningNumber);
    if (room.roulette.history.length > 18) room.roulette.history.length = 18;

    const lMap = new Map(Array.isArray(room.roulette.lightningNumbers) ? room.roulette.lightningNumbers : []);
    let totalTablePayout = 0;
    let totalTableStaked = 0;
    room.players.forEach((p) => {
      Object.values(p.rouletteBets).forEach((b) => {
        totalTableStaked += b.amount;
        if (b.numbers.includes(winningNumber)) {
          const isGreenZero = b.id === 'straight-0' || (b.numbers.length === 1 && Number(b.numbers[0]) === 0);
          const isStraightHit = b.id === `straight-${winningNumber}` || (b.numbers.length === 1 && Number(b.numbers[0]) === winningNumber);
          const lMult = isStraightHit && lMap.has(winningNumber) ? lMap.get(winningNumber) : 0;
          totalTablePayout += isGreenZero ? Math.round(b.amount * 500) : lMult > 0 ? Math.round(b.amount * lMult) : Math.round(b.amount * (36 / b.numbers.length));
        }
      });
      p.rouletteBets = {};
    });

    const nPlayers = Math.max(1, room.players.length);
    const sharePayout = totalTablePayout > 0 ? Math.floor(totalTablePayout / nPlayers) : 0;
    const shareStake = totalTableStaked > 0 ? Math.floor(totalTableStaked / nPlayers) : 0;
    room.players.forEach((p) => {
      if (sharePayout > 0) {
        creditPlayerPayout(p, sharePayout, shareStake, p.autoVaultRoulette !== false);
      }
      syncPlayerToProfile(p);
    });

    room.roulette.lightningNumbers = rollServerLightningNumbers();
    room.roulette.nextSpinAt = Date.now() + 20000;
    room.roulette.statusMsg =
      totalTablePayout > 0
        ? `Número ${winningNumber}. ¡Premio compartido ${totalTablePayout} € (${sharePayout} € c/u)!`
        : `Número ${winningNumber}. Hagan sus apuestas para la siguiente ronda.`;
    broadcastRoom(room);
  }, 6500);
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.mode === 'roulette' && room.players.length > 0 && !room.roulette.spinning && room.roulette.nextSpinAt > 0 && now >= room.roulette.nextSpinAt) {
      triggerMultiplayerRouletteSpin(room, 'Crupier Automático');
    }
  }
}, 1000);

// ==================== LÓGICA PÓKER MULTIJUGADOR ====================
function creditPlayerPayout(player, totalPayout, staked, useAutoVault) {
  if (totalPayout <= 0) return { toBalance: 0, toVault: 0 };
  const netProfit = Math.max(0, totalPayout - Math.max(0, staked || 0));
  if (useAutoVault && netProfit > 0) {
    const toBalance = totalPayout - netProfit;
    player.balance += toBalance;
    player.vault += netProfit;
    return { toBalance, toVault: netProfit };
  }
  player.balance += totalPayout;
  return { toBalance: totalPayout, toVault: 0 };
}

function pokerDeduct(room, p, amt) {
  const actual = Math.min(p.balance, Math.max(0, Math.floor(amt)));
  if (actual <= 0) return 0;
  p.balance -= actual;
  p.bet += actual;
  p.totalCommitted = (p.totalCommitted || 0) + actual;
  room.poker.pot += actual;
  if (p.balance === 0) p.allIn = true;
  return actual;
}

function nextNonFoldedIdx(room, afterIdx) {
  const len = room.players.length;
  for (let i = 1; i <= len; i++) {
    const idx = (afterIdx + i) % len;
    if (!room.players[idx].folded) return idx;
  }
  return 0;
}

function startPokerHand(room) {
  const activeCount = room.players.length;
  if (activeCount < 2) {
    room.poker.statusMsg = 'Se necesitan al menos 2 jugadores en la sala para repartir.';
    return;
  }

  const eligible = room.players.filter((p) => p.balance >= 20);
  if (eligible.length < 2) {
    room.poker.statusMsg = 'Al menos 2 jugadores necesitan 20 € o más (usa Bonus máx. 5 o Bóveda).';
    return;
  }

  const pk = room.poker;
  pk.handNum++;
  pk.deck = createShuffledDeck(pk.handNum);
  pk.community = [];
  pk.pot = 0;
  pk.currentBet = 0;
  pk.winnerIds = [];
  pk.lastAward = null;
  pk.dealerIdx = (pk.dealerIdx + 1) % activeCount;
  while (room.players[pk.dealerIdx].balance < 20) {
    pk.dealerIdx = (pk.dealerIdx + 1) % activeCount;
  }

  room.players.forEach((p) => {
    p.bet = 0;
    p.totalCommitted = 0;
    p.handName = '';
    if (p.balance < 20) {
      p.cards = [];
      p.folded = true;
      p.allIn = false;
      p.acted = true;
      p.lastAction = 'Sin fichas';
    } else {
      p.cards = [pk.deck.pop(), pk.deck.pop()];
      p.folded = false;
      p.allIn = false;
      p.acted = false;
      p.lastAction = '';
    }
  });

  const sbIdx = eligible.length === 2 ? pk.dealerIdx : nextNonFoldedIdx(room, pk.dealerIdx);
  const bbIdx = nextNonFoldedIdx(room, sbIdx);

  const sbAmt = pokerDeduct(room, room.players[sbIdx], 10);
  room.players[sbIdx].lastAction = `Ciega peq. ${sbAmt} €`;
  const bbAmt = pokerDeduct(room, room.players[bbIdx], 20);
  room.players[bbIdx].lastAction = `Ciega gde. ${bbAmt} €`;

  pk.currentBet = Math.max(room.players[sbIdx].bet, room.players[bbIdx].bet);
  pk.turnIdx = nextNonFoldedIdx(room, bbIdx);
  pk.turnDeadline = Date.now() + 15000;
  pk.autoDealAt = 0;
  pk.stage = 'preflop';
  pk.statusMsg = `Mano #${pk.handNum}: turno de ${room.players[pk.turnIdx].name}.`;
  pk.dealerSpeech = 'Cartas repartidas. ¡Suerte a todos!';
}

function pokerCanAct(p) {
  return !p.folded && !p.allIn;
}

function resolvePokerByFold(room, winner) {
  const pk = room.poker;
  pk.stage = 'showdown';
  pk.turnDeadline = 0;
  const eligibleNext = room.players.filter((p) => p.balance >= 20).length;
  pk.autoDealAt = eligibleNext >= 2 ? Date.now() + 4500 : 0;
  const won = pk.pot;
  const res = creditPlayerPayout(winner, won, winner.totalCommitted, winner.autoVaultPoker !== false);
  pk.winnerIds = [winner.id];
  pk.lastAward = { winnerIds: [winner.id], amount: won };

  if (room.mode === 'poker-2v2' && winner.team) {
    pk.teamScores[winner.team] = (pk.teamScores[winner.team] || 0) + 1;
  }

  const vaultMsg = res.toVault > 0 ? ` (+${res.toVault} € a Bóveda)` : '';
  pk.statusMsg = `¡${winner.name} gana el bote de ${won} € por retirada${vaultMsg}!`;
  pk.dealerSpeech = res.toVault > 0
    ? `¡Gana ${winner.name}! ${res.toVault} € guardados en Bóveda.`
    : `¡Gana ${winner.name}! Aquí tienes ${won} €.`;
  addRoomChat(room, 'Crupier', `${winner.name} gana ${won} € por retirada${vaultMsg}.`, true);
}

function resolvePokerShowdown(room) {
  const pk = room.poker;
  pk.stage = 'showdown';
  pk.turnDeadline = 0;
  const eligibleNext = room.players.filter((p) => p.balance >= 20).length;
  pk.autoDealAt = eligibleNext >= 2 ? Date.now() + 4500 : 0;
  const contenders = room.players.filter((p) => !p.folded);
  const evalMap = new Map();
  const evals = contenders.map((p) => {
    const hand = evaluateBestHand([...p.cards, ...pk.community]);
    p.handName = hand ? hand.name : '';
    const entry = { player: p, hand };
    evalMap.set(p.id, entry);
    return entry;
  });

  evals.sort((a, b) => compareTuples(b.hand.tuple, a.hand.tuple));

  const commitments = new Map();
  room.players.forEach((p) => {
    commitments.set(p.id, Math.max(0, Math.floor(p.totalCommitted || 0)));
  });
  const levels = Array.from(new Set(Array.from(commitments.values()).filter((v) => v > 0))).sort((a, b) => a - b);

  const winningsById = new Map();
  const refundsById = new Map();
  room.players.forEach((p) => {
    winningsById.set(p.id, 0);
    refundsById.set(p.id, 0);
  });

  let prevLevel = 0;
  let contestedPotTotal = 0;
  levels.forEach((lvl) => {
    const slice = lvl - prevLevel;
    prevLevel = lvl;
    if (slice <= 0) return;
    const contributors = room.players.filter((p) => commitments.get(p.id) >= lvl);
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
    let rem = potSlice - share * potWinners.length;
    potWinners.forEach((pw) => {
      const prize = share + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      winningsById.set(pw.player.id, (winningsById.get(pw.player.id) || 0) + prize);
    });
  });

  const refundNotes = [];
  const winIds = [];
  const winNames = [];
  room.players.forEach((p) => {
    const refAmt = refundsById.get(p.id) || 0;
    if (refAmt > 0) {
      p.balance += refAmt;
      refundNotes.push(`${p.name} (+${refAmt} € devueltos)`);
    }
    const wonAmt = winningsById.get(p.id) || 0;
    if (wonAmt > 0) {
      const stakedContested = Math.max(0, commitments.get(p.id) - refAmt);
      creditPlayerPayout(p, wonAmt, stakedContested, p.autoVaultPoker !== false);
      winIds.push(p.id);
      winNames.push(`${p.name} (${wonAmt} €)`);
    }
  });

  if (winIds.length === 0 && evals.length > 0) {
    winIds.push(evals[0].player.id);
    winNames.push(evals[0].player.name);
  }

  const displayAward = contestedPotTotal > 0 ? contestedPotTotal : pk.pot;
  pk.winnerIds = winIds;
  pk.lastAward = { winnerIds: winIds, amount: displayAward };

  if (room.mode === 'poker-2v2' && winIds.length > 0) {
    const firstWin = room.players.find((p) => p.id === winIds[0]);
    if (firstWin && firstWin.team) {
      pk.teamScores[firstWin.team] = (pk.teamScores[firstWin.team] || 0) + 1;
    }
  }

  const namesStr = winNames.join(' y ');
  const refSuffix = refundNotes.length > 0 ? ` Sin igualar: ${refundNotes.join(', ')}.` : '';
  pk.statusMsg = `¡Gana ${namesStr} (${evals[0].hand.name})!${refSuffix}`;
  pk.dealerSpeech = `¡Enhorabuena! Bote repartido: ${displayAward} €.`;
  addRoomChat(room, 'Crupier', `${namesStr} gana (${evals[0].hand.name}).${refSuffix}`, true);
}

function advancePokerStage(room) {
  const pk = room.poker;
  room.players.forEach((p) => {
    p.bet = 0;
    p.acted = false;
    if (!p.folded && !p.allIn) p.lastAction = '';
  });
  pk.currentBet = 0;

  if (pk.stage === 'preflop') {
    pk.stage = 'flop';
    pk.community.push(pk.deck.pop(), pk.deck.pop(), pk.deck.pop());
    pk.dealerSpeech = 'Repartiendo el Flop...';
  } else if (pk.stage === 'flop') {
    pk.stage = 'turn';
    pk.community.push(pk.deck.pop());
    pk.dealerSpeech = 'Carta del Turn sobre el tapete.';
  } else if (pk.stage === 'turn') {
    pk.stage = 'river';
    pk.community.push(pk.deck.pop());
    pk.dealerSpeech = 'Última carta: el River.';
  } else if (pk.stage === 'river') {
    resolvePokerShowdown(room);
    return;
  }

  const canActCount = room.players.filter(pokerCanAct).length;
  if (canActCount < 2) {
    setTimeout(() => {
      advancePokerStage(room);
      broadcastRoom(room);
    }, 850);
    return;
  }

  let first = (pk.dealerIdx + 1) % room.players.length;
  let guard = 0;
  while (!pokerCanAct(room.players[first]) && guard < room.players.length + 1) {
    first = (first + 1) % room.players.length;
    guard++;
  }
  pk.turnIdx = first;
  pk.turnDeadline = Date.now() + 15000;
  pk.statusMsg = `Turno de ${room.players[first].name}.`;
}

function handlePokerMove(room, player, payload) {
  const pk = room.poker;
  if (pk.stage === 'idle' || pk.stage === 'showdown') return;
  if (room.players[pk.turnIdx]?.id !== player.id || !pokerCanAct(player)) return;

  const toCall = Math.max(0, pk.currentBet - player.bet);
  const { move, extra } = payload || {};

  if (move === 'fold') {
    player.folded = true;
    player.acted = true;
    player.lastAction = 'Retirado';
  } else if (move === 'call') {
    const paid = pokerDeduct(room, player, toCall);
    player.acted = true;
    player.lastAction = toCall === 0 ? 'Pasa' : player.allIn ? 'All-In' : `Iguala ${paid} €`;
  } else if (move === 'raise') {
    const add = extra === 'allin' ? player.balance : toCall + Math.max(20, Math.floor(Number(extra) || 20));
    const paid = pokerDeduct(room, player, add);
    if (player.bet > pk.currentBet) {
      pk.currentBet = player.bet;
      room.players.forEach((p) => {
        if (p.id !== player.id && pokerCanAct(p)) p.acted = false;
      });
    }
    player.acted = true;
    player.lastAction = player.allIn ? `All-In (${paid} €)` : `Sube a ${player.bet} €`;
  }

  const active = room.players.filter((p) => !p.folded);
  if (active.length === 1) {
    resolvePokerByFold(room, active[0]);
    return;
  }

  const roundDone = active.every((p) => p.allIn || (p.acted && p.bet === pk.currentBet));
  if (roundDone) {
    advancePokerStage(room);
    return;
  }

  let next = (pk.turnIdx + 1) % room.players.length;
  let guard = 0;
  while (!pokerCanAct(room.players[next]) && guard < room.players.length + 1) {
    next = (next + 1) % room.players.length;
    guard++;
  }
  pk.turnIdx = next;
  pk.turnDeadline = Date.now() + 15000;
  pk.statusMsg = `Turno de ${room.players[next].name}.`;
}

function removePlayerFromRoom(room, player) {
  const pk = room.poker;
  const turnHolderId = room.players[pk.turnIdx]?.id;
  if (pk.stage !== 'idle' && pk.stage !== 'showdown' && !player.folded) {
    if (turnHolderId === player.id) {
      handlePokerMove(room, player, { move: 'fold' });
    } else {
      player.folded = true;
      const active = room.players.filter((p) => !p.folded && p.id !== player.id);
      if (active.length === 1) {
        resolvePokerByFold(room, active[0]);
      }
    }
  }

  room.clients.delete(player.id);
  if (room.voicePeers) delete room.voicePeers[player.id];
  const idx = room.players.findIndex((p) => p.id === player.id);
  if (idx >= 0) room.players.splice(idx, 1);

  if (room.players.length === 0) {
    rooms.delete(room.code);
    return false;
  }

  room.players.forEach((p, i) => {
    p.seatIndex = i;
  });
  if (room.hostId === player.id) {
    room.hostId = room.players[0].id;
  }
  pk.dealerIdx = pk.dealerIdx % room.players.length;
  const newTurnIdx = turnHolderId && turnHolderId !== player.id
    ? room.players.findIndex((p) => p.id === turnHolderId)
    : -1;
  pk.turnIdx = newTurnIdx >= 0 ? newTurnIdx : pk.turnIdx % room.players.length;
  pk.statusMsg = `${player.name} ha salido de la sala (${room.players.length}/${room.maxPlayers}).`;
  room.roulette.statusMsg = `${player.name} ha salido de la mesa compartida.`;
  addRoomChat(room, 'Crupier', `${player.name} salió de la sala.`, true);
  return true;
}

// ==================== HTTP ROUTER ====================
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
  });
}

function sendJson(res, status, obj) {
  const data = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, engine: 'node', rooms: rooms.size, accounts: savedAccounts.size });
  }

  if (pathname === '/api/leaderboard' && req.method === 'GET') {
    const lb = Array.from(savedAccounts.values())
      .map((a) => ({
        username: a.username,
        displayName: a.displayName,
        avatarImg: a.avatarImg || '',
        balance: a.balance || 0,
        vault: a.vault || 0,
        total: (a.balance || 0) + (a.vault || 0)
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 20);
    return sendJson(res, 200, { ok: true, leaderboard: lb });
  }

  if (pathname === '/api/wins/announce' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const wName = String(body.name || 'Jugador').trim().slice(0, 18) || 'Jugador';
      const wAmt = Math.max(0, Math.floor(Number(body.amount) || 0));
      const wGame = String(body.game || 'Casino').trim().slice(0, 32);
      if (wAmt >= 10000) {
        globalWins.push({
          id: crypto.randomBytes(5).toString('hex'),
          name: wName,
          amount: wAmt,
          game: wGame,
          ts: Date.now()
        });
        while (globalWins.length > 12) globalWins.shift();
      }
      return sendJson(res, 200, { ok: true });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/online') {
    const nowOn = Date.now();
    let mySid = '';
    let myNameLower = '';
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        mySid = String(body.sessionId || '').trim();
        const onName = String(body.name || 'Jugador').trim().slice(0, 18) || 'Jugador';
        myNameLower = onName.toLowerCase();
        if (mySid) {
          const prev = onlineUsers.get(mySid) || {};
          onlineUsers.set(mySid, {
            name: onName,
            roomCode: String(body.roomCode || ''),
            lastSeen: nowOn,
            liveState: body.liveState && typeof body.liveState === 'object' ? body.liveState : (prev.liveState || null)
          });
        }
      } catch (_) {}
    }
    for (const [k, v] of onlineUsers.entries()) {
      if (nowOn - v.lastSeen > 45000) onlineUsers.delete(k);
    }
    if (!global.roomInvites) global.roomInvites = [];
    global.roomInvites = global.roomInvites.filter((inv) => nowOn - inv.ts < 45000);

    const listOut = [];
    const seenNames = new Set();
    for (const [sidKey, u] of onlineUsers.entries()) {
      const k = String(u.name || '').toLowerCase();
      if (!seenNames.has(k)) {
        seenNames.add(k);
        listOut.push({ sessionId: sidKey, name: u.name, inRoom: Boolean(u.roomCode), roomCode: u.roomCode || '' });
      }
    }
    for (const r of rooms.values()) {
      for (const rp of r.players) {
        const k = String(rp.name || '').toLowerCase();
        if (!seenNames.has(k)) {
          seenNames.add(k);
          listOut.push({ sessionId: '', name: rp.name, inRoom: true, roomCode: r.code });
        }
      }
    }
    const myInvites = global.roomInvites.filter(
      (inv) => (mySid && inv.toSessionId === mySid) || (myNameLower && inv.toName.toLowerCase() === myNameLower)
    );
    return sendJson(res, 200, { ok: true, count: listOut.length, players: listOut, wins: globalWins, invites: myInvites });
  }

  if (pathname === '/api/rooms/invite' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (!global.roomInvites) global.roomInvites = [];
      const roomCode = String(body.roomCode || '').trim().toUpperCase();
      if (!roomCode) return sendJson(res, 400, { error: 'Falta código de sala.' });
      const inv = {
        id: crypto.randomBytes(4).toString('hex'),
        toSessionId: String(body.toSessionId || '').trim(),
        toName: String(body.toName || '').trim().slice(0, 18),
        fromName: String(body.fromName || 'Un jugador').trim().slice(0, 18),
        roomCode,
        mode: String(body.mode || 'poker-1v1'),
        ts: Date.now()
      };
      global.roomInvites.push(inv);
      if (global.roomInvites.length > 50) global.roomInvites.shift();
      return sendJson(res, 200, { ok: true });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/account/register' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const rawUser = String(body.username || '').trim();
      const pass = String(body.password || '');
      if (rawUser.length < 3 || rawUser.length > 18) {
        return sendJson(res, 400, { error: 'El usuario debe tener entre 3 y 18 caracteres.' });
      }
      if (pass.length < 4) {
        return sendJson(res, 400, { error: 'La contraseña debe tener al menos 4 caracteres.' });
      }
      const key = rawUser.toLowerCase();
      if (savedAccounts.has(key)) {
        return sendJson(res, 409, { error: 'Ese usuario ya existe. Inicia sesión con tu contraseña.' });
      }
      const disp = String(body.displayName || rawUser).trim().slice(0, 18) || rawUser;
      const todayKey = getTodayKey();
      const tok = crypto.randomBytes(16).toString('hex');
      const acc = {
        username: rawUser,
        passHash: hashPassword(pass),
        authToken: tok,
        displayName: disp,
        avatarImg: sanitizeAvatarImg(body.avatarImg),
        balance: 20000,
        vault: 0,
        bonusClaimsUsed: 0,
        bonusClaimDate: todayKey,
        lastBonusClaimAt: 0,
        autoVaultPoker: body.autoVaultPoker !== false,
        autoVaultRoulette: body.autoVaultRoulette !== false,
        updatedAt: Date.now()
      };
      savedAccounts.set(key, acc);
      saveAccountsDisk();
      return sendJson(res, 200, { ok: true, token: tok, account: getPublicAccount(acc) });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/account/login' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const rawUser = String(body.username || '').trim();
      const pass = String(body.password || '');
      const key = rawUser.toLowerCase();
      const acc = savedAccounts.get(key);
      if (!acc || !verifyPassword(pass, acc.passHash)) {
        return sendJson(res, 401, { error: 'Usuario o contraseña incorrectos.' });
      }
      const tok = crypto.randomBytes(16).toString('hex');
      acc.authToken = tok;
      const todayKey = getTodayKey();
      if (acc.bonusClaimDate !== todayKey) {
        acc.bonusClaimDate = todayKey;
        acc.bonusClaimsUsed = 0;
      }
      saveAccountsDisk();
      return sendJson(res, 200, { ok: true, token: tok, account: getPublicAccount(acc) });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/account/me' && req.method === 'GET') {
    const rawUser = String(url.searchParams.get('username') || '').trim();
    const tok = String(url.searchParams.get('token') || '').trim();
    const acc = savedAccounts.get(rawUser.toLowerCase());
    if (!acc || !tok || acc.authToken !== tok) {
      return sendJson(res, 401, { error: 'Sesión no válida.' });
    }
    const todayKey = getTodayKey();
    if (acc.bonusClaimDate !== todayKey) {
      acc.bonusClaimDate = todayKey;
      acc.bonusClaimsUsed = 0;
      saveAccountsDisk();
    }
    return sendJson(res, 200, { ok: true, account: getPublicAccount(acc) });
  }

  if (pathname === '/api/account/sync' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const rawUser = String(body.username || '').trim();
      const tok = String(body.token || '').trim();
      const acc = savedAccounts.get(rawUser.toLowerCase());
      if (!acc || !tok || acc.authToken !== tok) {
        return sendJson(res, 401, { error: 'Sesión no válida.' });
      }
      if (body.displayName) {
        const dn = String(body.displayName).trim().slice(0, 18);
        if (dn) acc.displayName = dn;
      }
      if (typeof body.avatarImg === 'string') acc.avatarImg = sanitizeAvatarImg(body.avatarImg);
      if (body.balance !== undefined) acc.balance = Math.max(0, Math.floor(Number(body.balance) || 0));
      if (body.vault !== undefined) acc.vault = Math.max(0, Math.floor(Number(body.vault) || 0));
      const todayKey = getTodayKey();
      const sameDay = !body.bonusClaimDate || body.bonusClaimDate === todayKey;
      acc.bonusClaimDate = todayKey;
      if (sameDay && body.bonusClaimsUsed !== undefined) {
        acc.bonusClaimsUsed = Math.max(0, Math.min(25, Math.floor(Number(body.bonusClaimsUsed) || 0)));
      } else if (!sameDay) {
        acc.bonusClaimsUsed = 0;
      }
      if (body.lastBonusClaimAt !== undefined) acc.lastBonusClaimAt = Number(body.lastBonusClaimAt) || 0;
      if (typeof body.autoVaultPoker === 'boolean') acc.autoVaultPoker = body.autoVaultPoker;
      if (typeof body.autoVaultRoulette === 'boolean') acc.autoVaultRoulette = body.autoVaultRoulette;
      acc.updatedAt = Date.now();
      saveAccountsDisk();
      return sendJson(res, 200, { ok: true, account: getPublicAccount(acc) });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/slots/state' && req.method === 'GET') {
    return sendJson(res, 200, { jackpot: globalSlotsJackpot, chat: globalSlotsChat.slice(-30) });
  }

  if (pathname === '/api/slots/chat' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const sender = String(body.sender || 'Jugador').trim().slice(0, 18) || 'Jugador';
      const text = String(body.text || '').trim().slice(0, 160);
      if (text) {
        globalSlotsChat.push({
          id: crypto.randomBytes(4).toString('hex'),
          sender,
          text,
          isSystem: Boolean(body.isSystem),
          time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        });
        if (globalSlotsChat.length > 30) globalSlotsChat.shift();
        saveSlotsStateDisk();
      }
      return sendJson(res, 200, { jackpot: globalSlotsJackpot, chat: globalSlotsChat.slice(-30) });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/slots/jackpot' && req.method === 'GET') {
    return sendJson(res, 200, { jackpot: globalSlotsJackpot });
  }

  if (pathname === '/api/slots/jackpot' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (body.reset) {
        const won = globalSlotsJackpot;
        globalSlotsJackpot = 125000;
        if (body.winnerName) {
          globalSlotsChat.push({
            id: crypto.randomBytes(4).toString('hex'),
            sender: 'Crupier',
            text: `🏆 ¡${String(body.winnerName).slice(0, 18)} ha reventado el BOTE GLOBAL de ${won} €!`,
            isSystem: true,
            time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
          });
          if (globalSlotsChat.length > 30) globalSlotsChat.shift();
        }
      } else {
        const delta = Math.max(0, Math.min(50000, Math.round(Number(body.delta) || 0)));
        globalSlotsJackpot += delta;
      }
      saveSlotsStateDisk();
      return sendJson(res, 200, { jackpot: globalSlotsJackpot });
    } catch (_) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/rooms/public' && req.method === 'GET') {
    const list = [];
    for (const room of rooms.values()) {
      if (room.players.length > 0) {
        list.push({
          code: room.code,
          mode: room.mode,
          players: room.players.length,
          maxPlayers: room.maxPlayers,
          isFull: room.players.length >= room.maxPlayers,
          hostName: room.players[0] ? room.players[0].name : 'Anfitrión'
        });
      }
    }
    return sendJson(res, 200, { rooms: list.slice(0, 16) });
  }

  if (pathname === '/api/live/watch' && req.method === 'GET') {
    const targetName = String(url.searchParams.get('name') || '').trim().toLowerCase();
    if (!targetName) return sendJson(res, 400, { error: 'Falta el nombre del jugador.' });
    const nowW = Date.now();
    for (const u of onlineUsers.values()) {
      if (nowW - u.lastSeen <= 45000 && String(u.name || '').trim().toLowerCase() === targetName) {
        return sendJson(res, 200, {
          name: u.name,
          roomCode: u.roomCode || '',
          lastSeen: u.lastSeen,
          liveState: u.liveState || null
        });
      }
    }
    return sendJson(res, 404, { error: 'Jugador desconectado.' });
  }

  if (pathname === '/api/rooms/spectate' && req.method === 'GET') {
    const code = (url.searchParams.get('code') || '').toUpperCase();
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { error: 'Sala no encontrada o cerrada.' });
    const snap = sanitizeRoomForPlayer(room, '__spectator__');
    snap.isSpectator = true;
    return sendJson(res, 200, { state: snap });
  }

  if (pathname === '/api/rooms/create' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const mode = ['poker-1v1', 'poker-2v2', 'poker-5p', 'poker-sng', 'roulette', 'blackjack', 'liarsbar'].includes(body.mode) ? body.mode : 'poker-1v1';
      let accountKey = '';
      if (body.accountUsername && body.accountToken) {
        const cand = savedAccounts.get(String(body.accountUsername).trim().toLowerCase());
        if (cand && cand.authToken === body.accountToken) accountKey = cand.username.toLowerCase();
      }
      const { room, playerId, token } = createRoomState(mode, body.playerName, body.balance, {
        vault: body.vault,
        bonusClaimsUsed: body.bonusClaimsUsed,
        bonusClaimDate: body.bonusClaimDate,
        lastBonusClaimAt: body.lastBonusClaimAt,
        autoVaultPoker: body.autoVaultPoker,
        autoVaultRoulette: body.autoVaultRoulette,
        avatarImg: body.avatarImg,
        fourColorDeck: body.fourColorDeck,
        accountKey
      });
      return sendJson(res, 200, {
        code: room.code,
        playerId,
        token,
        state: sanitizeRoomForPlayer(room, playerId)
      });
    } catch (e) {
      return sendJson(res, 400, { error: 'Petición inválida' });
    }
  }

  if (pathname === '/api/rooms/join' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const code = String(body.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return sendJson(res, 404, { error: 'Sala no encontrada. Comprueba el código.' });
      if (room.players.length >= room.maxPlayers) return sendJson(res, 400, { error: 'La sala ya está completa.' });

      const pid = 'p_' + crypto.randomBytes(4).toString('hex');
      const token = crypto.randomBytes(8).toString('hex');
      const seatIdx = room.players.length;
      const team = room.mode === 'poker-2v2' ? (seatIdx % 2 === 0 ? 'A' : 'B') : null;
      const joinBal =
        body.balance !== undefined && body.balance !== null && Number.isFinite(Number(body.balance))
          ? Math.max(0, Math.round(Number(body.balance)))
          : 1000;

      const todayJoin = getTodayKey();
      const sameDayJoin = !body.bonusClaimDate || body.bonusClaimDate === todayJoin;

      let accountKeyJoin = '';
      if (body.accountUsername && body.accountToken) {
        const candJ = savedAccounts.get(String(body.accountUsername).trim().toLowerCase());
        if (candJ && candJ.authToken === body.accountToken) accountKeyJoin = candJ.username.toLowerCase();
      }

      room.players.push({
        id: pid,
        token,
        name: String(body.playerName || `Jugador ${seatIdx + 1}`).slice(0, 18),
        avatarImg: sanitizeAvatarImg(body.avatarImg),
        accountKey: accountKeyJoin,
        seatIndex: seatIdx,
        team,
        balance: joinBal,
        vault: Math.max(0, Math.round(Number(body.vault) || 0)),
        bonusClaimsUsed: sameDayJoin ? Math.max(0, Math.min(25, Math.floor(Number(body.bonusClaimsUsed) || 0))) : 0,
        bonusClaimDate: todayJoin,
        lastBonusClaimAt: Number(body.lastBonusClaimAt) || 0,
        autoVaultPoker: body.autoVaultPoker !== false,
        autoVaultRoulette: body.autoVaultRoulette !== false,
        cards: [],
        bet: 0,
        totalCommitted: 0,
        folded: room.poker.stage !== 'idle' && room.poker.stage !== 'showdown',
        allIn: false,
        acted: true,
        lastAction: room.poker.stage === 'idle' ? 'Listo' : 'Entró en mitad de mano',
        handName: '',
        rouletteBets: {}
      });

      room.poker.statusMsg = `${room.players[seatIdx].name} se ha unido a la sala (${room.players.length}/${room.maxPlayers}).`;
      room.roulette.statusMsg = `${room.players[seatIdx].name} se ha unido a la mesa compartida.`;
      addRoomChat(room, 'Crupier', `${room.players[seatIdx].name} se unió a la mesa.`, true);
      broadcastRoom(room);

      return sendJson(res, 200, {
        code: room.code,
        playerId: pid,
        token,
        state: sanitizeRoomForPlayer(room, pid)
      });
    } catch (e) {
      return sendJson(res, 400, { error: 'No se pudo unir a la sala' });
    }
  }

  if (pathname === '/api/rooms/stream' && req.method === 'GET') {
    const code = (url.searchParams.get('code') || '').toUpperCase();
    const pid = url.searchParams.get('pid') || '';
    const token = url.searchParams.get('token') || '';
    const room = rooms.get(code);
    const player = room?.players.find((p) => p.id === pid && p.token === token);
    if (!room || !player) {
      res.writeHead(404);
      return res.end();
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    });
    room.clients.set(pid, res);
    res.write(`data: ${JSON.stringify(sanitizeRoomForPlayer(room, pid))}\n\n`);

    req.on('close', () => {
      room.clients.delete(pid);
    });
    return;
  }

  if (pathname === '/api/rooms/state' && req.method === 'GET') {
    const code = (url.searchParams.get('code') || '').toUpperCase();
    const pid = url.searchParams.get('pid') || '';
    const token = url.searchParams.get('token') || '';
    const room = rooms.get(code);
    const player = room?.players.find((p) => p.id === pid && p.token === token);
    if (!room || !player) return sendJson(res, 404, { error: 'No autorizado' });
    return sendJson(res, 200, { state: sanitizeRoomForPlayer(room, pid) });
  }

  if (pathname === '/api/rooms/action' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const code = String(body.code || '').toUpperCase();
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === body.playerId && p.token === body.token);
      if (!room || !player) return sendJson(res, 403, { error: 'Sesión no válida' });

      const { action, payload } = body;

      if (action === 'claim_bonus') {
        const todayKey = getTodayKey();
        if (player.bonusClaimDate !== todayKey) {
          player.bonusClaimDate = todayKey;
          player.bonusClaimsUsed = 0;
        }
        const now = Date.now();
        const cooldown = 5 * 60 * 1000;
        if (now - player.lastBonusClaimAt >= cooldown) {
          player.balance += 5000;
          player.bonusClaimsUsed += 1;
          player.lastBonusClaimAt = now;
        }
      } else if (action === 'vault_move') {
        const dir = payload?.direction;
        const rawAmt = Math.max(0, Math.floor(Number(payload?.amount) || 0));
        if (dir === 'toVault' && rawAmt > 0) {
          const moved = Math.min(player.balance, rawAmt);
          player.balance -= moved;
          player.vault += moved;
        } else if (dir === 'fromVault' && rawAmt > 0) {
          const moved = Math.min(player.vault, rawAmt);
          player.vault -= moved;
          player.balance += moved;
        }
      } else if (action === 'set_auto_vault') {
        if (typeof payload?.autoVaultPoker === 'boolean') player.autoVaultPoker = payload.autoVaultPoker;
        if (typeof payload?.autoVaultRoulette === 'boolean') player.autoVaultRoulette = payload.autoVaultRoulette;
      } else if (action === 'set_four_color') {
        if (typeof payload?.fourColorDeck === 'boolean') room.fourColorDeck = payload.fourColorDeck;
        else if (typeof payload?.enabled === 'boolean') room.fourColorDeck = payload.enabled;
      } else if (action === 'update_profile') {
        const nextName = String(payload?.name || '').trim().slice(0, 18);
        if (nextName) player.name = nextName;
        if (typeof payload?.avatarImg === 'string') {
          player.avatarImg = sanitizeAvatarImg(payload.avatarImg);
        }
      } else if (action === 'chat_send') {
        addRoomChat(room, player.name, payload?.text, false);
      } else if (action === 'voice_join') {
        if (!room.voicePeers) room.voicePeers = {};
        room.voicePeers[player.id] = true;
        addRoomChat(room, 'Crupier', `🎙️ ${player.name} se unió al chat de voz.`, true);
      } else if (action === 'voice_leave') {
        if (room.voicePeers) delete room.voicePeers[player.id];
      } else if (action === 'voice_signal') {
        if (!room.voiceSignals) room.voiceSignals = [];
        const now = Date.now();
        room.voiceSignals = room.voiceSignals.filter((s) => now - s.ts < 15000).slice(-50);
        room.voiceSignals.push({
          id: crypto.randomBytes(4).toString('hex'),
          fromId: player.id,
          toId: String(payload?.toId || ''),
          kind: String(payload?.kind || ''),
          data: payload?.data || null,
          ts: now
        });
      } else if (action === 'send_throwable') {
        const toId = String(payload?.toPlayerId || '');
        const emoji = String(payload?.emoji || '🥧').slice(0, 8);
        const targetP = room.players.find((p) => p.id === toId && p.id !== player.id);
        if (targetP) {
          room.lastThrow = {
            id: crypto.randomBytes(5).toString('hex'),
            fromId: player.id,
            fromName: player.name,
            toId: targetP.id,
            toName: targetP.name,
            emoji
          };
        }
      } else if (action === 'send_chips') {
        const toId = String(payload?.toPlayerId || '');
        const amt = Math.max(1, Math.floor(Number(payload?.amount) || 0));
        const targetP = room.players.find((p) => p.id === toId && p.id !== player.id);
        if (targetP && player.balance >= amt) {
          player.balance -= amt;
          targetP.balance += amt;
          room.lastGift = {
            id: crypto.randomBytes(5).toString('hex'),
            fromId: player.id,
            fromName: player.name,
            toId: targetP.id,
            toName: targetP.name,
            amount: amt
          };
          addRoomChat(room, 'Crupier', `🎁 ${player.name} ha enviado ${amt} € a ${targetP.name}.`, true);
        }
      } else if (action === 'leave_room') {
        syncPlayerToProfile(player);
        const stillExists = removePlayerFromRoom(room, player);
        if (stillExists) broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      } else if (action === 'poker_start') {
        startPokerHand(room);
      } else if (action === 'poker_act') {
        handlePokerMove(room, player, payload);
      } else if (action === 'roulette_bet' && !room.roulette.spinning) {
        const { spotId, label, numbers, amount } = payload || {};
        const stake = Math.min(player.balance, Math.max(1, Math.floor(Number(amount) || 0)));
        if (stake > 0 && spotId && Array.isArray(numbers)) {
          player.balance -= stake;
          if (!player.rouletteBets[spotId]) {
            player.rouletteBets[spotId] = { id: spotId, label, numbers, amount: 0 };
          }
          player.rouletteBets[spotId].amount += stake;
        }
      } else if (action === 'roulette_unbet' && !room.roulette.spinning) {
        const { spotId, amount } = payload || {};
        const bet = player.rouletteBets[spotId];
        if (bet && bet.amount > 0) {
          const refund = Math.min(bet.amount, Math.max(1, Math.floor(Number(amount) || 0)));
          bet.amount -= refund;
          player.balance += refund;
          if (bet.amount <= 0) delete player.rouletteBets[spotId];
        }
      } else if (action === 'roulette_clear' && !room.roulette.spinning) {
        let refund = 0;
        Object.values(player.rouletteBets).forEach((b) => { refund += b.amount; });
        player.balance += refund;
        player.rouletteBets = {};
      } else if (action === 'roulette_spin') {
        // En multijugador solo gira el crupier automáticamente cada 20 segundos
      } else if (room.mode === 'blackjack') {
        const bj = room.blackjack;
        const bjBuildShoe = () => {
          const suits = [
            { symbol: '♠', color: 'black', cls: 'suit-spades' },
            { symbol: '♥', color: 'red', cls: 'suit-hearts' },
            { symbol: '♦', color: 'red', cls: 'suit-diamonds' },
            { symbol: '♣', color: 'black', cls: 'suit-clubs' }
          ];
          const ranks = [
            { label: 'A', val: 11 }, { label: '2', val: 2 }, { label: '3', val: 3 },
            { label: '4', val: 4 }, { label: '5', val: 5 }, { label: '6', val: 6 },
            { label: '7', val: 7 }, { label: '8', val: 8 }, { label: '9', val: 9 },
            { label: '10', val: 10 }, { label: 'J', val: 10 }, { label: 'Q', val: 10 },
            { label: 'K', val: 10 }
          ];
          const d = [];
          for (let s = 0; s < 4; s++) {
            for (const st of suits) {
              for (const rk of ranks) d.push({ label: rk.label, val: rk.val, suit: st.symbol, color: st.color, cls: st.cls });
            }
          }
          for (let i = d.length - 1; i > 0; i--) {
            const j = crypto.randomInt(i + 1);
            const tmp = d[i]; d[i] = d[j]; d[j] = tmp;
          }
          return d;
        };
        const bjDraw = () => {
          if (!bj.shoe || bj.shoe.length < 20) bj.shoe = bjBuildShoe();
          return bj.shoe.pop();
        };
        const bjScore = (cards) => {
          let tot = 0; let aces = 0;
          for (const c of cards) { tot += c.val; if (c.label === 'A') aces++; }
          while (tot > 21 && aces > 0) { tot -= 10; aces--; }
          return tot;
        };
        const bjFinishRound = () => {
          while (bjScore(bj.dealerCards) < 17) bj.dealerCards.push(bjDraw());
          const dScore = bjScore(bj.dealerCards);
          const dNatural = bj.dealerCards.length === 2 && dScore === 21;
          const summaries = [];
          room.players.forEach((p) => {
            if (!p.bjCards || p.bjCards.length === 0) return;
            const sc = bjScore(p.bjCards);
            const pNat = p.bjCards.length === 2 && sc === 21;
            const bet = p.bjBet || 0;
            let ret = 0;
            if (sc > 21) {
              p.bjResult = `Te pasaste (${sc})`;
            } else if (pNat && !dNatural) {
              ret = Math.round(bet * 2.5);
              p.bjResult = `¡Blackjack 3:2! +${ret} €`;
            } else if (dNatural && !pNat) {
              p.bjResult = 'Crupier tiene Blackjack';
            } else if (dScore > 21 || sc > dScore) {
              ret = bet * 2;
              p.bjResult = `¡Ganas ${ret} €! (${sc} vs ${dScore})`;
            } else if (sc === dScore) {
              ret = bet;
              p.bjResult = `Empate (${sc})`;
            } else {
              p.bjResult = `Crupier gana (${dScore} vs ${sc})`;
            }
            if (ret > 0) {
              creditPlayerPayout(p, ret, bet, p.autoVaultPoker !== false);
              summaries.push(`${p.name}: +${ret} €`);
            }
            syncPlayerToProfile(p);
          });
          bj.stage = 'done';
          bj.statusMsg = summaries.length > 0 ? `Ronda cerrada • ${summaries.join(' • ')}` : `Crupier sacó ${dScore}. Hagan sus apuestas.`;
          bj.dealerSpeech = dScore > 21 ? `¡Me pasé con ${dScore}! Pagando premios.` : `Me planto en ${dScore}. ¡Siguiente ronda!`;
        };
        const bjAdvance = () => {
          let next = bj.turnIdx;
          while (next < room.players.length && (room.players[next].bjDone || !room.players[next].bjCards || room.players[next].bjCards.length === 0)) {
            next++;
          }
          if (next >= room.players.length) {
            bjFinishRound();
          } else {
            bj.turnIdx = next;
            bj.statusMsg = `Turno de ${room.players[next].name} (${bjScore(room.players[next].bjCards)} pts).`;
          }
        };

        if (action === 'bj_bet' && (bj.stage === 'betting' || bj.stage === 'done')) {
          const amt = Math.max(10, Math.min(player.balance || 10, Math.floor(Number(body.amount) || 100)));
          player.bjBet = amt;
          bj.statusMsg = `${player.name} fija apuesta de ${amt} €.`;
        } else if (action === 'bj_deal' && (bj.stage === 'betting' || bj.stage === 'done')) {
          let dealtCount = 0;
          bj.dealerCards = [bjDraw(), bjDraw()];
          room.players.forEach((p) => {
            const stake = Math.min(p.balance, Math.max(10, p.bjBet || 100));
            if (p.balance >= 10) {
              p.balance -= stake;
              p.bjBet = stake;
              p.bjCards = [bjDraw(), bjDraw()];
              const sc = bjScore(p.bjCards);
              p.bjDone = sc >= 21;
              p.bjDoubled = false;
              p.bjResult = sc === 21 ? '¡Blackjack 21!' : '';
              dealtCount++;
            } else {
              p.bjCards = [];
              p.bjDone = true;
              p.bjResult = 'Sin saldo';
            }
          });
          if (dealtCount > 0) {
            bj.roundNum++;
            bj.stage = 'playing';
            bj.turnIdx = 0;
            bj.dealerSpeech = 'Repartiendo cartas a toda la mesa... ¡Suerte!';
            bjAdvance();
          } else {
            bj.dealerCards = [];
            bj.statusMsg = 'Ningún jugador tiene saldo suficiente (mín. 10 €).';
          }
        } else if (action === 'bj_hit' && bj.stage === 'playing' && room.players[bj.turnIdx] && room.players[bj.turnIdx].id === player.id && !player.bjDone) {
          player.bjCards.push(bjDraw());
          const sc = bjScore(player.bjCards);
          bj.dealerSpeech = `Carta para ${player.name}...`;
          if (sc >= 21) {
            player.bjDone = true;
            bjAdvance();
          } else {
            bj.statusMsg = `Turno de ${player.name} (${sc} pts).`;
          }
        } else if (action === 'bj_stand' && bj.stage === 'playing' && room.players[bj.turnIdx] && room.players[bj.turnIdx].id === player.id && !player.bjDone) {
          player.bjDone = true;
          bj.dealerSpeech = `${player.name} se planta.`;
          bjAdvance();
        } else if (action === 'bj_double' && bj.stage === 'playing' && room.players[bj.turnIdx] && room.players[bj.turnIdx].id === player.id && !player.bjDone && player.bjCards.length === 2 && player.balance >= player.bjBet) {
          player.balance -= player.bjBet;
          player.bjBet *= 2;
          player.bjDoubled = true;
          player.bjCards.push(bjDraw());
          player.bjDone = true;
          bj.dealerSpeech = `¡${player.name} dobla apuesta!`;
          bjAdvance();
        }
      }

      // ==================== ACCIONES LIAR'S BAR MULTIJUGADOR ====================
      if (room.mode === 'liarsbar' && room.liarsbar) {
        const lb = room.liarsbar;
        const buildLbDeck = () => {
          const deck = [];
          for (let i = 0; i < 6; i++) deck.push({ id: `A${i}`, rank: 'A' });
          for (let i = 0; i < 6; i++) deck.push({ id: `K${i}`, rank: 'K' });
          for (let i = 0; i < 6; i++) deck.push({ id: `Q${i}`, rank: 'Q' });
          deck.push({ id: 'J0', rank: 'J' }, { id: 'J1', rank: 'J' });
          for (let i = deck.length - 1; i > 0; i--) {
            const j = crypto.randomInt(i + 1);
            const tmp = deck[i];
            deck[i] = deck[j];
            deck[j] = tmp;
          }
          return deck;
        };
        const lbStartRound = () => {
          const alive = room.players.filter((p) => p.lbAlive !== false);
          if (alive.length <= 1) {
            const w = alive[0] || room.players[0];
            lb.stage = 'finished';
            lb.winnerId = w ? w.id : null;
            if (w && lb.pot > 0) {
              w.balance += lb.pot;
              syncPlayerToProfile(w);
            }
            lb.statusMsg = `${w ? w.name : 'Ganador'} sobrevive y se lleva ${lb.pot} €!`;
            broadcastRoom(room);
            return;
          }
          lb.roundNum++;
          lb.stage = 'playing';
          lb.tableRank = ['A', 'K', 'Q'][crypto.randomInt(3)];
          lb.lastPlay = null;
          lb.revealedCards = [];
          lb.rouletteEvent = null;
          const deck = buildLbDeck();
          room.players.forEach((p) => {
            p.lbHand = p.lbAlive !== false ? deck.splice(0, 5) : [];
            p.lbAction = p.lbAlive !== false ? '' : 'ELIMINADO';
          });
          lb.turnIdx = Math.max(0, room.players.findIndex((p) => p.lbAlive !== false));
          const starter = room.players[lb.turnIdx];
          lb.statusMsg = `Ronda ${lb.roundNum} • Objetivo: ${lb.tableRank}. Empieza ${starter ? starter.name : 'Jugador'}.`;
        };
        const lbTriggerLiar = (accuserIdx) => {
          if (!lb.lastPlay) return;
          lb.stage = 'reveal';
          const accuser = room.players[accuserIdx];
          const target = room.players[lb.lastPlay.playerIdx];
          lb.revealedCards = lb.lastPlay.cards.slice();
          const hasLie = lb.revealedCards.some((c) => c.rank !== lb.tableRank && c.rank !== 'J');
          const victimIdx = hasLie ? lb.lastPlay.playerIdx : accuserIdx;
          const victim = room.players[victimIdx];
          accuser.lbAction = '¡MENTIROSO!';
          lb.statusMsg = hasLie
            ? `MENTIRA DETECTADA. ${target.name} coge el revólver...`
            : `ACUSACIÓN FALLIDA. ${accuser.name} coge el revólver...`;
          broadcastRoom(room);

          setTimeout(() => {
            if (!rooms.has(room.code)) return;
            lb.stage = 'roulette';
            lb.turnIdx = victimIdx;
            victim.lbChambersUsed = (victim.lbChambersUsed || 0) + 1;
            const dead = victim.lbChambersUsed >= (victim.lbBulletAt || 1);
            lb.rouletteEvent = {
              id: crypto.randomBytes(4).toString('hex'),
              victimIdx,
              victimId: victim.id,
              victimName: victim.name,
              dead
            };
            lb.statusMsg = `${victim.name} coge el revólver y gira el tambor...`;
            broadcastRoom(room);

            setTimeout(() => {
              if (!rooms.has(room.code)) return;
              if (dead) {
                victim.lbAlive = false;
                victim.lbAction = 'ELIMINADO';
                lb.statusMsg = `DISPARO FATAL. ${victim.name} ha muerto en la mesa.`;
              } else {
                victim.lbAction = `*Clic* (${victim.lbChambersUsed}/6)`;
                lb.statusMsg = `*Clic* en vacío... ${victim.name} sobrevive.`;
              }
              broadcastRoom(room);

              setTimeout(() => {
                if (!rooms.has(room.code)) return;
                lbStartRound();
                broadcastRoom(room);
              }, 1600);
            }, 1250);
          }, 1750);
        };

        if (action === 'lb_start' && (lb.stage === 'idle' || lb.stage === 'finished')) {
          if (room.players.length < 2) {
            lb.statusMsg = 'Necesitas al menos 2 jugadores en la sala para empezar.';
          } else {
            const stake = Math.max(500, Math.round(Number(payload?.buyIn) || 5000));
            const allHave = room.players.every((p) => p.balance >= stake);
            if (!allHave) {
              lb.statusMsg = `Todos los jugadores necesitan al menos ${stake} € para esta entrada.`;
            } else {
              lb.buyIn = stake;
              lb.pot = stake * room.players.length;
              lb.roundNum = 0;
              lb.winnerId = null;
              room.players.forEach((p) => {
                p.balance -= stake;
                syncPlayerToProfile(p);
                p.lbAlive = true;
                p.lbChambersUsed = 0;
                p.lbBulletAt = 1 + crypto.randomInt(6);
                p.lbAction = '';
              });
              lbStartRound();
            }
          }
        } else if (action === 'lb_play' && lb.stage === 'playing' && room.players[lb.turnIdx]?.id === player.id) {
          const wantedIds = Array.isArray(payload?.cardIds) ? payload.cardIds.slice(0, 3) : [];
          const hand = Array.isArray(player.lbHand) ? player.lbHand : [];
          const played = hand.filter((c) => wantedIds.includes(c.id));
          if (played.length >= 1) {
            const playedSet = new Set(played.map((c) => c.id));
            player.lbHand = hand.filter((c) => !playedSet.has(c.id));
            player.lbAction = `Echó ${played.length} ("${lb.tableRank}")`;
            lb.lastPlay = { playerIdx: lb.turnIdx, cards: played, claimedCount: played.length };
            lb.statusMsg = `${player.name} echó ${played.length} carta${played.length > 1 ? 's' : ''} ("${lb.tableRank}").`;

            let nextIdx = -1;
            for (let step = 1; step <= room.players.length; step++) {
              const cand = (lb.turnIdx + step) % room.players.length;
              if (room.players[cand].lbAlive !== false && (room.players[cand].lbHand || []).length > 0) {
                nextIdx = cand;
                break;
              }
            }
            if (nextIdx === -1 || nextIdx === lb.turnIdx) {
              let challenger = lb.turnIdx;
              for (let step = 1; step < room.players.length; step++) {
                const cand = (lb.turnIdx + step) % room.players.length;
                if (room.players[cand].lbAlive !== false) {
                  challenger = cand;
                  break;
                }
              }
              lbTriggerLiar(challenger);
              return sendJson(res, 200, { ok: true, state: sanitizeRoomForPlayer(room, player.id) });
            } else {
              lb.turnIdx = nextIdx;
            }
          }
        } else if (action === 'lb_liar' && lb.stage === 'playing' && room.players[lb.turnIdx]?.id === player.id && lb.lastPlay && lb.lastPlay.playerIdx !== lb.turnIdx) {
          lbTriggerLiar(lb.turnIdx);
          return sendJson(res, 200, { ok: true, state: sanitizeRoomForPlayer(room, player.id) });
        }
      }

      broadcastRoom(room);
      return sendJson(res, 200, { ok: true, state: sanitizeRoomForPlayer(room, player.id) });
    } catch (e) {
      return sendJson(res, 400, { error: 'Error ejecutando acción' });
    }
  }

  // Archivos estáticos
  let reqPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT, reqPath);
  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  });
});

server.listen(PORT, () => {
  console.log(`Casino Perro Sánchez Multijugador activo en http://127.0.0.1:${PORT}/`);
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const pk = room.poker;
    if (!pk) continue;
    let changed = false;
    if (pk.stage !== 'idle' && pk.stage !== 'showdown' && pk.turnDeadline > 0 && now >= pk.turnDeadline) {
      pk.turnDeadline = 0;
      const tp = room.players[pk.turnIdx];
      if (tp && pokerCanAct(tp)) {
        const toCallT = Math.max(0, pk.currentBet - tp.bet);
        handlePokerMove(room, tp, { move: toCallT === 0 ? 'call' : 'fold' });
        changed = true;
      }
    }
    if (pk.stage === 'showdown' && pk.autoDealAt > 0 && now >= pk.autoDealAt) {
      pk.autoDealAt = 0;
      startPokerHand(room);
      changed = true;
    }
    if (changed) {
      room.players.forEach(syncPlayerToProfile);
      broadcastRoom(room);
    }
  }
}, 500);
