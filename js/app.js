(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const {
    STORAGE_KEY,
    EUROPEAN_SEQUENCE,
    DEFAULT_BALANCE,
    BONUS_AMOUNT,
    BONUS_COOLDOWN_MS,
    MAX_BONUS_CLAIMS,
    getNumberColor,
    getNumberColorLabel,
    formatEuro,
    cryptoRandomInt
  } = App.Constants;

  const PROFILE_STORAGE_KEY = 'casino_royale_profile_v1';
  const AUTH_STORAGE_KEY = 'casino_royale_auth_v1';
  const LOCAL_ACCOUNTS_KEY = 'casino_royale_local_accounts_v1';

  function loadLocalAccounts() {
    try {
      const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveLocalAccountRecord(username, password, stateObj) {
    if (!username) return;
    try {
      const all = loadLocalAccounts();
      const key = String(username).trim().toLowerCase();
      const prev = all[key] || {};
      all[key] = {
        username: String(username).trim(),
        password: password !== null && password !== undefined ? String(password) : (prev.password || ''),
        displayName: (stateObj && stateObj.playerName) || prev.displayName || String(username).trim(),
        avatarImg: (stateObj && typeof stateObj.playerAvatarImg === 'string') ? stateObj.playerAvatarImg : (prev.avatarImg || ''),
        balance: stateObj && stateObj.balance !== undefined ? Math.max(0, Math.floor(Number(stateObj.balance) || 0)) : (prev.balance ?? 20000),
        vault: stateObj && stateObj.vault !== undefined ? Math.max(0, Math.floor(Number(stateObj.vault) || 0)) : (prev.vault ?? 0),
        bonusClaimsUsed: stateObj && stateObj.bonusClaimsUsed !== undefined ? Number(stateObj.bonusClaimsUsed) || 0 : (prev.bonusClaimsUsed || 0),
        bonusClaimDate: (stateObj && stateObj.bonusClaimDate) || prev.bonusClaimDate || '',
        lastBonusClaimAt: stateObj && stateObj.lastBonusClaimAt !== undefined ? Number(stateObj.lastBonusClaimAt) || 0 : (prev.lastBonusClaimAt || 0),
        autoVaultPoker: stateObj && typeof stateObj.autoVaultPoker === 'boolean' ? stateObj.autoVaultPoker : (prev.autoVaultPoker !== false),
        autoVaultRoulette: stateObj && typeof stateObj.autoVaultRoulette === 'boolean' ? stateObj.autoVaultRoulette : (prev.autoVaultRoulette !== false)
      };
      localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  function loadAuthSession() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      const a = JSON.parse(raw);
      if (a && typeof a.username === 'string' && typeof a.token === 'string' && a.username && a.token) {
        return { username: a.username, token: a.token };
      }
    } catch (_) {}
    return null;
  }

  function saveAuthSession(auth) {
    try {
      if (!auth) localStorage.removeItem(AUTH_STORAGE_KEY);
      else localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ username: auth.username, token: auth.token }));
    } catch (_) {}
  }

  function loadBackupProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      return {
        name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 18) : '',
        avatarImg:
          typeof p.avatarImg === 'string' &&
          (p.avatarImg.startsWith('data:image/') || p.avatarImg.startsWith('preset:'))
            ? p.avatarImg.slice(0, 65000)
            : ''
      };
    } catch (_) {
      return null;
    }
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  function getTodayDateKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  class CasinoController {
    constructor() {
      this.state = this.loadState();
      this.selectedChip = 25;
      this.removeMode = false;
      this.undoStack = [];
      this.lastRoundBets = [];

      // Valores mostrados para animación suave de contadores
      this.displayNumbers = {
        balance: this.state.balance,
        vault: this.state.vault,
        lastWin: 0
      };
      this.counterTargets = { ...this.displayNumbers };
      this.counterRafs = {};

      this.cacheDOM();
      this.initModules();
      this.bindEvents();
      this.renderHistory();
      this.refreshHUD(true);
      this.updateControlsAvailability();
      this.startBonusTimer();
    }

    loadState() {
      const backupProfile = loadBackupProfile();
      try {
        const today = getTodayDateKey();
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const storedDate = typeof parsed.bonusClaimDate === 'string' ? parsed.bonusClaimDate : today;
          const isSameDay = storedDate === today;
          const savedName = typeof parsed.playerName === 'string' && parsed.playerName.trim() ? parsed.playerName.trim() : '';
          const savedAvatar =
            typeof parsed.playerAvatarImg === 'string' &&
            (parsed.playerAvatarImg.startsWith('data:image/') || parsed.playerAvatarImg.startsWith('preset:'))
              ? parsed.playerAvatarImg.slice(0, 65000)
              : '';
          return {
            balance: Math.max(0, Number(parsed.balance) || 0),
            vault: Math.max(0, Number(parsed.vault) || 0),
            history: Array.isArray(parsed.history) ? parsed.history.slice(0, 18) : [],
            soundEnabled: parsed.soundEnabled !== false,
            lastBonusClaimAt: Math.max(0, Number(parsed.lastBonusClaimAt) || 0),
            bonusClaimDate: today,
            bonusClaimsUsed: isSameDay
              ? Math.max(0, Math.min(MAX_BONUS_CLAIMS, Math.floor(Number(parsed.bonusClaimsUsed) || 0)))
              : 0,
            autoVaultRoulette: parsed.autoVaultRoulette !== false,
            autoVaultPoker: parsed.autoVaultPoker !== false,
            pendingRouletteBets: Array.isArray(parsed.pendingRouletteBets) ? parsed.pendingRouletteBets : [],
            pendingSpin: parsed.pendingSpin && typeof parsed.pendingSpin === 'object' ? parsed.pendingSpin : null,
            playerName: savedName || (backupProfile && backupProfile.name) || 'Jugador 1',
            playerAvatarImg: savedAvatar || (backupProfile && backupProfile.avatarImg) || '',
            updatedAt: Number(parsed.updatedAt) || 0
          };
        }
      } catch (_) {
        // Ignorar errores de almacenamiento privado
      }
      return {
        balance: DEFAULT_BALANCE,
        vault: 0,
        history: [],
        soundEnabled: true,
        lastBonusClaimAt: 0,
        bonusClaimDate: getTodayDateKey(),
        bonusClaimsUsed: 0,
        autoVaultRoulette: true,
        autoVaultPoker: true,
        pendingRouletteBets: [],
        pendingSpin: null,
        playerName: (backupProfile && backupProfile.name) || 'Jugador 1',
        playerAvatarImg: (backupProfile && backupProfile.avatarImg) || '',
        updatedAt: 0
      };
    }

    saveState() {
      try {
        localStorage.setItem(
          PROFILE_STORAGE_KEY,
          JSON.stringify({
            name: this.state.playerName || 'Jugador 1',
            avatarImg: this.state.playerAvatarImg || ''
          })
        );
      } catch (_) {}
      try {
        if (this.table && (!this.mp || !this.mp.isActive())) {
          this.state.pendingRouletteBets = this.table.snapshotBets();
        }
        this.state.updatedAt = Date.now();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (_) {
        // Ignorar errores de almacenamiento
      }
      if (this.auth && this.auth.username && this.auth.token) {
        saveLocalAccountRecord(this.auth.username, null, this.state);
        this.scheduleAccountSync();
      }
    }

    cacheDOM() {
      this.dom = {
        balance: document.getElementById('balance-value'),
        betTotal: document.getElementById('bet-total-value'),
        vault: document.getElementById('vault-value'),
        lastWin: document.getElementById('last-win-value'),
        historyStrip: document.getElementById('history-strip'),

        phaseBadge: document.getElementById('phase-badge'),
        wheelStatusText: document.getElementById('wheel-status-text'),
        croupierSpeechText: document.getElementById('croupier-speech-text'),

        resultBanner: document.getElementById('result-banner'),
        resultBadge: document.getElementById('result-number-badge'),
        resultMeta: document.getElementById('result-meta'),
        resultPayout: document.getElementById('result-payout'),

        btnSpin: document.getElementById('btn-spin'),
        btnSound: document.getElementById('btn-sound'),
        btnCashier: document.getElementById('btn-cashier'),
        btnClaimBonus: document.getElementById('btn-claim-bonus'),

        chipRack: document.getElementById('chip-rack'),
        customChipInput: document.getElementById('custom-chip-input'),
        btnSetCustomChip: document.getElementById('btn-set-custom-chip'),
        btnAllInChip: document.getElementById('btn-all-in-chip'),

        btnRemoveMode: document.getElementById('btn-remove-mode'),
        btnUndo: document.getElementById('btn-undo'),
        btnClear: document.getElementById('btn-clear'),
        btnRepeat: document.getElementById('btn-repeat'),
        btnDouble: document.getElementById('btn-double'),
        btnAutoVaultRoulette: document.getElementById('btn-autovault-roulette'),
        btnModalAutoVaultRoulette: document.getElementById('btn-modal-autovault-roulette'),
        btnModalAutoVaultPoker: document.getElementById('btn-modal-autovault-poker'),

        bettingTable: document.getElementById('betting-table'),
        betTooltip: document.getElementById('bet-tooltip'),

        // Modal Bóveda / Bonus
        cashierModal: document.getElementById('cashier-modal'),
        btnCloseCashier: document.getElementById('btn-close-cashier'),
        btnDoneCashier: document.getElementById('btn-done-cashier'),
        modalBalance: document.getElementById('modal-balance-value'),
        modalVault: document.getElementById('modal-vault-value'),
        modalBonusStatus: document.getElementById('modal-bonus-status'),
        btnModalClaimBonus: document.getElementById('btn-modal-claim-bonus'),
        cashierCustomInput: document.getElementById('cashier-custom-amount'),
        btnDepositCustom: document.getElementById('btn-deposit-custom'),
        btnDepositHalf: document.getElementById('btn-deposit-half'),
        btnDepositAll: document.getElementById('btn-deposit-all'),
        btnWithdrawCustom: document.getElementById('btn-withdraw-custom'),
        btnWithdrawAll: document.getElementById('btn-withdraw-all'),

        // Modal Temas (10x10)
        btnOpenThemes: document.getElementById('btn-open-themes'),
        themeModal: document.getElementById('theme-modal'),
        btnCloseThemes: document.getElementById('btn-close-themes'),
        btnDoneThemes: document.getElementById('btn-done-themes'),
        themeTableGrid: document.getElementById('theme-table-grid'),
        themeCardsGrid: document.getElementById('theme-cards-grid'),
        btnToggleFourColor: document.getElementById('btn-toggle-fourcolor'),

        viewRoulette: document.getElementById('view-roulette'),
        viewPoker: document.getElementById('view-poker'),
        viewBlackjack: document.getElementById('view-blackjack'),
        viewSlots: document.getElementById('view-slots'),
        viewLiarsBar: document.getElementById('view-liarsbar'),
        btnRouletteLightning: document.getElementById('btn-roulette-lightning'),
        rouletteCountdownHud: document.getElementById('roulette-countdown-hud'),
        rouletteCountdownText: document.getElementById('roulette-countdown-text'),
        rouletteCountdownFill: document.getElementById('roulette-countdown-fill'),
        mpPublicList: document.getElementById('mp-public-rooms-list'),
        btnMpRefreshPublic: document.getElementById('btn-mp-refresh-public'),
        profileVipBadge: document.getElementById('profile-vip-badge'),
        profileStatsGrid: document.getElementById('profile-stats-grid'),
        profileHistoryList: document.getElementById('profile-history-list'),
        btnMusic: document.getElementById('btn-music'),
        musicTrackSelect: document.getElementById('music-track-select'),
        musicFileInput: document.getElementById('music-file-input'),
        ytMiniPlayer: document.getElementById('yt-mini-player'),
        ytIframeHost: document.getElementById('yt-iframe-host'),
        btnYtStop: document.getElementById('btn-yt-stop'),
        ytMusicModal: document.getElementById('yt-music-modal'),
        btnCloseYtModal: document.getElementById('btn-close-yt-modal'),
        ytUrlInput: document.getElementById('yt-url-input'),
        ytModalError: document.getElementById('yt-modal-error'),
        btnYtPlay: document.getElementById('btn-yt-play'),
        rouletteHotCold: document.getElementById('roulette-hotcold'),

        // Ranking y Misiones
        btnOpenLb: document.getElementById('btn-open-leaderboard'),
        lbModal: document.getElementById('leaderboard-modal'),
        btnCloseLb: document.getElementById('btn-close-lb'),
        leaderboardList: document.getElementById('leaderboard-list'),
        missionsList: document.getElementById('missions-list'),

        // Perfil de jugador (Nombre y Foto)
        btnOpenProfile: document.getElementById('btn-open-profile'),
        hudProfileAvatar: document.getElementById('hud-profile-avatar'),
        hudProfileName: document.getElementById('hud-profile-name'),
        profileModal: document.getElementById('profile-modal'),
        btnCloseProfile: document.getElementById('btn-close-profile'),
        profilePreviewAvatar: document.getElementById('profile-preview-avatar'),
        profilePreviewName: document.getElementById('profile-preview-name'),
        profileNameInput: document.getElementById('profile-name-input'),
        profilePhotoFile: document.getElementById('profile-photo-file'),
        btnUploadPhoto: document.getElementById('btn-upload-photo'),
        btnClearPhoto: document.getElementById('btn-clear-photo'),
        btnSaveProfile: document.getElementById('btn-save-profile'),
        btnOpenAuth: document.getElementById('btn-open-auth'),
        profileAccountLabel: document.getElementById('profile-account-label'),

        // Cuenta (Registro e Inicio de sesión)
        authModal: document.getElementById('auth-modal'),
        btnCloseAuth: document.getElementById('btn-close-auth'),
        authLoggedBanner: document.getElementById('auth-logged-banner'),
        authActiveUser: document.getElementById('auth-active-user'),
        btnAuthLogout: document.getElementById('btn-auth-logout'),
        tabAuthLogin: document.getElementById('tab-auth-login'),
        tabAuthRegister: document.getElementById('tab-auth-register'),
        authUsernameInput: document.getElementById('auth-username-input'),
        authPasswordInput: document.getElementById('auth-password-input'),
        authDisplayNameWrap: document.getElementById('auth-displayname-wrap'),
        authDisplayNameInput: document.getElementById('auth-displayname-input'),
        authError: document.getElementById('auth-error'),
        btnAuthGuest: document.getElementById('btn-auth-guest'),
        btnAuthSubmit: document.getElementById('btn-auth-submit'),

        // Multijugador
        btnOpenMp: document.getElementById('btn-open-multiplayer'),
        mpModal: document.getElementById('multiplayer-modal'),
        btnCloseMp: document.getElementById('btn-close-mp'),
        mpPlayerName: document.getElementById('mp-player-name'),
        btnMpOpenProfile: document.getElementById('btn-mp-open-profile'),
        btnMpFourColor: document.getElementById('btn-mp-fourcolor'),
        btnMpCreate: document.getElementById('btn-mp-create'),
        mpJoinCode: document.getElementById('mp-join-code'),
        btnMpJoin: document.getElementById('btn-mp-join'),
        mpModalError: document.getElementById('mp-modal-error'),

        mpRoomBanner: document.getElementById('mp-room-banner'),
        mpRoomCodeBadge: document.getElementById('mp-room-code-badge'),
        mpRoomModeLabel: document.getElementById('mp-room-mode-label'),
        mpPlayersPills: document.getElementById('mp-players-pills'),
        btnMpCopyCode: document.getElementById('btn-mp-copy-code'),
        btnMpCopyLink: document.getElementById('btn-mp-copy-link'),
        btnMpVoice: document.getElementById('btn-mp-voice'),
        btnMpMute: document.getElementById('btn-mp-mute'),
        btnMpLeave: document.getElementById('btn-mp-leave'),
        onlineCountLabel: document.getElementById('online-count-label'),
        onlinePlayersList: document.getElementById('online-players-list')
      };
    }

    initModules() {
      App.Audio.setEnabled(this.state.soundEnabled);
      this.updateSoundButton();
      if (App.Themes) App.Themes.apply();
      this.renderThemeSwatches();
      this.updateProfileUI();
      this.updateMpFourColorButton();

      this.activeView = 'roulette';
      this.selectedMpMode = 'poker-1v1';
      this.lastRemoteSpinId = 0;

      this.wheel = new App.RouletteWheel();
      this.croupier = new App.LiveCroupier(this.dom.croupierSpeechText);
      this.stage = new App.LiveStage(
        document.getElementById('stage-canvas'),
        this.wheel,
        this.croupier
      );
      this.table = new App.BettingTable(this.dom.bettingTable, this.dom.betTooltip, {
        onInteract: (spot, button) => this.handleSpotInteraction(spot, button)
      });

      const sharedWallet = {
        getBalance: () => this.state.balance,
        getAutoVault: (game) => (game === 'poker' ? this.state.autoVaultPoker : this.state.autoVaultRoulette),
        toggleAutoVault: (game) => this.toggleAutoVault(game),
        getProfile: () => ({
          name: this.state.playerName || 'Jugador 1',
          avatarImg: this.state.playerAvatarImg || ''
        }),
        openProfile: () => this.openProfileModal(),
        checkLuckyDrop: () => this.triggerLuckyDropCheck(),
        onMissionProgress: (key, delta) => this.trackMission(key, delta),
        recordGameStat: (won, prize, staked, gameName) => this.recordGameStat(won, prize, staked, gameName),
        adjustBalance: (delta, lastWinAmount = null) => {
          this.state.balance = Math.max(0, Math.round(this.state.balance + delta));
          this.saveState();
          this.refreshHUD(false, lastWinAmount);
          this.updateControlsAvailability();
        },
        winWithAutoVault: (totalPayout, committedStake, game = 'poker') => {
          const useAuto = game === 'poker' ? this.state.autoVaultPoker : this.state.autoVaultRoulette;
          const stake = Math.max(0, Math.round(committedStake || 0));
          const payout = Math.max(0, Math.round(totalPayout || 0));
          const netProfit = Math.max(0, payout - stake);
          if (useAuto && netProfit > 0) {
            const toBalance = payout - netProfit;
            this.state.balance += toBalance;
            this.state.vault += netProfit;
            this.saveState();
            this.refreshHUD(false, payout);
            this.updateControlsAvailability();
            if (payout >= 10000) this.announceGlobalWin(payout, game === 'poker' ? 'una mano de Póker' : 'Ruleta');
            return { toBalance, toVault: netProfit };
          }
          this.state.balance += payout;
          this.saveState();
          this.refreshHUD(false, payout);
          this.updateControlsAvailability();
          if (payout >= 10000) this.announceGlobalWin(payout, game === 'poker' ? 'una mano de Póker' : 'Ruleta');
          return { toBalance: payout, toVault: 0 };
        }
      };

      this.poker = new App.PokerGame(this.dom.viewPoker, sharedWallet);
      this.blackjack = App.BlackjackGame ? new App.BlackjackGame(this.dom.viewBlackjack, sharedWallet) : null;
      this.slots = App.SlotsGame && this.dom.viewSlots ? new App.SlotsGame(this.dom.viewSlots, sharedWallet) : null;
      this.liarsbar = App.LiarsBarGame && this.dom.viewLiarsBar ? new App.LiarsBarGame(this.dom.viewLiarsBar, sharedWallet) : null;
      this.lightningEnabled = false;
      this.lightningMap = new Map();
      this.autoSpinSec = 20;
      this.clearLightningMarks();
      this.startAutoRouletteClock();

      this.mp = new App.MultiplayerClient({
        onState: (roomState) => this.handleRemoteRoomState(roomState),
        onLeave: () => this.handleLeaveRoomCleanup()
      });
      this.voice = App.VoiceChat ? new App.VoiceChat() : null;

      this.auth = loadAuthSession();
      this.authMode = 'login';
      this.syncTimer = null;

      this.restorePendingRouletteState();
      this.updateAutoVaultUI();
      this.updateAccountBadgeUI();
      if (this.dom.mpPlayerName && this.state.playerName) {
        this.dom.mpPlayerName.value = this.state.playerName;
      }
      this.initAccountSession();
      this.startOnlineHeartbeat();
      setInterval(() => this.triggerLuckyDropCheck(), 1000);

      // Si el enlace trae ?sala=CODIGO, pre-rellenar y abrir lobby
      try {
        const params = new URLSearchParams(global.location.search);
        const sala = params.get('sala');
        if (sala && this.dom.mpJoinCode) {
          this.dom.mpJoinCode.value = sala.toUpperCase();
          this.openMultiplayerModal();
        } else {
          this.mp.tryRestoreSession().then((restored) => {
            if (restored) {
              const v = restored.mode === 'roulette' ? 'roulette' : restored.mode === 'blackjack' ? 'blackjack' : restored.mode === 'liarsbar' ? 'liarsbar' : 'poker';
              this.switchView(v);
            }
          });
        }
      } catch (_) {}
    }

    bindEvents() {
      // Navegación entre Ruleta, Póker y Apuestas Deportivas
      document.querySelectorAll('.game-tab').forEach((tab) => {
        tab.addEventListener('click', () => this.switchView(tab.dataset.view));
      });

      // Reclamo de 1.000 € cada 5 minutos
      this.dom.btnClaimBonus.addEventListener('click', () => this.claimBonus());
      this.dom.btnModalClaimBonus.addEventListener('click', () => this.claimBonus());

      // Selección de fichas estándar
      this.dom.chipRack.querySelectorAll('.chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.value);
          this.setSelectedChip(val);
          this.setRemoveMode(false);
          this.highlightRackChip(btn);
        });
      });

      // Ficha personalizada
      this.dom.btnSetCustomChip.addEventListener('click', () => {
        const val = Math.floor(Number(this.dom.customChipInput.value));
        if (!Number.isFinite(val) || val <= 0) {
          this.croupier.setState('betting', 'Indica una cantidad válida mayor que 0 € para tu ficha.');
          return;
        }
        this.setSelectedChip(val);
        this.setRemoveMode(false);
        this.highlightRackChip(null);
        this.croupier.setState('betting', `Ficha libre fijada en ${formatEuro(val)}. Colócala donde quieras.`);
      });

      this.dom.customChipInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.dom.btnSetCustomChip.click();
      });

      // All-In como ficha
      this.dom.btnAllInChip.addEventListener('click', () => {
        if (this.state.balance <= 0) {
          this.croupier.setState('betting', 'Saldo en 0 €. Recupera fichas, usa el Cajero o reclama tus 1.000 €.');
          return;
        }
        this.setSelectedChip(this.state.balance);
        this.setRemoveMode(false);
        this.highlightRackChip(null);
        this.dom.customChipInput.value = String(this.state.balance);
        this.croupier.setState('betting', `All-In listo (${formatEuro(this.state.balance)}). Elige tu casilla.`);
      });

      // Acciones de mesa y recuperación de fichas
      this.dom.btnRemoveMode.addEventListener('click', () => {
        this.setRemoveMode(!this.removeMode);
      });

      this.dom.btnUndo.addEventListener('click', () => this.undoLastAction());
      this.dom.btnClear.addEventListener('click', () => this.clearAllBets());
      this.dom.btnRepeat.addEventListener('click', () => this.repeatLastBets());
      this.dom.btnDouble.addEventListener('click', () => this.doubleCurrentBets());

      // Pedir tirada al crupier
      this.dom.btnSpin.addEventListener('click', () => this.requestSpin());

      // Sonido
      this.dom.btnSound.addEventListener('click', () => {
        this.state.soundEnabled = !this.state.soundEnabled;
        App.Audio.setEnabled(this.state.soundEnabled);
        this.updateSoundButton();
        this.saveState();
      });

      // Bóveda y reclamo limitado
      this.dom.btnCashier.addEventListener('click', () => this.openCashier());
      if (this.dom.btnOpenLb && this.dom.lbModal) {
        this.dom.btnOpenLb.addEventListener('click', () => this.openLeaderboardModal());
        this.dom.btnCloseLb.addEventListener('click', () => this.closeLeaderboardModal());
        this.dom.lbModal.addEventListener('click', (e) => {
          if (e.target === this.dom.lbModal) this.closeLeaderboardModal();
        });
      }
      document.querySelectorAll('.racetrack-btn').forEach((btn) => {
        btn.addEventListener('click', () => this.betRacetrackSector(btn.dataset.sector));
      });
      this.dom.btnCloseCashier.addEventListener('click', () => this.closeCashier());
      this.dom.btnDoneCashier.addEventListener('click', () => this.closeCashier());
      this.dom.cashierModal.addEventListener('click', (e) => {
        if (e.target === this.dom.cashierModal) this.closeCashier();
      });

      if (this.dom.btnDepositCustom) {
        this.dom.btnDepositCustom.addEventListener('click', () => {
          const val = Math.floor(Number(this.dom.cashierCustomInput.value));
          if (val > 0) {
            this.moveToVault(Math.min(val, this.state.balance));
            this.dom.cashierCustomInput.value = '';
          }
        });
      }

      this.dom.btnDepositHalf.addEventListener('click', () => {
        const amt = Math.floor(this.state.balance / 2);
        if (amt > 0) this.moveToVault(amt);
      });

      this.dom.btnDepositAll.addEventListener('click', () => {
        if (this.state.balance > 0) this.moveToVault(this.state.balance);
      });

      this.dom.btnWithdrawCustom.addEventListener('click', () => {
        const val = Math.floor(Number(this.dom.cashierCustomInput.value));
        if (val > 0) {
          this.withdrawFromVault(Math.min(val, this.state.vault));
          this.dom.cashierCustomInput.value = '';
        }
      });

      this.dom.btnWithdrawAll.addEventListener('click', () => {
        if (this.state.vault > 0) this.withdrawFromVault(this.state.vault);
      });

      if (this.dom.btnAutoVaultRoulette) {
        this.dom.btnAutoVaultRoulette.addEventListener('click', () => this.toggleAutoVault('roulette'));
      }
      if (this.dom.btnModalAutoVaultRoulette) {
        this.dom.btnModalAutoVaultRoulette.addEventListener('click', () => this.toggleAutoVault('roulette'));
      }
      if (this.dom.btnModalAutoVaultPoker) {
        this.dom.btnModalAutoVaultPoker.addEventListener('click', () => {
          this.toggleAutoVault('poker');
          if (this.poker) this.poker.render();
        });
      }

      global.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY && e.newValue && (!this.mp || !this.mp.isActive()) && !this.wheel.isBusy()) {
          const fresh = this.loadState();
          if ((fresh.updatedAt || 0) < (this.state.updatedAt || 0)) return;
          this.state.balance = fresh.balance;
          this.state.vault = fresh.vault;
          this.state.bonusClaimsUsed = fresh.bonusClaimsUsed;
          this.state.lastBonusClaimAt = fresh.lastBonusClaimAt;
          this.state.autoVaultRoulette = fresh.autoVaultRoulette;
          this.state.autoVaultPoker = fresh.autoVaultPoker;
          this.state.playerName = fresh.playerName || 'Jugador 1';
          this.state.playerAvatarImg = fresh.playerAvatarImg || '';
          this.state.updatedAt = fresh.updatedAt || 0;
          this.refreshHUD(true);
          this.updateBonusUI();
          this.updateAutoVaultUI();
          this.updateProfileUI();
        }
      });

      // Perfil de jugador (Nombre y Foto)
      this.draftAvatarImg = this.state.playerAvatarImg || '';
      if (this.dom.btnOpenProfile && this.dom.profileModal) {
        this.dom.btnOpenProfile.addEventListener('click', () => this.openProfileModal());
        this.dom.btnCloseProfile.addEventListener('click', () => this.closeProfileModal());
        this.dom.profileModal.addEventListener('click', (e) => {
          if (e.target === this.dom.profileModal) this.closeProfileModal();
        });
        if (this.dom.profileNameInput) {
          this.dom.profileNameInput.addEventListener('input', () => this.renderProfilePreview());
          this.dom.profileNameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              this.saveProfileModal();
            }
          });
        }
        if (this.dom.btnUploadPhoto && this.dom.profilePhotoFile) {
          this.dom.btnUploadPhoto.addEventListener('click', () => this.dom.profilePhotoFile.click());
          this.dom.profilePhotoFile.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
              const compressed = await this.compressAvatarFile(file);
              if (compressed) {
                this.draftAvatarImg = compressed;
                this.renderProfilePreview();
                App.Audio.playChipPlace();
              }
            } catch (_) {
              // Ignorar archivos inválidos
            }
            e.target.value = '';
          });
        }
        if (this.dom.btnClearPhoto) {
          this.dom.btnClearPhoto.addEventListener('click', () => {
            this.draftAvatarImg = '';
            this.renderProfilePreview();
            App.Audio.playChipRemove();
          });
        }
        this.dom.profileModal.querySelectorAll('.profile-preset-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const emoji = btn.dataset.preset || '';
            if (!emoji) return;
            this.draftAvatarImg = `preset:${emoji}`;
            this.renderProfilePreview();
            App.Audio.playChipPlace();
          });
        });
        if (this.dom.btnSaveProfile) {
          this.dom.btnSaveProfile.addEventListener('click', () => this.saveProfileModal());
        }
        if (this.dom.btnOpenAuth) {
          this.dom.btnOpenAuth.addEventListener('click', () => {
            this.closeProfileModal();
            this.openAuthModal();
          });
        }
      }

      // Modal Cuenta (Registro / Login)
      if (this.dom.authModal) {
        this.dom.btnCloseAuth.addEventListener('click', () => this.closeAuthModal());
        this.dom.btnAuthGuest.addEventListener('click', () => this.closeAuthModal());
        this.dom.authModal.addEventListener('click', (e) => {
          if (e.target === this.dom.authModal) this.closeAuthModal();
        });
        this.dom.tabAuthLogin.addEventListener('click', () => this.setAuthMode('login'));
        this.dom.tabAuthRegister.addEventListener('click', () => this.setAuthMode('register'));
        this.dom.btnAuthSubmit.addEventListener('click', () => this.submitAuthForm());
        this.dom.btnAuthLogout.addEventListener('click', () => this.logoutAccount());
        [this.dom.authUsernameInput, this.dom.authPasswordInput, this.dom.authDisplayNameInput].forEach((inp) => {
          if (!inp) return;
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              this.submitAuthForm();
            }
          });
        });
      }

      // Selector global de 10 mesas y 10 estilos de cartas
      if (this.dom.btnOpenThemes && this.dom.themeModal) {
        this.dom.btnOpenThemes.addEventListener('click', () => this.openThemeModal());
        this.dom.btnCloseThemes.addEventListener('click', () => this.closeThemeModal());
        this.dom.btnDoneThemes.addEventListener('click', () => this.closeThemeModal());
        this.dom.themeModal.addEventListener('click', (e) => {
          if (e.target === this.dom.themeModal) this.closeThemeModal();
        });
        if (this.dom.btnToggleFourColor) {
          this.dom.btnToggleFourColor.addEventListener('click', () => {
            if (App.Themes) App.Themes.toggleFourColorDeck();
            const enabled = App.Themes ? App.Themes.fourColorDeck !== false : true;
            App.Audio.playChipPlace();
            this.renderThemeSwatches();
            this.updateMpFourColorButton();
            if (this.mp && this.mp.isActive()) {
              this.mp.sendAction('set_four_color', { fourColorDeck: enabled });
            }
            if (this.poker) this.poker.render();
          });
        }
      }

      global.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (!this.dom.cashierModal.classList.contains('hidden')) this.closeCashier();
          if (this.dom.mpModal && !this.dom.mpModal.classList.contains('hidden')) this.closeMultiplayerModal();
          if (this.dom.themeModal && !this.dom.themeModal.classList.contains('hidden')) this.closeThemeModal();
          if (this.dom.profileModal && !this.dom.profileModal.classList.contains('hidden')) this.closeProfileModal();
          if (this.dom.authModal && !this.dom.authModal.classList.contains('hidden')) this.closeAuthModal();
        }
      });

      // Eventos del lobby multijugador
      if (this.dom.musicTrackSelect && App.Audio && App.Audio.setMusicTrack) {
        this.dom.musicTrackSelect.addEventListener('change', (e) => {
          if (e.target.value === 'youtube_url') {
            this.openYtMusicModal();
            return;
          }
          if (e.target.value === 'custom_file' && this.dom.musicFileInput) {
            this.dom.musicFileInput.click();
            return;
          }
          this.stopYouTubeMusic();
          const on = App.Audio.setMusicTrack(e.target.value);
          if (this.dom.btnMusic) {
            this.dom.btnMusic.classList.toggle('music-on', on);
            this.dom.btnMusic.title = `Música ambiental: ${on ? 'SÍ' : 'NO'}`;
          }
        });
      }
      if (this.dom.btnCloseYtModal) {
        this.dom.btnCloseYtModal.addEventListener('click', () => this.closeYtMusicModal());
      }
      if (this.dom.ytMusicModal) {
        this.dom.ytMusicModal.addEventListener('click', (e) => {
          if (e.target === this.dom.ytMusicModal) this.closeYtMusicModal();
        });
      }
      if (this.dom.btnYtPlay) {
        this.dom.btnYtPlay.addEventListener('click', () => this.playYouTubeFromInput());
      }
      if (this.dom.btnYtStop) {
        this.dom.btnYtStop.addEventListener('click', () => this.stopYouTubeMusic());
      }
      if (this.dom.musicFileInput && App.Audio && App.Audio.playCustomAudioFile) {
        this.dom.musicFileInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          this.stopYouTubeMusic();
          const on = App.Audio.playCustomAudioFile(file);
          if (this.dom.btnMusic) {
            this.dom.btnMusic.classList.toggle('music-on', on);
            this.dom.btnMusic.title = `Reproduciendo: ${file.name}`;
          }
        });
      }
      if (this.dom.btnMusic && App.Audio && App.Audio.toggleMusic) {
        this.dom.btnMusic.addEventListener('click', () => {
          const on = App.Audio.toggleMusic();
          this.dom.btnMusic.classList.toggle('music-on', on);
          this.dom.btnMusic.title = `Música ambiental: ${on ? 'SÍ' : 'NO'}`;
          if (this.dom.musicTrackSelect) {
            this.dom.musicTrackSelect.value = on ? (App.Audio.musicTrack || 'lounge') : 'off';
          }
        });
      }
      if (this.dom.btnRouletteLightning) {
        this.dom.btnRouletteLightning.addEventListener('click', () => {
          this.lightningEnabled = !this.lightningEnabled;
          this.dom.btnRouletteLightning.classList.toggle('autovault-on', this.lightningEnabled);
          this.dom.btnRouletteLightning.textContent = `⚡ Relámpago: ${this.lightningEnabled ? 'SÍ' : 'NO'}`;
          if (!this.lightningEnabled) this.clearLightningMarks();
          App.Audio.playChipPlace();
        });
      }
      if (this.dom.btnMpRefreshPublic) {
        this.dom.btnMpRefreshPublic.addEventListener('click', () => this.loadPublicRooms());
      }
      if (this.dom.btnOpenMp) {
        this.dom.btnOpenMp.addEventListener('click', () => this.openMultiplayerModal());
        this.dom.btnCloseMp.addEventListener('click', () => this.closeMultiplayerModal());
        this.dom.mpModal.addEventListener('click', (e) => {
          if (e.target === this.dom.mpModal) this.closeMultiplayerModal();
        });

        this.dom.mpModal.querySelectorAll('.mp-mode-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.dom.mpModal.querySelectorAll('.mp-mode-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            this.selectedMpMode = btn.dataset.mode || 'poker-1v1';
          });
        });

        if (this.dom.btnMpOpenProfile) {
          this.dom.btnMpOpenProfile.addEventListener('click', () => this.openProfileModal());
        }

        if (this.dom.btnMpFourColor) {
          this.dom.btnMpFourColor.addEventListener('click', () => {
            if (App.Themes) App.Themes.toggleFourColorDeck();
            const enabled = App.Themes ? App.Themes.fourColorDeck !== false : true;
            App.Audio.playChipPlace();
            this.updateMpFourColorButton();
            this.renderThemeSwatches();
            if (this.mp && this.mp.isActive()) {
              this.mp.sendAction('set_four_color', { fourColorDeck: enabled });
            }
            if (this.poker) this.poker.render();
          });
        }

        this.dom.btnMpCreate.addEventListener('click', async () => {
          this.setMpError('');
          try {
            const name = (this.dom.mpPlayerName.value || 'Jugador 1').trim().slice(0, 18) || 'Jugador 1';
            this.state.playerName = name;
            this.saveState();
            this.updateProfileUI();
            const meta = {
              vault: this.state.vault,
              bonusClaimsUsed: this.state.bonusClaimsUsed,
              bonusClaimDate: this.state.bonusClaimDate,
              lastBonusClaimAt: this.state.lastBonusClaimAt,
              autoVaultPoker: this.state.autoVaultPoker,
              autoVaultRoulette: this.state.autoVaultRoulette,
              avatarImg: this.state.playerAvatarImg || '',
              fourColorDeck: App.Themes ? App.Themes.fourColorDeck !== false : true,
              accountUsername: this.auth ? this.auth.username : '',
              accountToken: this.auth ? this.auth.token : ''
            };
            const roomState = await this.mp.createRoom(this.selectedMpMode, name, this.state.balance, meta);
            this.closeMultiplayerModal();
            if (this.pendingInviteTarget) {
              const target = this.pendingInviteTarget;
              this.pendingInviteTarget = null;
              this.sendRoomInvite(target.sid, target.name, roomState.code, roomState.mode);
            }
            const v = roomState.mode === 'roulette' ? 'roulette' : roomState.mode === 'blackjack' ? 'blackjack' : roomState.mode === 'liarsbar' ? 'liarsbar' : 'poker';
            this.switchView(v);
          } catch (err) {
            this.setMpError(err.message);
          }
        });

        this.dom.btnMpJoin.addEventListener('click', async () => {
          this.setMpError('');
          try {
            const name = (this.dom.mpPlayerName.value || 'Invitado').trim().slice(0, 18) || 'Invitado';
            this.state.playerName = name;
            this.saveState();
            this.updateProfileUI();
            const code = (this.dom.mpJoinCode.value || '').trim().toUpperCase();
            if (!code) {
              this.setMpError('Introduce un código de sala válido.');
              return;
            }
            const meta = {
              vault: this.state.vault,
              bonusClaimsUsed: this.state.bonusClaimsUsed,
              bonusClaimDate: this.state.bonusClaimDate,
              lastBonusClaimAt: this.state.lastBonusClaimAt,
              autoVaultPoker: this.state.autoVaultPoker,
              autoVaultRoulette: this.state.autoVaultRoulette,
              avatarImg: this.state.playerAvatarImg || '',
              accountUsername: this.auth ? this.auth.username : '',
              accountToken: this.auth ? this.auth.token : ''
            };
            const roomState = await this.mp.joinRoom(code, name, this.state.balance, meta);
            this.closeMultiplayerModal();
            const v = roomState.mode === 'roulette' ? 'roulette' : roomState.mode === 'blackjack' ? 'blackjack' : roomState.mode === 'liarsbar' ? 'liarsbar' : 'poker';
            this.switchView(v);
          } catch (err) {
            this.setMpError(err.message);
          }
        });

        this.dom.btnMpCopyCode.addEventListener('click', () => {
          if (!this.mp.session) return;
          this.copyTextWithFeedback(this.mp.session.code, this.dom.btnMpCopyCode, '✓ Código copiado');
        });

        this.dom.btnMpCopyLink.addEventListener('click', () => {
          if (!this.mp.session) return;
          const url = `${global.location.origin}/?sala=${this.mp.session.code}`;
          this.copyTextWithFeedback(url, this.dom.btnMpCopyLink, '✓ Enlace copiado');
        });

        if (this.dom.btnMpVoice) {
          this.dom.btnMpVoice.addEventListener('click', async () => {
            if (!this.voice && App.VoiceChat) this.voice = new App.VoiceChat();
            if (!this.voice) {
              this.showGlobalWinBanner({ name: 'Voz', amount: 0, game: 'Recarga con Ctrl+F5 (falta js/multiplayer.js).', isJoin: true });
              return;
            }
            try {
              const on = await this.voice.toggleVoice(this.mp);
              this.dom.btnMpVoice.classList.toggle('autovault-on', on);
              this.dom.btnMpVoice.textContent = on ? '🎙️ Voz: ON' : '🎙️ Voz: OFF';
              if (this.dom.btnMpMute) {
                this.dom.btnMpMute.classList.toggle('hidden', !on);
                this.dom.btnMpMute.textContent = '🔇 Silenciar';
              }
            } catch (err) {
              this.showGlobalWinBanner({ name: 'Micrófono', amount: 0, game: err.message || 'Permiso de micrófono denegado o no disponible.', isJoin: true });
            }
          });
        }
        if (this.dom.btnMpMute) {
          this.dom.btnMpMute.addEventListener('click', () => {
            if (!this.voice) return;
            const muted = this.voice.toggleMute();
            this.dom.btnMpMute.textContent = muted ? '🔊 Reactivar micro' : '🔇 Silenciar';
          });
        }
        this.dom.btnMpLeave.addEventListener('click', () => {
          this.mp.leaveRoom();
        });
      }
    }

    openMultiplayerModal() {
      this.setMpError('');
      if (this.dom.mpPlayerName) {
        this.dom.mpPlayerName.value = this.state.playerName || 'Jugador 1';
      }
      this.updateMpFourColorButton();
      if (this.dom.mpModal) this.dom.mpModal.classList.remove('hidden');
      this.loadPublicRooms();
    }

    async loadPublicRooms() {
      const box = this.dom.mpPublicList;
      if (!box) return;
      box.textContent = 'Buscando salas abiertas...';
      try {
        const res = await fetch('/api/rooms/public', { cache: 'no-store' });
        if (!res.ok) throw new Error('err');
        const data = await res.json();
        const list = Array.isArray(data.rooms) ? data.rooms : [];
        if (list.length === 0) {
          box.innerHTML = '<span class="mp-public-empty">No hay salas públicas abiertas ahora. ¡Crea una!</span>';
          return;
        }
        box.innerHTML = list.map((r) => {
          const safeHost = String(r.hostName || 'Anfitrión').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const lbl = this.mp ? this.mp.getModeLabel(r.mode) : r.mode;
          const fullTag = r.isFull ? ' • LLENA' : '';
          return `
            <div class="mp-public-item">
              <div>
                <strong>${lbl}</strong>
                <small>Anfitrión: ${safeHost} • ${r.players}/${r.maxPlayers}${fullTag} • Código: <code>${r.code}</code></small>
              </div>
              <div style="display:flex;gap:6px;flex-shrink:0;">
                <button class="btn btn-subtle" data-public-watch="${r.code}" data-watch-label="${lbl}" type="button" title="Ver esta partida en directo">👁️ Ver</button>
                <button class="btn btn-gold" data-public-join="${r.code}" type="button" ${r.isFull ? 'disabled' : ''}>${r.isFull ? 'Llena' : 'Entrar'}</button>
              </div>
            </div>
          `;
        }).join('');
        box.querySelectorAll('[data-public-watch]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.openSpectatorModal(btn.dataset.publicWatch, btn.dataset.watchLabel || 'Partida en directo');
          });
        });
        box.querySelectorAll('[data-public-join]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (this.dom.mpJoinCode) this.dom.mpJoinCode.value = btn.dataset.publicJoin;
            if (this.dom.btnMpJoin) this.dom.btnMpJoin.click();
          });
        });
      } catch (_) {
        box.innerHTML = '<span class="mp-public-empty">Conecta al servidor para ver salas abiertas.</span>';
      }
    }

    openSpectatorModal(code, modeLabel) {
      if (!code) return;
      const old = document.getElementById('spectator-live-modal');
      if (old) {
        if (old._timer) clearInterval(old._timer);
        old.remove();
      }
      const modal = document.createElement('div');
      modal.id = 'spectator-live-modal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:560px;width:94vw;">
          <div class="modal-header">
            <div>
              <h2>👁️ En directo • ${String(modeLabel || 'Sala').replace(/</g, '&lt;')} (${code})</h2>
              <p class="modal-subtitle">Modo espectador — las cartas ocultas siguen privadas</p>
            </div>
            <button id="btn-close-spectator" class="btn btn-icon-only" type="button" aria-label="Cerrar">✕</button>
          </div>
          <div id="spectator-live-body" class="modal-section" style="min-height:140px;font-size:13px;">
            Conectando con la partida...
          </div>
          <div class="modal-footer">
            <button id="btn-spectator-done" class="btn btn-subtle" type="button">Cerrar vista</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const closeModal = () => {
        if (modal._timer) clearInterval(modal._timer);
        modal.remove();
      };
      modal.querySelector('#btn-close-spectator').addEventListener('click', closeModal);
      modal.querySelector('#btn-spectator-done').addEventListener('click', closeModal);
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

      const bodyEl = modal.querySelector('#spectator-live-body');
      const esc = (s) => String(s || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const renderCard = (c) => {
        if (!c || c === 'BACK') return '<span style="display:inline-block;padding:4px 7px;border-radius:6px;background:#1e293b;border:1px solid #475569;margin-right:4px;">🂠</span>';
        const suit = c.suit === 'hearts' ? '♥' : c.suit === 'diamonds' ? '♦' : c.suit === 'clubs' ? '♣' : '♠';
        const isRed = c.suit === 'hearts' || c.suit === 'diamonds';
        return `<span style="display:inline-block;padding:4px 8px;border-radius:6px;background:#f8fafc;color:${isRed ? '#dc2626' : '#0f172a'};font-weight:800;margin-right:4px;">${esc(c.rank || c.val)}${suit}</span>`;
      };

      const poll = async () => {
        try {
          const res = await fetch(`/api/rooms/spectate?code=${encodeURIComponent(code)}`, { cache: 'no-store' });
          if (!res.ok) {
            bodyEl.innerHTML = '<p style="color:#f87171;">La sala ya se cerró o no está disponible.</p>';
            return;
          }
          const data = await res.json();
          const st = data.state;
          if (!st) return;
          let extraHtml = '';
          if (st.mode === 'roulette' && st.roulette) {
            const r = st.roulette;
            const totalShared = Object.values(r.sharedBets || {}).reduce((a, b) => a + (Number(b) || 0), 0);
            const hist = (r.history || []).slice(0, 10).map((n) => `<span style="display:inline-block;min-width:24px;text-align:center;padding:2px 5px;border-radius:999px;background:#1e293b;font-weight:700;margin-right:3px;">${n}</span>`).join('');
            extraHtml = `
              <div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);margin-bottom:10px;">
                <div><strong>Estado:</strong> ${r.spinning ? '🎡 Girando ruleta...' : `⏱ Próxima tirada en ${r.nextSpinSecondsLeft || 0}s`} • <strong>Apuestas mesa:</strong> ${formatEuro(totalShared)}</div>
                <div style="margin-top:6px;font-size:12px;color:#cbd5e1;">${esc(r.statusMsg || '')}</div>
                ${hist ? `<div style="margin-top:8px;">Últimos: ${hist}</div>` : ''}
              </div>
            `;
          } else if (st.poker) {
            const pk = st.poker;
            const board = (pk.community || []).map(renderCard).join('') || '<span style="color:#94a3b8;">Pre-Flop (sin cartas aún)</span>';
            extraHtml = `
              <div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);margin-bottom:10px;">
                <div><strong>Fase:</strong> ${esc(pk.stage || '')} • <strong>Bote:</strong> <span class="gold">${formatEuro(pk.pot || 0)}</span></div>
                <div style="margin-top:8px;">Mesa: ${board}</div>
                <div style="margin-top:6px;font-size:12px;color:#cbd5e1;">${esc(pk.statusMsg || '')}</div>
              </div>
            `;
          } else if (st.blackjack) {
            const bj = st.blackjack;
            const dCards = (bj.dealerCards || []).map(renderCard).join('') || '<span style="color:#94a3b8;">Esperando apuestas</span>';
            extraHtml = `
              <div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);margin-bottom:10px;">
                <div><strong>Fase:</strong> ${esc(bj.stage || '')}</div>
                <div style="margin-top:8px;">Crupier: ${dCards}</div>
                <div style="margin-top:6px;font-size:12px;color:#cbd5e1;">${esc(bj.statusMsg || '')}</div>
              </div>
            `;
          }

          const playersHtml = (st.players || []).map((p) => {
            const bet = st.mode === 'roulette' ? (p.rouletteTotalBet || 0) : (st.mode === 'blackjack' ? (p.bjBet || 0) : (p.bet || 0));
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;border-radius:8px;background:rgba(30,41,59,0.65);margin-bottom:6px;">
                <div><strong>${esc(p.name)}</strong> ${p.lastAction ? `<small style="color:#94a3b8;">• ${esc(p.lastAction)}</small>` : ''}</div>
                <div style="font-size:12px;">Saldo: <strong class="gold">${formatEuro(p.balance || 0)}</strong>${bet > 0 ? ` • Apuesta: <strong>${formatEuro(bet)}</strong>` : ''}</div>
              </div>
            `;
          }).join('');

          bodyEl.innerHTML = `${extraHtml}<div style="margin-bottom:6px;font-weight:700;color:#f5d77f;">Jugadores (${(st.players || []).length}/${st.maxPlayers})</div>${playersHtml}`;
        } catch (_) {
          bodyEl.innerHTML = '<p style="color:#f87171;">No se pudo actualizar la vista en directo.</p>';
        }
      };

      poll();
      modal._timer = setInterval(poll, 1500);
    }

    buildLiveSnapshot() {
      const view = this.activeView || 'roulette';
      const snap = {
        view,
        balance: Math.round(Number(this.state.balance) || 0),
        updatedAt: Date.now()
      };
      if (view === 'poker' && this.poker) {
        const pk = this.poker;
        snap.mode = pk.soloMode || 'cash';
        snap.stage = pk.stage || 'idle';
        snap.pot = Math.round(Number(pk.pot) || 0);
        snap.bigBlind = Math.round(Number(pk.bigBlind) || 0);
        snap.smallBlind = Math.round(Number(pk.smallBlind) || 0);
        snap.statusMsg = String(pk.statusMsg || '').slice(0, 120);
        snap.isTourney = Boolean(pk.isTournamentMode && pk.isTournamentMode());
        snap.tourneyBuyIn = snap.isTourney ? (pk.selectedBuyIn || 0) : 0;
        snap.community = Array.isArray(pk.community) ? pk.community.slice(0, 5) : [];
        snap.players = Array.isArray(pk.players) ? pk.players.map((p) => ({
          name: p.isHuman ? (this.state.playerName || 'Jugador') : p.name,
          stack: p.isHuman && !snap.isTourney ? snap.balance : Math.round(Number(p.virtualStack) || 0),
          bet: Math.round(Number(p.bet) || 0),
          lastAction: p.lastAction || '',
          folded: Boolean(p.folded)
        })) : [];
      } else if (view === 'roulette') {
        snap.bet = this.table ? Math.round(this.table.getTotalBet()) : 0;
        snap.history = Array.isArray(this.state.history) ? this.state.history.slice(0, 10) : [];
      } else if (view === 'blackjack' && this.blackjack) {
        snap.bet = Math.round(Number(this.blackjack.bet) || 0);
        snap.stage = this.blackjack.phase || '';
      } else if (view === 'slots' && this.slots) {
        snap.bet = Math.round(Number(this.slots.bet) || 0);
        snap.freeSpins = Math.round(Number(this.slots.freeSpins) || 0);
      }
      return snap;
    }

    openLivePlayerSpectator(playerName) {
      if (!playerName) return;
      const old = document.getElementById('spectator-live-modal');
      if (old) {
        if (old._timer) clearInterval(old._timer);
        old.remove();
      }
      const esc = (s) => String(s || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const modal = document.createElement('div');
      modal.id = 'spectator-live-modal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:560px;width:94vw;">
          <div class="modal-header">
            <div>
              <h2>👁️ Viendo en directo a ${esc(playerName)}</h2>
              <p class="modal-subtitle">Actualización automática en tiempo real</p>
            </div>
            <button id="btn-close-spectator" class="btn btn-icon-only" type="button" aria-label="Cerrar">✕</button>
          </div>
          <div id="spectator-live-body" class="modal-section" style="min-height:140px;font-size:13px;">
            Conectando...
          </div>
          <div class="modal-footer">
            <button id="btn-spectator-done" class="btn btn-subtle" type="button">Cerrar vista</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const closeModal = () => {
        if (modal._timer) clearInterval(modal._timer);
        modal.remove();
      };
      modal.querySelector('#btn-close-spectator').addEventListener('click', closeModal);
      modal.querySelector('#btn-spectator-done').addEventListener('click', closeModal);
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

      const bodyEl = modal.querySelector('#spectator-live-body');
      const renderCard = (c) => {
        if (!c || c === 'BACK') return '<span style="display:inline-block;padding:4px 7px;border-radius:6px;background:#1e293b;border:1px solid #475569;margin-right:4px;">🂠</span>';
        const suit = c.suit === 'hearts' ? '♥' : c.suit === 'diamonds' ? '♦' : c.suit === 'clubs' ? '♣' : '♠';
        const isRed = c.suit === 'hearts' || c.suit === 'diamonds';
        return `<span style="display:inline-block;padding:4px 8px;border-radius:6px;background:#f8fafc;color:${isRed ? '#dc2626' : '#0f172a'};font-weight:800;margin-right:4px;">${esc(c.rank || c.val)}${suit}</span>`;
      };

      const poll = async () => {
        try {
          const res = await fetch(`/api/live/watch?name=${encodeURIComponent(playerName)}`, { cache: 'no-store' });
          if (!res.ok) {
            bodyEl.innerHTML = '<p style="color:#f87171;">Este jugador se ha desconectado.</p>';
            return;
          }
          const data = await res.json();
          const st = data.liveState;
          if (!st) {
            bodyEl.innerHTML = `<p><strong>${esc(playerName)}</strong> está conectado, esperando su primera jugada...</p>`;
            return;
          }
          if (data.roomCode) {
            closeModal();
            this.openSpectatorModal(data.roomCode, `Sala de ${playerName}`);
            return;
          }
          let html = `<div style="margin-bottom:8px;">Saldo actual: <strong class="gold">${formatEuro(st.balance || 0)}</strong></div>`;
          if (st.view === 'poker') {
            const modeLabel = st.mode === 'sng' ? `Sit & Go (${formatEuro(st.tourneyBuyIn || 0)})`
              : st.mode === 'mtt' ? `Torneo MTT (${formatEuro(st.tourneyBuyIn || 0)})`
              : `Póker Cash (${formatEuro(st.smallBlind || 0)} / ${formatEuro(st.bigBlind || 0)})`;
            const board = (st.community || []).map(renderCard).join('') || '<span style="color:#94a3b8;">Pre-Flop</span>';
            html += `
              <div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);margin-bottom:10px;">
                <div><strong>${modeLabel}</strong> • Fase: <strong>${esc(st.stage || '')}</strong> • Bote: <strong class="gold">${formatEuro(st.pot || 0)}</strong></div>
                <div style="margin-top:8px;">Mesa: ${board}</div>
                <div style="margin-top:6px;font-size:12px;color:#cbd5e1;">${esc(st.statusMsg || '')}</div>
              </div>
            `;
            const rows = (st.players || []).map((p) => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;border-radius:8px;background:rgba(30,41,59,0.65);margin-bottom:5px;${p.folded ? 'opacity:0.5;' : ''}">
                <div><strong>${esc(p.name)}</strong> ${p.lastAction ? `<small style="color:#94a3b8;">• ${esc(p.lastAction)}</small>` : ''}</div>
                <div style="font-size:12px;"><strong class="gold">${formatEuro(p.stack || 0)}</strong>${p.bet > 0 ? ` • Apuesta: ${formatEuro(p.bet)}` : ''}</div>
              </div>
            `).join('');
            html += rows;
          } else if (st.view === 'roulette') {
            const hist = (st.history || []).map((n) => `<span style="display:inline-block;min-width:24px;text-align:center;padding:2px 5px;border-radius:999px;background:#1e293b;font-weight:700;margin-right:3px;">${n}</span>`).join('');
            html += `<div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);">
              <div>🎡 <strong>Jugando Ruleta En Vivo</strong> • Apuesta en mesa: <strong class="gold">${formatEuro(st.bet || 0)}</strong></div>
              ${hist ? `<div style="margin-top:8px;">Últimos números: ${hist}</div>` : ''}
            </div>`;
          } else if (st.view === 'blackjack') {
            html += `<div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);">
              <div>🂡 <strong>Jugando Blackjack 21</strong> • Fase: <strong>${esc(st.stage || '')}</strong> • Apuesta: <strong class="gold">${formatEuro(st.bet || 0)}</strong></div>
            </div>`;
          } else {
            html += `<div style="padding:10px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(245,215,127,0.25);">
              <div>🎰 <strong>Jugando Slots VIP</strong> • Apuesta: <strong class="gold">${formatEuro(st.bet || 0)}</strong>${st.freeSpins > 0 ? ` • Tiradas gratis: ${st.freeSpins}` : ''}</div>
            </div>`;
          }
          bodyEl.innerHTML = html;
        } catch (_) {
          bodyEl.innerHTML = '<p style="color:#f87171;">No se pudo actualizar la retransmisión.</p>';
        }
      };

      poll();
      modal._timer = setInterval(poll, 1500);
    }

    closeMultiplayerModal() {
      if (this.dom.mpModal) this.dom.mpModal.classList.add('hidden');
    }

    setMpError(msg) {
      if (!this.dom.mpModalError) return;
      if (!msg) {
        this.dom.mpModalError.classList.add('hidden');
        this.dom.mpModalError.textContent = '';
      } else {
        this.dom.mpModalError.textContent = msg;
        this.dom.mpModalError.classList.remove('hidden');
      }
    }

    copyTextWithFeedback(text, btn, doneLabel) {
      const orig = btn.textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      btn.textContent = doneLabel;
      setTimeout(() => {
        btn.textContent = orig;
      }, 1600);
    }

    handleLeaveRoomCleanup() {
      this.lastRemoteSpinId = 0;
      this.lastRemoteRoomCode = null;
      if (this.voice) this.voice.stop(null);
      if (this.dom.btnMpVoice) {
        this.dom.btnMpVoice.classList.remove('autovault-on');
        this.dom.btnMpVoice.textContent = '🎙️ Voz: OFF';
      }
      if (this.dom.btnMpMute) this.dom.btnMpMute.classList.add('hidden');
      if (this.dom.btnSpin) this.dom.btnSpin.classList.remove('hidden');
      if (this.dom.mpRoomBanner) this.dom.mpRoomBanner.classList.add('hidden');
      this.poker.setRemoteRoom(null, null);
      if (this.blackjack && this.blackjack.setRemoteRoom) this.blackjack.setRemoteRoom(null, null);
      if (this.liarsbar && this.liarsbar.setRemoteRoom) this.liarsbar.setRemoteRoom(null, null);
      this.croupier.setState('betting', 'Has vuelto al modo individual. ¡Coloca tus fichas!');
    }

    handleRemoteRoomState(roomState) {
      if (!roomState) return;
      if (this.voice) this.voice.handleRoomState(roomState, this.mp);
      const isNewRoomJoin = this.lastRemoteRoomCode !== roomState.code;
      this.lastRemoteRoomCode = roomState.code;
      if (isNewRoomJoin && roomState.mode === 'roulette' && !this.wheel.isBusy()) {
        this.table.clearAll();
        this.undoStack = [];
      }
      const you = roomState.players.find((p) => p.id === roomState.youId);
      if (you) {
        const prevTotal = this.state.balance + this.state.vault;
        this.state.balance = you.balance;
        if (typeof roomState.youVault === 'number') this.state.vault = roomState.youVault;
        if (typeof roomState.youBonusClaimsUsed === 'number') this.state.bonusClaimsUsed = roomState.youBonusClaimsUsed;
        if (typeof roomState.youBonusClaimDate === 'string') this.state.bonusClaimDate = roomState.youBonusClaimDate;
        if (typeof roomState.youLastBonusClaimAt === 'number') this.state.lastBonusClaimAt = roomState.youLastBonusClaimAt;
        if (typeof roomState.youAutoVaultPoker === 'boolean') this.state.autoVaultPoker = roomState.youAutoVaultPoker;
        if (typeof roomState.youAutoVaultRoulette === 'boolean') this.state.autoVaultRoulette = roomState.youAutoVaultRoulette;

        if (roomState.mode === 'roulette' && !roomState.roulette.spinning && this.table.getTotalBet() === 0 && you.rouletteBets) {
          Object.values(you.rouletteBets).forEach((b) => {
            if (b && b.amount > 0 && this.table.spots.has(b.id)) {
              this.table.addChip(b.id, b.amount);
            }
          });
        }

        const gained = this.state.balance + this.state.vault - prevTotal;
        this.saveState();
        this.refreshHUD(false, gained > 0 && gained !== BONUS_AMOUNT ? gained : null);
        this.updateBonusUI();
        this.updateAutoVaultUI();
      }

      if (typeof roomState.fourColorDeck === 'boolean' && App.Themes && App.Themes.fourColorDeck !== roomState.fourColorDeck) {
        App.Themes.setFourColorDeck(roomState.fourColorDeck);
        this.renderThemeSwatches();
        this.updateMpFourColorButton();
      }

      // Actualizar banner de sala activa
      if (this.dom.mpRoomBanner) {
        this.dom.mpRoomBanner.classList.remove('hidden');
        this.dom.mpRoomCodeBadge.textContent = roomState.code;
        this.dom.mpRoomModeLabel.textContent = `${this.mp.getModeLabel(roomState.mode)} (${roomState.players.length}/${roomState.maxPlayers})`;
        this.dom.mpPlayersPills.innerHTML = roomState.players
          .map((p) => {
            const isYou = p.id === roomState.youId;
            const teamCls = p.team ? `team-${p.team.toLowerCase()}` : '';
            const teamTxt = p.team ? (p.team === 'A' ? ' • Eq. Dorado' : ' • Eq. Esmeralda') : '';
            const betTxt = roomState.mode === 'roulette' && p.rouletteTotalBet > 0 ? ` (${formatEuro(p.rouletteTotalBet)})` : '';
            const safeName = String(p.name || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const avatarMini = `<span class="mp-pill-avatar">${this.renderAvatarMarkup(p.name, p.avatarImg || '', 'mp-pill-avatar-img', 'mp-pill-avatar-emoji')}</span>`;
            return `<span class="mp-player-chip ${isYou ? 'is-you' : ''} ${teamCls}">${avatarMini}<span>${safeName}${teamTxt}${betTxt}</span></span>`;
          })
          .join('');
      }

      if (['poker-1v1', 'poker-2v2', 'poker-5p', 'poker-sng'].includes(roomState.mode)) {
        if (this.blackjack && this.blackjack.setRemoteRoom) this.blackjack.setRemoteRoom(null, null);
        if (this.liarsbar && this.liarsbar.setRemoteRoom) this.liarsbar.setRemoteRoom(null, null);
        this.poker.setRemoteRoom(roomState, this.mp);
      } else if (roomState.mode === 'blackjack') {
        this.poker.setRemoteRoom(null, null);
        if (this.liarsbar && this.liarsbar.setRemoteRoom) this.liarsbar.setRemoteRoom(null, null);
        if (this.blackjack && this.blackjack.setRemoteRoom) this.blackjack.setRemoteRoom(roomState, this.mp);
      } else if (roomState.mode === 'liarsbar') {
        this.poker.setRemoteRoom(null, null);
        if (this.blackjack && this.blackjack.setRemoteRoom) this.blackjack.setRemoteRoom(null, null);
        if (this.liarsbar && this.liarsbar.setRemoteRoom) this.liarsbar.setRemoteRoom(roomState, this.mp);
      } else if (roomState.mode === 'roulette') {
        this.poker.setRemoteRoom(null, null);
        if (this.blackjack && this.blackjack.setRemoteRoom) this.blackjack.setRemoteRoom(null, null);
        if (this.liarsbar && this.liarsbar.setRemoteRoom) this.liarsbar.setRemoteRoom(null, null);
        if (this.dom.btnSpin) this.dom.btnSpin.classList.add('hidden');
        const rState = roomState.roulette;
        if (Array.isArray(rState.lightningNumbers) && rState.lightningNumbers.length > 0 && !this.wheel.isBusy()) {
          const sig = JSON.stringify(rState.lightningNumbers);
          if (this.lastRemoteLightningSig !== sig) {
            this.lastRemoteLightningSig = sig;
            this.applyLightningMap(rState.lightningNumbers);
          }
        }
        if (!this.wheel.isBusy() && rState.sharedBets && this.table.syncSharedBets) {
          this.table.syncSharedBets(rState.sharedBets);
          this.refreshHUD(true);
        }
        if (!this.wheel.isBusy() && typeof rState.nextSpinSecondsLeft === 'number' && rState.nextSpinSecondsLeft > 0) {
          this.remoteAutoSpinEnd = Date.now() + rState.nextSpinSecondsLeft * 1000;
          this.updateRouletteCountdownHUD(rState.nextSpinSecondsLeft);
          if (this.dom.wheelStatusText) {
            this.dom.wheelStatusText.textContent = `Próxima tirada en ${rState.nextSpinSecondsLeft}s • ¡Hagan sus apuestas!`;
          }
        }
        if (rState.statusMsg && !this.wheel.isBusy()) {
          this.croupier.setState('betting', rState.statusMsg);
        }
        if (rState.spinning && rState.spinId !== this.lastRemoteSpinId && !this.wheel.isBusy()) {
          this.lastRemoteSpinId = rState.spinId;
          const totalBet = this.table.getTotalBet();
          if (totalBet > 0) this.lastRoundBets = this.table.snapshotBets();
          this.dom.resultBanner.classList.add('hidden');
          this.table.clearWinningMark();
          App.Audio.playSpinLaunch();
          this.wheel.spin({
            forcedWinIdx: rState.winIdx,
            onPhaseChange: (phase) => this.handlePhaseChange(phase, totalBet),
            onSpinComplete: (winNumber) => this.handleSpinComplete(winNumber, totalBet, true)
          });
          this.updateControlsAvailability();
        }
      }
    }

    switchView(viewName) {
      if (!viewName) return;
      this.activeView = viewName;

      document.querySelectorAll('.game-tab').forEach((t) => {
        t.classList.toggle('active', t.dataset.view === viewName);
      });

      this.dom.viewRoulette.classList.toggle('hidden', viewName !== 'roulette');
      this.dom.viewPoker.classList.toggle('hidden', viewName !== 'poker');
      if (this.dom.viewBlackjack) this.dom.viewBlackjack.classList.toggle('hidden', viewName !== 'blackjack');
      if (this.dom.viewSlots) this.dom.viewSlots.classList.toggle('hidden', viewName !== 'slots');
      if (this.dom.viewLiarsBar) this.dom.viewLiarsBar.classList.toggle('hidden', viewName !== 'liarsbar');

      if (viewName === 'roulette') {
        this.table.repositionHotspots();
      } else if (viewName === 'poker' && this.poker) {
        const userStackEl = this.dom.viewPoker.querySelector('.user-seat .seat-stack');
        if (userStackEl) userStackEl.textContent = formatEuro(this.state.balance);
      } else if (viewName === 'blackjack' && this.blackjack) {
        this.blackjack.render();
      } else if (viewName === 'slots' && this.slots) {
        this.slots.render();
      } else if (viewName === 'liarsbar' && this.liarsbar) {
        if (this.liarsbar.scene3d) setTimeout(() => this.liarsbar.scene3d.resize(), 20);
        this.liarsbar.render();
        if (!this.ytManualActive && !this.ytAutoLiarsActive && this.state.soundEnabled) {
          this.playYouTubeVideoId('mvkcyB_lve0', true);
        }
      }
      if (viewName !== 'liarsbar' && this.ytAutoLiarsActive) {
        this.stopYouTubeMusic();
      }
    }

    getRemainingBonusMs() {
      if (!this.state.lastBonusClaimAt) return 0;
      const elapsed = Date.now() - this.state.lastBonusClaimAt;
      return Math.max(0, BONUS_COOLDOWN_MS - elapsed);
    }

    startBonusTimer() {
      this.updateBonusUI();
      setInterval(() => this.updateBonusUI(), 1000);
    }

    syncDailyBonusWindow() {
      const today = getTodayDateKey();
      if (this.state.bonusClaimDate !== today) {
        this.state.bonusClaimDate = today;
        this.state.bonusClaimsUsed = 0;
        this.saveState();
      }
    }

    updateBonusUI() {
      this.syncDailyBonusWindow();
      const rem = this.getRemainingBonusMs();
      const ready = rem <= 0;

      [this.dom.btnClaimBonus, this.dom.btnModalClaimBonus].forEach((btn) => {
        if (!btn) return;
        btn.classList.toggle('ready', ready);
        btn.classList.toggle('cooldown', !ready);
        btn.disabled = !ready;
        if (ready) {
          btn.textContent = `🎁 Reclamar ${formatEuro(BONUS_AMOUNT)}`;
          btn.title = `Reclama ${formatEuro(BONUS_AMOUNT)} gratis cada 5 minutos (ilimitado)`;
        } else {
          btn.textContent = `⏳ ${formatCountdown(rem)}`;
          btn.title = `Próximo reclamo de ${formatEuro(BONUS_AMOUNT)} disponible en ${formatCountdown(rem)}`;
        }
      });

      if (this.dom.modalBonusStatus) {
        if (ready) {
          this.dom.modalBonusStatus.textContent = `Disponible ahora: +${formatEuro(BONUS_AMOUNT)} (ilimitado cada 5 min)`;
        } else {
          this.dom.modalBonusStatus.textContent = `Siguiente reclamo de 5.000 € en ${formatCountdown(rem)}`;
        }
      }
    }

    claimBonus() {
      this.syncDailyBonusWindow();
      const rem = this.getRemainingBonusMs();
      if (rem > 0) {
        this.croupier.setState(
          'betting',
          `Podrás volver a reclamar ${formatEuro(BONUS_AMOUNT)} en ${formatCountdown(rem)}.`
        );
        return;
      }

      this.state.balance += BONUS_AMOUNT;
      this.state.bonusClaimsUsed = (this.state.bonusClaimsUsed || 0) + 1;
      this.state.lastBonusClaimAt = Date.now();
      if (this.mp && this.mp.isActive()) {
        this.mp.sendAction('claim_bonus');
      }
      App.Audio.playWin(false);
      this.croupier.setState(
        'win',
        `¡Has reclamado ${formatEuro(BONUS_AMOUNT)}! Podrás reclamar otros 5.000 € en 5 minutos.`
      );
      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
      this.updateBonusUI();
    }

    highlightRackChip(activeBtn) {
      this.dom.chipRack.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
      if (activeBtn) activeBtn.classList.add('active');
    }

    setSelectedChip(val) {
      this.selectedChip = Math.max(1, Math.floor(val));
    }

    setRemoveMode(enabled) {
      this.removeMode = Boolean(enabled);
      this.dom.btnRemoveMode.classList.toggle('active-toggle', this.removeMode);
      this.dom.btnRemoveMode.setAttribute('aria-pressed', String(this.removeMode));
    }

    handleSpotInteraction(spot, button) {
      if (this.wheel.isBusy()) {
        this.croupier.setState('locked', 'No va más: la bola ya está en juego. Espera al resultado.');
        return;
      }

      const wantsRemove = button === 'right' || this.removeMode;

      if (wantsRemove) {
        if (spot.amount <= 0) return;
        const recovered = this.table.removeTopChip(spot.id);
        if (recovered > 0) {
          this.state.balance += recovered;
          this.undoStack.push({ type: 'remove', spotId: spot.id, value: recovered });
          if (this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette') {
            this.mp.sendAction('roulette_unbet', { spotId: spot.id, amount: recovered });
          }
          App.Audio.playChipRemove();
          this.saveState();
          this.refreshHUD();
          this.updateControlsAvailability();
        }
        return;
      }

      if (this.state.balance <= 0) {
        const rem = this.getRemainingBonusMs();
        const extraMsg = rem <= 0
          ? '¡Puedes reclamar 5.000 € gratis arriba!'
          : `Próximo reclamo de 1.000 € en ${formatCountdown(rem)} o usa el Cajero.`;
        this.croupier.setState('betting', `Saldo en 0 €. ${extraMsg}`);
        return;
      }

      const stake = Math.min(this.selectedChip, this.state.balance);
      if (stake <= 0) return;

      this.state.balance -= stake;
      this.table.addChip(spot.id, stake);
      this.undoStack.push({ type: 'add', spotId: spot.id, value: stake });
      if (this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette') {
        this.mp.sendAction('roulette_bet', {
          spotId: spot.id,
          label: spot.label,
          numbers: spot.numbers,
          amount: stake
        });
      }
      App.Audio.playChipPlace();

      this.dom.resultBanner.classList.add('hidden');
      this.table.clearWinningMark();

      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
    }

    undoLastAction() {
      if (this.wheel.isBusy() || this.undoStack.length === 0) return;
      const last = this.undoStack.pop();

      const isRemoteRoulette = this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette';

      if (last.type === 'add') {
        const spot = this.table.spots.get(last.spotId);
        if (spot && spot.amount > 0) {
          const removed = this.table.removeTopChip(last.spotId);
          this.state.balance += removed;
          if (isRemoteRoulette && removed > 0) {
            this.mp.sendAction('roulette_unbet', { spotId: spot.id, amount: removed });
          }
          App.Audio.playChipRemove();
        }
      } else if (last.type === 'remove') {
        const spot = this.table.spots.get(last.spotId);
        if (spot && this.state.balance >= last.value) {
          this.state.balance -= last.value;
          this.table.addChip(last.spotId, last.value);
          if (isRemoteRoulette) {
            this.mp.sendAction('roulette_bet', {
              spotId: spot.id,
              label: spot.label,
              numbers: spot.numbers,
              amount: last.value
            });
          }
          App.Audio.playChipPlace();
        }
      }

      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
    }

    clearAllBets() {
      if (this.wheel.isBusy()) return;
      const refunded = this.table.clearAll();
      if (refunded > 0) {
        this.state.balance += refunded;
        this.undoStack = [];
        if (this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette') {
          this.mp.sendAction('roulette_clear');
        }
        App.Audio.playChipRemove();
        this.croupier.setState('betting', `Has recuperado ${formatEuro(refunded)} a tu saldo disponible.`);
        this.saveState();
        this.refreshHUD();
        this.updateControlsAvailability();
      }
    }

    repeatLastBets() {
      if (this.wheel.isBusy() || this.lastRoundBets.length === 0) return;

      const needed = this.lastRoundBets.reduce((sum, item) => sum + item.amount, 0);
      if (needed > this.state.balance) {
        this.croupier.setState('betting', 'Saldo insuficiente para repetir toda la jugada anterior.');
        return;
      }

      this.dom.resultBanner.classList.add('hidden');
      this.table.clearWinningMark();

      const isRemoteRoulette = this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette';
      this.lastRoundBets.forEach((item) => {
        const spot = this.table.spots.get(item.id);
        item.chips.forEach((chipVal) => {
          this.state.balance -= chipVal;
          this.table.addChip(item.id, chipVal);
          this.undoStack.push({ type: 'add', spotId: item.id, value: chipVal });
        });
        if (isRemoteRoulette && spot && item.amount > 0) {
          this.mp.sendAction('roulette_bet', {
            spotId: spot.id,
            label: spot.label,
            numbers: spot.numbers,
            amount: item.amount
          });
        }
      });

      App.Audio.playChipPlace();
      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
    }

    doubleCurrentBets() {
      if (this.wheel.isBusy()) return;
      const currentTotal = this.table.getTotalBet();
      if (currentTotal <= 0) return;

      if (currentTotal > this.state.balance) {
        this.croupier.setState('betting', 'No tienes suficiente saldo para doblar (×2).');
        return;
      }

      const isRemoteRoulette = this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette';
      const snapshot = this.table.snapshotBets();
      snapshot.forEach((item) => {
        const spot = this.table.spots.get(item.id);
        this.state.balance -= item.amount;
        this.table.addChip(item.id, item.amount);
        this.undoStack.push({ type: 'add', spotId: item.id, value: item.amount });
        if (isRemoteRoulette && spot && item.amount > 0) {
          this.mp.sendAction('roulette_bet', {
            spotId: spot.id,
            label: spot.label,
            numbers: spot.numbers,
            amount: item.amount
          });
        }
      });

      App.Audio.playChipPlace();
      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
    }

    restorePendingRouletteState() {
      const ps = this.state.pendingSpin;
      if (ps && Number.isInteger(ps.winningNumber)) {
        if (Array.isArray(ps.bets)) {
          ps.bets.forEach((item) => {
            if (Array.isArray(item.chips) && this.table.spots.has(item.id)) {
              item.chips.forEach((v) => this.table.addChip(item.id, v));
            }
          });
        }
        this.handleSpinComplete(ps.winningNumber, ps.totalBet || this.table.getTotalBet(), false);
        return;
      }

      if (Array.isArray(this.state.pendingRouletteBets) && this.state.pendingRouletteBets.length > 0) {
        this.state.pendingRouletteBets.forEach((item) => {
          if (Array.isArray(item.chips) && this.table.spots.has(item.id)) {
            item.chips.forEach((v) => {
              this.table.addChip(item.id, v);
              this.undoStack.push({ type: 'add', spotId: item.id, value: v });
            });
          }
        });
      }
    }

    toggleAutoVault(game) {
      if (game === 'poker') {
        this.state.autoVaultPoker = !this.state.autoVaultPoker;
      } else {
        this.state.autoVaultRoulette = !this.state.autoVaultRoulette;
      }
      if (this.mp && this.mp.isActive()) {
        if (this.mp.roomState) {
          this.mp.roomState.youAutoVaultPoker = this.state.autoVaultPoker;
          this.mp.roomState.youAutoVaultRoulette = this.state.autoVaultRoulette;
        }
        this.mp.sendAction('set_auto_vault', {
          autoVaultPoker: this.state.autoVaultPoker,
          autoVaultRoulette: this.state.autoVaultRoulette
        });
      }
      App.Audio.playChipPlace();
      this.saveState();
      this.updateAutoVaultUI();
    }

    updateAutoVaultUI() {
      const rOn = this.state.autoVaultRoulette !== false;
      const pOn = this.state.autoVaultPoker !== false;
      if (this.dom.btnAutoVaultRoulette) {
        this.dom.btnAutoVaultRoulette.classList.toggle('autovault-on', rOn);
        this.dom.btnAutoVaultRoulette.setAttribute('aria-pressed', String(rOn));
        this.dom.btnAutoVaultRoulette.textContent = `🏦 Auto-Bóveda: ${rOn ? 'SÍ' : 'NO'}`;
      }
      if (this.dom.btnModalAutoVaultRoulette) {
        this.dom.btnModalAutoVaultRoulette.classList.toggle('autovault-on', rOn);
        this.dom.btnModalAutoVaultRoulette.setAttribute('aria-pressed', String(rOn));
        this.dom.btnModalAutoVaultRoulette.textContent = `🎡 Auto-Bóveda Ruleta: ${rOn ? 'SÍ' : 'NO'}`;
      }
      if (this.dom.btnModalAutoVaultPoker) {
        this.dom.btnModalAutoVaultPoker.classList.toggle('autovault-on', pOn);
        this.dom.btnModalAutoVaultPoker.setAttribute('aria-pressed', String(pOn));
        this.dom.btnModalAutoVaultPoker.textContent = `🃏 Auto-Bóveda Póker: ${pOn ? 'SÍ' : 'NO'}`;
      }
    }

    requestSpin() {
      if (this.wheel.isBusy()) return;

      if (this.mp && this.mp.isActive() && this.mp.roomState?.mode === 'roulette') {
        return; // En multijugador solo gira el crupier automáticamente cada 20s
      }

      const betsSnapshot = this.table.snapshotBets();
      const totalBet = this.table.getTotalBet();
      if (totalBet > 0) {
        this.lastRoundBets = betsSnapshot;
      }

      const winIdx = cryptoRandomInt(EUROPEAN_SEQUENCE.length);
      const winningNumber = EUROPEAN_SEQUENCE[winIdx];
      this.state.pendingSpin = { winningNumber, bets: betsSnapshot, totalBet };
      this.saveState();

      this.dom.resultBanner.classList.add('hidden');
      this.table.clearWinningMark();
      this.setRemoveMode(false);
      if (this.lightningEnabled && this.lightningMap.size === 0) this.rollLightningNumbers();
      App.Audio.playSpinLaunch();

      this.wheel.spin({
        forcedWinIdx: winIdx,
        onPhaseChange: (phase) => this.handlePhaseChange(phase, totalBet),
        onSpinComplete: (winNum) => this.handleSpinComplete(winNum, totalBet)
      });

      this.updateControlsAvailability();
    }

    handlePhaseChange(phase, totalBet) {
      const badge = this.dom.phaseBadge;
      badge.className = 'phase-badge';

      if (phase === 'launching') {
        badge.classList.add('phase-launching');
        badge.textContent = 'Tirando de la ruleta...';
        if (this.dom.wheelStatusText) this.dom.wheelStatusText.textContent = 'Crupier girando el cilindro';
        this.croupier.setState(
          'launching',
          totalBet > 0
            ? `¡Tirando de la ruleta! Jugando ${formatEuro(totalBet)} en mesa. ¡Suerte!`
            : 'Tirando de la ruleta en jugada libre. ¡Mira cómo rueda!'
        );
      } else if (phase === 'spinning') {
        badge.classList.add('phase-spinning');
        badge.textContent = 'Ruleta rodando...';
        if (this.dom.wheelStatusText) this.dom.wheelStatusText.textContent = 'Cilindro y bola en movimiento';
        this.croupier.setState('spinning', 'La bola ya corre por el carril mientras el cilindro sigue rodando...');
      } else if (phase === 'locked') {
        badge.classList.add('phase-locked');
        badge.textContent = 'No va más';
        if (this.dom.wheelStatusText) this.dom.wheelStatusText.textContent = 'Descendiendo hacia las casillas';
        this.croupier.setState('locked', '¡No va más! La bola rebota en los deflectores...');
      } else if (phase === 'result') {
        badge.classList.add('phase-result');
        badge.textContent = 'Número ganador';
        if (this.dom.wheelStatusText) this.dom.wheelStatusText.textContent = 'Resultado confirmado';
      }
    }

    clearLightningMarks() {
      this.lightningMap.clear();
      if (!this.dom.bettingTable) return;
      this.dom.bettingTable.querySelectorAll('.lightning-spot, .fire-hot-spot').forEach((el) => {
        el.classList.remove('lightning-spot', 'fire-hot-spot');
        const b = el.querySelector('.lightning-mult-tag');
        if (b) b.remove();
      });
    }

    applyLightningMap(entries) {
      this.clearLightningMarks();
      if (!this.lightningEnabled || !this.table || !this.table.spots || !Array.isArray(entries)) return;
      entries.forEach(([num, mult]) => {
        const isFire = mult >= 250;
        this.lightningMap.set(num, mult);
        const spot = this.table.spots.get(`straight-${num}`);
        const spotEl = spot ? spot.element : null;
        if (spotEl) {
          spotEl.classList.add(isFire ? 'fire-hot-spot' : 'lightning-spot');
          const tag = document.createElement('span');
          tag.className = `lightning-mult-tag ${isFire ? 'is-fire' : ''}`;
          tag.textContent = `${isFire ? '🔥' : '⚡'}x${mult}`;
          spotEl.appendChild(tag);
        }
      });
    }

    restoreOrRollLightningNumbers() {
      if (Array.isArray(this.state.lightningNumbers) && this.state.lightningNumbers.length > 0) {
        this.applyLightningMap(this.state.lightningNumbers);
      } else {
        this.rollLightningNumbers();
      }
    }

    rollLightningNumbers() {
      this.clearLightningMarks();
      if (!this.lightningEnabled || !this.table || !this.table.spots) return;
      const count = 3 + cryptoRandomInt(2); // 3 a 4 números especiales por tirada
      const fireMults = [250, 500];
      const allMults = [50, 100, 250, 500];
      const chosen = [];
      const used = new Set();
      while (chosen.length < count) {
        const n = 1 + cryptoRandomInt(36);
        if (!used.has(n)) {
          used.add(n);
          chosen.push(n);
        }
      }
      const entries = chosen.map((num, idx) => {
        // Garantizar al menos 2 números en llamas (x250 / x500) en cada ronda
        const mult = idx < 2 ? fireMults[cryptoRandomInt(fireMults.length)] : allMults[cryptoRandomInt(allMults.length)];
        return [num, mult];
      });
      this.state.lightningNumbers = entries;
      this.saveState();
      this.applyLightningMap(entries);
    }

    updateRouletteCountdownHUD(sec) {
      const s = Math.max(0, Math.min(20, Math.round(sec)));
      if (this.dom.rouletteCountdownHud) {
        this.dom.rouletteCountdownHud.classList.toggle('urgent', s > 0 && s <= 5);
      }
      if (this.dom.rouletteCountdownText) {
        this.dom.rouletteCountdownText.textContent = s > 0 ? `⏱ Crupier tira en ${s}s` : '🎡 ¡Girando ruleta!';
      }
      if (this.dom.rouletteCountdownFill) {
        this.dom.rouletteCountdownFill.style.width = `${(s / 20) * 100}%`;
      }
    }

    startAutoRouletteClock() {
      if (this.autoRouletteTimer) clearInterval(this.autoRouletteTimer);
      this.updateRouletteCountdownHUD(this.autoSpinSec ?? 20);
      this.autoRouletteTimer = setInterval(() => {
        if (this.activeView !== 'roulette' || !this.wheel) return;
        if (this.wheel.isBusy()) {
          this.updateRouletteCountdownHUD(0);
          return;
        }
        if (this.mp && this.mp.isActive()) {
          if (this.mp.roomState && this.mp.roomState.mode === 'roulette' && this.remoteAutoSpinEnd > 0) {
            const rem = Math.max(0, Math.ceil((this.remoteAutoSpinEnd - Date.now()) / 1000));
            this.updateRouletteCountdownHUD(rem);
            if (rem > 0 && rem <= 3 && App.Audio && App.Audio.playCheckTap) {
              App.Audio.playCheckTap();
            }
          }
          return;
        }
        this.autoSpinSec = Math.max(0, (this.autoSpinSec ?? 20) - 1);
        this.updateRouletteCountdownHUD(this.autoSpinSec);
        if (this.autoSpinSec > 0 && this.autoSpinSec <= 3 && App.Audio && App.Audio.playCheckTap) {
          App.Audio.playCheckTap();
        }
        if (this.autoSpinSec <= 0) {
          this.autoSpinSec = 20;
          this.requestSpin();
        }
      }, 1000);
    }

    handleSpinComplete(winningNumber, totalBet, isRemoteSync = false) {
      let payout = this.table.calculatePayout(winningNumber);
      let lightningHitMult = 0;
      if (this.lightningEnabled && this.lightningMap.has(winningNumber)) {
        const straightSpot = this.table.spots.get(`straight-${winningNumber}`);
        if (straightSpot && straightSpot.amount > 0) {
          lightningHitMult = this.lightningMap.get(winningNumber);
          payout = (payout - straightSpot.amount * 36) + (straightSpot.amount * lightningHitMult);
        }
      }
      const netProfit = payout - totalBet;
      let vaultedGain = 0;

      if (totalBet > 0) {
        this.recordGameStat(payout > 0, payout, totalBet, lightningHitMult > 0 ? `Ruleta ⚡x${lightningHitMult}` : 'Ruleta');
        if (lightningHitMult > 0 && App.showBigWinBanner) {
          App.showBigWinBanner(`🔥 ¡RELÁMPAGO x${lightningHitMult}!`, payout);
        }
      }

      if (payout > 0 && !isRemoteSync) {
        if (this.state.autoVaultRoulette && netProfit > 0) {
          this.state.balance += payout - netProfit;
          this.state.vault += netProfit;
          vaultedGain = netProfit;
        } else {
          this.state.balance += payout;
        }
      } else if (payout > 0 && isRemoteSync && this.state.autoVaultRoulette && netProfit > 0) {
        vaultedGain = netProfit;
      }

      this.state.pendingSpin = null;
      this.state.pendingRouletteBets = [];
      this.table.clearAll();
      this.undoStack = [];
      this.table.markWinningNumber(winningNumber);

      this.state.history.unshift(winningNumber);
      if (this.state.history.length > 18) this.state.history.length = 18;
      this.renderHistory();

      const color = getNumberColor(winningNumber);
      const colorLabel = getNumberColorLabel(winningNumber);
      const parity = winningNumber === 0 ? 'Cero' : winningNumber % 2 === 0 ? 'Par' : 'Impar';

      this.dom.resultBadge.className = `result-number-badge ${color}`;
      this.dom.resultBadge.textContent = String(winningNumber);
      this.dom.resultMeta.textContent = `${colorLabel} • ${parity}`;
      this.autoSpinSec = 20;
      if (this.lightningEnabled && !isRemoteSync) {
        setTimeout(() => this.rollLightningNumbers(), 900);
      }

      if (totalBet === 0) {
        this.dom.resultPayout.className = 'result-payout loss';
        this.dom.resultPayout.textContent = 'Tirada sin apuesta';
        this.croupier.setState('betting', `Salió el ${winningNumber} (${colorLabel}). Coloca tus fichas cuando quieras.`);
      } else if (payout > 0) {
        this.dom.resultPayout.className = 'result-payout';
        const vaultTag = vaultedGain > 0 ? ` • ${formatEuro(vaultedGain)} a Bóveda` : '';
        this.dom.resultPayout.textContent = `Premio: +${formatEuro(payout)} (Neto ${netProfit >= 0 ? '+' : ''}${formatEuro(netProfit)}${vaultTag})`;
        App.Audio.playWin(payout >= totalBet * 5);
        this.croupier.setState(
          'win',
          vaultedGain > 0
            ? `¡${winningNumber} ${colorLabel}! Ganas ${formatEuro(payout)} (${formatEuro(vaultedGain)} guardados en Bóveda).`
            : `¡${winningNumber} ${colorLabel}! Enhorabuena, has ganado ${formatEuro(payout)}.`
        );
      } else {
        this.dom.resultPayout.className = 'result-payout loss';
        this.dom.resultPayout.textContent = `Sin premio (-${formatEuro(totalBet)})`;
        this.croupier.setState(
          'loss',
          `Salió el ${winningNumber} (${colorLabel}). Haz tus nuevas apuestas o repite la anterior.`
        );
      }

      this.dom.resultBanner.classList.remove('hidden');

      this.saveState();
      this.refreshHUD(false, payout);
      this.updateControlsAvailability();
      if (totalBet > 0) {
        this.trackMission('roulette_spins', 1);
        if (payout > 0) this.trackMission('roulette_wins', 1);
      }
      if (payout >= 10000) this.announceGlobalWin(payout, 'Ruleta En Vivo');
      this.triggerLuckyDropCheck();

      setTimeout(() => {
        if (!this.wheel.isBusy()) {
          this.dom.phaseBadge.className = 'phase-badge phase-betting';
          this.dom.phaseBadge.textContent = 'Hagan sus apuestas';
        }
      }, 2200);
    }

    renderHistory() {
      this.dom.historyStrip.innerHTML = '';
      if (this.state.history.length === 0) {
        const empty = document.createElement('span');
        empty.style.fontSize = '11px';
        empty.style.color = '#98a4b3';
        empty.textContent = 'Sin tiradas aún';
        this.dom.historyStrip.appendChild(empty);
        return;
      }

      this.state.history.forEach((num, idx) => {
        const pill = document.createElement('span');
        pill.className = `history-pill ${getNumberColor(num)}${idx === 0 ? ' latest' : ''}`;
        pill.textContent = String(num);
        pill.title = `${num} (${getNumberColorLabel(num)})`;
        this.dom.historyStrip.appendChild(pill);
      });
    }

    animateCounter(key, el, target) {
      this.counterTargets[key] = target;
      if (this.counterRafs[key]) cancelAnimationFrame(this.counterRafs[key]);

      const startVal = this.displayNumbers[key];
      if (startVal === target) {
        el.textContent = formatEuro(target);
        return;
      }

      const startTime = performance.now();
      const duration = 380;

      const step = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const current = Math.round(startVal + (target - startVal) * eased);
        this.displayNumbers[key] = current;
        el.textContent = formatEuro(current);
        if (t < 1) {
          this.counterRafs[key] = requestAnimationFrame(step);
        } else {
          this.displayNumbers[key] = target;
          el.textContent = formatEuro(target);
        }
      };

      this.counterRafs[key] = requestAnimationFrame(step);
    }

    refreshHUD(instant = false, lastWinOverride = null) {
      const betTotal = this.table.getTotalBet();
      this.dom.betTotal.textContent = formatEuro(betTotal);

      const lastWinTarget = lastWinOverride !== null ? lastWinOverride : this.counterTargets.lastWin;

      if (instant) {
        this.displayNumbers.balance = this.state.balance;
        this.displayNumbers.vault = this.state.vault;
        this.displayNumbers.lastWin = lastWinTarget;
        this.dom.balance.textContent = formatEuro(this.state.balance);
        this.dom.vault.textContent = formatEuro(this.state.vault);
        this.dom.lastWin.textContent = formatEuro(lastWinTarget);
      } else {
        this.animateCounter('balance', this.dom.balance, this.state.balance);
        this.animateCounter('vault', this.dom.vault, this.state.vault);
        if (lastWinOverride !== null) {
          this.animateCounter('lastWin', this.dom.lastWin, lastWinTarget);
        }
      }

      this.dom.modalBalance.textContent = formatEuro(this.state.balance);
      this.dom.modalVault.textContent = formatEuro(this.state.vault);

      if (this.dom.viewPoker) {
        const userStackEl = this.dom.viewPoker.querySelector('.user-seat .seat-stack');
        if (userStackEl) userStackEl.textContent = formatEuro(this.state.balance);
      }
    }

    updateControlsAvailability() {
      const busy = this.wheel.isBusy();
      const betTotal = this.table.getTotalBet();

      this.dom.btnSpin.disabled = busy;
      this.dom.btnUndo.disabled = busy || this.undoStack.length === 0;
      this.dom.btnClear.disabled = busy || betTotal === 0;
      this.dom.btnRepeat.disabled = busy || this.lastRoundBets.length === 0;
      this.dom.btnDouble.disabled = busy || betTotal === 0 || betTotal > this.state.balance;
    }

    updateSoundButton() {
      this.dom.btnSound.textContent = this.state.soundEnabled ? '🔊' : '🔇';
      this.dom.btnSound.title = this.state.soundEnabled ? 'Sonido activado' : 'Sonido silenciado';
    }

    openCashier() {
      this.dom.modalBalance.textContent = formatEuro(this.state.balance);
      this.dom.modalVault.textContent = formatEuro(this.state.vault);
      this.updateBonusUI();
      this.dom.cashierModal.classList.remove('hidden');
    }

    closeCashier() {
      this.dom.cashierModal.classList.add('hidden');
    }

    getInitials(name) {
      const parts = String(name || 'Jugador').trim().split(/\s+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return String(parts[0] || 'J1').slice(0, 2).toUpperCase();
    }

    renderAvatarMarkup(name, avatarImg, imgCls = 'avatar-thumb-img', emojiCls = 'avatar-thumb-emoji') {
      const safeName = String(name || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (typeof avatarImg === 'string' && avatarImg.startsWith('data:image/')) {
        return `<img src="${avatarImg}" alt="${safeName}" class="${imgCls}" />`;
      }
      if (typeof avatarImg === 'string' && avatarImg.startsWith('preset:')) {
        return `<span class="${emojiCls}">${avatarImg.slice(7)}</span>`;
      }
      return this.getInitials(name);
    }

    updateProfileUI() {
      const name = (this.state.playerName || 'Jugador 1').trim() || 'Jugador 1';
      const avatarImg = this.state.playerAvatarImg || '';
      if (this.dom.hudProfileName) this.dom.hudProfileName.textContent = name;
      if (this.dom.hudProfileAvatar) {
        this.dom.hudProfileAvatar.innerHTML = this.renderAvatarMarkup(name, avatarImg, 'hud-avatar-img', 'hud-avatar-emoji');
        const xp = (this.state.stats && this.state.stats.xp) || 0;
        this.dom.hudProfileAvatar.classList.remove('vip-frame-gold', 'vip-frame-diamond', 'vip-frame-legend');
        if (xp >= 5000) this.dom.hudProfileAvatar.classList.add('vip-frame-legend');
        else if (xp >= 1800) this.dom.hudProfileAvatar.classList.add('vip-frame-diamond');
        else if (xp >= 600) this.dom.hudProfileAvatar.classList.add('vip-frame-gold');
      }
      if (this.dom.mpPlayerName && document.activeElement !== this.dom.mpPlayerName) {
        this.dom.mpPlayerName.value = name;
      }
      if (this.poker) this.poker.render();
      if (this.pingOnlineNow) this.pingOnlineNow();
    }

    updateMpFourColorButton() {
      if (!this.dom.btnMpFourColor) return;
      const fc = App.Themes ? App.Themes.fourColorDeck !== false : true;
      this.dom.btnMpFourColor.classList.toggle('autovault-on', fc);
      this.dom.btnMpFourColor.setAttribute('aria-pressed', String(fc));
      this.dom.btnMpFourColor.textContent = `♠♥♦♣ Baraja 4 colores (para la sala): ${fc ? 'SÍ' : 'NO'}`;
    }

    getVipTier(xp) {
      if (xp >= 5000) return { label: '👑 Leyenda VIP', min: 5000 };
      if (xp >= 1800) return { label: '💎 Diamante', min: 1800 };
      if (xp >= 600) return { label: '🥇 Oro', min: 600 };
      if (xp >= 150) return { label: '🥈 Plata', min: 150 };
      return { label: '🥉 Bronce', min: 0 };
    }

    recordGameStat(won, prize, staked, gameName = 'Juego') {
      if (staked > 0) this.trackMission('high_roller', Math.round(staked));
      if (!this.state.stats) {
        this.state.stats = { handsPlayed: 0, handsWon: 0, biggestWin: 0, xp: 0 };
      }
      this.state.stats.handsPlayed++;
      if (won) this.state.stats.handsWon++;
      if (prize > (this.state.stats.biggestWin || 0)) this.state.stats.biggestWin = Math.round(prize);
      this.state.stats.xp = (this.state.stats.xp || 0) + Math.max(5, Math.round((staked || 20) / 10));
      if (!Array.isArray(this.state.recentPlays)) this.state.recentPlays = [];
      this.state.recentPlays.unshift({
        game: String(gameName || 'Juego').slice(0, 22),
        bet: Math.round(Number(staked) || 0),
        win: Math.round(Number(prize) || 0),
        time: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      });
      if (this.state.recentPlays.length > 10) this.state.recentPlays.length = 10;
      this.saveState();
    }

    updateProfileStatsUI() {
      const st = this.state.stats || { handsPlayed: 0, handsWon: 0, biggestWin: 0, xp: 0 };
      const tier = this.getVipTier(st.xp || 0);
      if (this.dom.profileVipBadge) {
        this.dom.profileVipBadge.textContent = `${tier.label} • ${st.xp || 0} XP`;
      }
      if (this.dom.profileStatsGrid) {
        const winRate = st.handsPlayed > 0 ? Math.round((st.handsWon / st.handsPlayed) * 100) : 0;
        this.dom.profileStatsGrid.innerHTML = `
          <div class="stat-box"><span class="stat-label">Partidas</span><strong class="stat-value">${st.handsPlayed}</strong></div>
          <div class="stat-box"><span class="stat-label">Victorias</span><strong class="stat-value emerald">${st.handsWon} (${winRate}%)</strong></div>
          <div class="stat-box"><span class="stat-label">Mayor premio</span><strong class="stat-value gold">${formatEuro(st.biggestWin || 0)}</strong></div>
        `;
      }
      if (this.dom.profileHistoryList) {
        const plays = Array.isArray(this.state.recentPlays) ? this.state.recentPlays : [];
        if (plays.length === 0) {
          this.dom.profileHistoryList.innerHTML = '<span class="mp-public-empty">Sin jugadas recientes aún.</span>';
        } else {
          this.dom.profileHistoryList.innerHTML = plays.map((p) => {
            const safeGame = String(p.game || 'Juego').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const isWin = p.win > 0;
            return `<div class="profile-history-item"><span>${safeGame} <small>(${p.time})</small></span><span class="${isWin ? 'emerald' : 'muted'}">${isWin ? `+${formatEuro(p.win)}` : `-${formatEuro(p.bet)}`}</span></div>`;
          }).join('');
        }
      }
    }

    openProfileModal() {
      this.draftAvatarImg = this.state.playerAvatarImg || '';
      if (this.dom.profileNameInput) {
        this.dom.profileNameInput.value = this.state.playerName || 'Jugador 1';
      }
      this.renderProfilePreview();
      this.updateProfileStatsUI();
      if (this.dom.profileModal) {
        this.dom.profileModal.classList.remove('hidden');
        if (this.dom.profileNameInput) {
          setTimeout(() => this.dom.profileNameInput.focus(), 40);
        }
      }
    }

    closeProfileModal() {
      if (this.dom.profileModal) this.dom.profileModal.classList.add('hidden');
    }

    renderProfilePreview() {
      const name = (this.dom.profileNameInput ? this.dom.profileNameInput.value : this.state.playerName).trim() || 'Jugador 1';
      if (this.dom.profilePreviewName) this.dom.profilePreviewName.textContent = name;
      if (this.dom.profilePreviewAvatar) {
        this.dom.profilePreviewAvatar.innerHTML = this.renderAvatarMarkup(name, this.draftAvatarImg, 'profile-preview-img', 'profile-preview-emoji');
      }
      if (this.dom.profileModal) {
        this.dom.profileModal.querySelectorAll('.profile-preset-btn').forEach((btn) => {
          btn.classList.toggle('active', this.draftAvatarImg === `preset:${btn.dataset.preset}`);
        });
      }
    }

    compressAvatarFile(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('Formato de imagen no válido.'));
          img.onload = () => {
            const size = 160;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            resolve(canvas.toDataURL('image/jpeg', 0.78));
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    saveProfileModal() {
      const rawName = this.dom.profileNameInput ? this.dom.profileNameInput.value : this.state.playerName;
      const cleanName = String(rawName || 'Jugador 1').trim().slice(0, 18) || 'Jugador 1';
      this.state.playerName = cleanName;
      this.state.playerAvatarImg = this.draftAvatarImg || '';
      this.saveState();
      this.updateProfileUI();
      if (this.mp && this.mp.isActive()) {
        this.mp.sendAction('update_profile', {
          name: cleanName,
          avatarImg: this.state.playerAvatarImg
        });
      }
      App.Audio.playChipPlace();
      this.closeProfileModal();
    }

    updateAccountBadgeUI() {
      if (this.dom.profileAccountLabel) {
        this.dom.profileAccountLabel.textContent = this.auth ? `@${this.auth.username}` : 'Invitado';
      }
      if (this.dom.authLoggedBanner && this.dom.authActiveUser) {
        const logged = Boolean(this.auth && this.auth.username);
        this.dom.authLoggedBanner.classList.toggle('hidden', !logged);
        if (logged) this.dom.authActiveUser.textContent = `@${this.auth.username}`;
      }
    }

    applyAccountSnapshot(acc) {
      if (!acc) return;
      this.state.balance = Math.max(0, Math.round(Number(acc.balance) || 0));
      this.state.vault = Math.max(0, Math.round(Number(acc.vault) || 0));
      if (acc.displayName) this.state.playerName = acc.displayName;
      if (typeof acc.avatarImg === 'string') this.state.playerAvatarImg = acc.avatarImg;
      if (typeof acc.bonusClaimsUsed === 'number') this.state.bonusClaimsUsed = acc.bonusClaimsUsed;
      if (typeof acc.bonusClaimDate === 'string') this.state.bonusClaimDate = acc.bonusClaimDate;
      if (typeof acc.lastBonusClaimAt === 'number') this.state.lastBonusClaimAt = acc.lastBonusClaimAt;
      if (typeof acc.autoVaultPoker === 'boolean') this.state.autoVaultPoker = acc.autoVaultPoker;
      if (typeof acc.autoVaultRoulette === 'boolean') this.state.autoVaultRoulette = acc.autoVaultRoulette;

      try {
        localStorage.setItem(
          PROFILE_STORAGE_KEY,
          JSON.stringify({ name: this.state.playerName, avatarImg: this.state.playerAvatarImg })
        );
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (_) {}

      this.refreshHUD(true);
      this.updateBonusUI();
      this.updateAutoVaultUI();
      this.updateProfileUI();
      this.updateAccountBadgeUI();
    }

    async initAccountSession() {
      try {
        const health = await fetch('/api/health', { cache: 'no-store' });
        if (!health.ok) return;
      } catch (_) {
        return;
      }

      if (this.auth && this.auth.username && this.auth.token) {
        try {
          const qs = `username=${encodeURIComponent(this.auth.username)}&token=${encodeURIComponent(this.auth.token)}`;
          const res = await fetch(`/api/account/me?${qs}`, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data.account) {
              this.applyAccountSnapshot(data.account);
              return;
            }
          }
          // Si el servidor se reinició (ej. Render Free), restaurar en silencio desde el respaldo local
          const localAll = loadLocalAccounts();
          const localAcc = localAll[this.auth.username.toLowerCase()];
          if (localAcc && localAcc.password) {
            const regRes = await fetch('/api/account/register', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: localAcc.username,
                password: localAcc.password,
                displayName: localAcc.displayName,
                avatarImg: localAcc.avatarImg,
                autoVaultPoker: localAcc.autoVaultPoker,
                autoVaultRoulette: localAcc.autoVaultRoulette
              })
            });
            if (regRes.ok) {
              const regData = await regRes.json();
              this.auth = { username: regData.account.username, token: regData.token };
              saveAuthSession(this.auth);
              this.state.balance = localAcc.balance;
              this.state.vault = localAcc.vault;
              await this.syncAccountNow();
            }
          }
          this.updateAccountBadgeUI();
          return;
        } catch (_) {
          this.updateAccountBadgeUI();
          return;
        }
      }

      if (!this.auth) {
        this.openAuthModal();
      }
    }

    scheduleAccountSync() {
      if (!this.auth || !this.auth.username || !this.auth.token) return;
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => {
        this.syncAccountNow();
      }, 280);
    }

    async syncAccountNow() {
      if (!this.auth || !this.auth.username || !this.auth.token) return;
      try {
        await fetch('/api/account/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: this.auth.username,
            token: this.auth.token,
            displayName: this.state.playerName || this.auth.username,
            avatarImg: this.state.playerAvatarImg || '',
            balance: this.state.balance,
            vault: this.state.vault,
            bonusClaimsUsed: this.state.bonusClaimsUsed,
            bonusClaimDate: this.state.bonusClaimDate,
            lastBonusClaimAt: this.state.lastBonusClaimAt,
            autoVaultPoker: this.state.autoVaultPoker,
            autoVaultRoulette: this.state.autoVaultRoulette
          })
        });
      } catch (_) {}
    }

    setAuthMode(mode) {
      this.authMode = mode === 'register' ? 'register' : 'login';
      if (this.dom.tabAuthLogin) this.dom.tabAuthLogin.classList.toggle('active', this.authMode === 'login');
      if (this.dom.tabAuthRegister) this.dom.tabAuthRegister.classList.toggle('active', this.authMode === 'register');
      if (this.dom.authDisplayNameWrap) {
        this.dom.authDisplayNameWrap.classList.toggle('hidden', this.authMode !== 'register');
      }
      if (this.dom.btnAuthSubmit) {
        this.dom.btnAuthSubmit.textContent = this.authMode === 'register' ? 'Crear cuenta (+20.000 €)' : 'Entrar en mi cuenta';
      }
      this.setAuthError('');
    }

    setAuthError(msg) {
      if (!this.dom.authError) return;
      if (!msg) {
        this.dom.authError.textContent = '';
        this.dom.authError.classList.add('hidden');
      } else {
        this.dom.authError.textContent = msg;
        this.dom.authError.classList.remove('hidden');
      }
    }

    openAuthModal() {
      this.updateAccountBadgeUI();
      this.setAuthError('');
      if (this.dom.authUsernameInput && this.auth) {
        this.dom.authUsernameInput.value = this.auth.username;
      }
      if (this.dom.authPasswordInput) this.dom.authPasswordInput.value = '';
      if (this.dom.authModal) {
        this.dom.authModal.classList.remove('hidden');
        if (this.dom.authUsernameInput) {
          setTimeout(() => this.dom.authUsernameInput.focus(), 40);
        }
      }
    }

    closeAuthModal() {
      if (this.dom.authModal) this.dom.authModal.classList.add('hidden');
    }

    logoutAccount() {
      this.auth = null;
      saveAuthSession(null);
      this.updateAccountBadgeUI();
      if (this.dom.authPasswordInput) this.dom.authPasswordInput.value = '';
      this.setAuthError('');
    }

    async submitAuthForm() {
      this.setAuthError('');
      const username = (this.dom.authUsernameInput ? this.dom.authUsernameInput.value : '').trim();
      const password = this.dom.authPasswordInput ? this.dom.authPasswordInput.value : '';
      const displayName = (this.dom.authDisplayNameInput ? this.dom.authDisplayNameInput.value : '').trim();

      if (username.length < 3) {
        this.setAuthError('El usuario debe tener al menos 3 caracteres.');
        return;
      }
      if (password.length < 4) {
        this.setAuthError('La contraseña o PIN debe tener al menos 4 caracteres.');
        return;
      }

      const endpoint = this.authMode === 'register' ? '/api/account/register' : '/api/account/login';
      const payload =
        this.authMode === 'register'
          ? {
              username,
              password,
              displayName: displayName || (this.state.playerName !== 'Jugador 1' ? this.state.playerName : username),
              avatarImg: this.state.playerAvatarImg || '',
              balance: this.state.balance,
              vault: this.state.vault,
              bonusClaimsUsed: this.state.bonusClaimsUsed,
              bonusClaimDate: this.state.bonusClaimDate,
              lastBonusClaimAt: this.state.lastBonusClaimAt,
              autoVaultPoker: this.state.autoVaultPoker,
              autoVaultRoulette: this.state.autoVaultRoulette
            }
          : { username, password };

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          if (this.authMode === 'login') {
            const localAll = loadLocalAccounts();
            const localAcc = localAll[username.toLowerCase()];
            if (localAcc && localAcc.password === password) {
              const regRes = await fetch('/api/account/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  username: localAcc.username,
                  password: localAcc.password,
                  displayName: localAcc.displayName,
                  avatarImg: localAcc.avatarImg,
                  autoVaultPoker: localAcc.autoVaultPoker,
                  autoVaultRoulette: localAcc.autoVaultRoulette
                })
              });
              if (regRes.ok) {
                const regData = await regRes.json();
                this.auth = { username: regData.account.username, token: regData.token };
                saveAuthSession(this.auth);
                this.applyAccountSnapshot({
                  ...regData.account,
                  displayName: localAcc.displayName,
                  avatarImg: localAcc.avatarImg,
                  balance: localAcc.balance,
                  vault: localAcc.vault,
                  bonusClaimsUsed: localAcc.bonusClaimsUsed,
                  bonusClaimDate: localAcc.bonusClaimDate,
                  lastBonusClaimAt: localAcc.lastBonusClaimAt,
                  autoVaultPoker: localAcc.autoVaultPoker,
                  autoVaultRoulette: localAcc.autoVaultRoulette
                });
                await this.syncAccountNow();
                App.Audio.playCashier();
                this.closeAuthModal();
                return;
              }
            }
          }
          this.setAuthError(data.error || 'No se pudo completar la operación.');
          return;
        }
        this.auth = { username: data.account.username, token: data.token };
        saveAuthSession(this.auth);
        this.applyAccountSnapshot(data.account);
        saveLocalAccountRecord(data.account.username, password, this.state);
        App.Audio.playCashier();
        this.closeAuthModal();
      } catch (_) {
        this.setAuthError('No se pudo conectar con el servidor.');
      }
    }

    startOnlineHeartbeat() {
      const sidKey = 'casino_online_sid';
      let sid = '';
      try {
        sid = sessionStorage.getItem(sidKey) || '';
        if (!sid) {
          sid = 's_' + Math.random().toString(36).slice(2, 10);
          sessionStorage.setItem(sidKey, sid);
        }
      } catch (_) {
        sid = 's_' + Math.random().toString(36).slice(2, 10);
      }

      const pingOnline = async () => {
        try {
          const res = await fetch('/api/online', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: sid,
              name: this.state.playerName || 'Jugador 1',
              roomCode: this.mp && this.mp.session ? this.mp.session.code : '',
              liveState: this.buildLiveSnapshot()
            })
          });
          if (!res.ok) return;
          const data = await res.json();
          if (this.dom.onlineCountLabel) {
            this.dom.onlineCountLabel.textContent = `Conectados (${data.count || 0}):`;
          }
          if (this.dom.onlinePlayersList && Array.isArray(data.players)) {
            const currentNames = new Set(data.players.map((p) => p.name));
            if (this.knownOnlineNames) {
              data.players.forEach((p) => {
                if (p.name && p.name !== (this.state.playerName || 'Jugador 1') && !this.knownOnlineNames.has(p.name)) {
                  if (App.Audio && App.Audio.playChatPing) App.Audio.playChatPing();
                  this.showGlobalWinBanner({ name: p.name, amount: 0, game: 'se ha conectado al casino 🟢', isJoin: true });
                }
              });
            }
            this.knownOnlineNames = currentNames;
            this.dom.onlinePlayersList.innerHTML = data.players
              .map((p) => {
                const safeN = String(p.name || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const tag = p.inRoom && p.roomCode ? ` • Sala ${p.roomCode}` : '';
                const isMe = p.sessionId === sid || p.name === (this.state.playerName || 'Jugador 1');
                const invAttr = !isMe ? `data-invite-sid="${p.sessionId || ''}" data-invite-name="${safeN}" title="Clic para invitar a ${safeN}"` : '';
                const watchBtn = !isMe ? ` <button class="online-watch-btn" data-watch-player="${safeN}" data-watch-room="${p.roomCode || ''}" type="button" title="Ver en directo cómo juega ${safeN}" style="background:none;border:none;cursor:pointer;padding:0 2px;font-size:12px;">👁️</button>` : '';
                return `<span class="online-player-pill ${p.inRoom ? 'in-room' : ''} ${!isMe ? 'can-invite' : ''}" ${invAttr}>${safeN}${tag}${watchBtn}${!isMe ? ' 📩' : ''}</span>`;
              })
              .join('');
            this.dom.onlinePlayersList.querySelectorAll('[data-watch-player]').forEach((btn) => {
              btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const tName = btn.dataset.watchPlayer || 'Jugador';
                const tRoom = btn.dataset.watchRoom || '';
                if (tRoom) this.openSpectatorModal(tRoom, `Sala de ${tName}`);
                else this.openLivePlayerSpectator(tName);
              });
            });
            this.dom.onlinePlayersList.querySelectorAll('[data-invite-name]').forEach((pill) => {
              pill.addEventListener('click', () => {
                const tSid = pill.dataset.inviteSid || '';
                const tName = pill.dataset.inviteName || 'Jugador';
                if (this.mp && this.mp.isActive() && this.mp.session) {
                  this.sendRoomInvite(tSid, tName, this.mp.session.code, this.mp.roomState?.mode || 'poker-1v1');
                } else {
                  this.pendingInviteTarget = { sid: tSid, name: tName };
                  this.openMultiplayerModal();
                  this.setMpError(`Elige un modo y pulsa "Crear sala" para enviar la invitación a ${tName}.`);
                }
              });
            });
          }
          if (Array.isArray(data.invites) && data.invites.length > 0) {
            if (!this.seenInviteIds) this.seenInviteIds = new Set();
            data.invites.forEach((inv) => {
              if (inv && inv.id && !this.seenInviteIds.has(inv.id)) {
                this.seenInviteIds.add(inv.id);
                this.showRoomInviteToast(inv);
              }
            });
          }
          if (Array.isArray(data.wins) && data.wins.length > 0) {
            const latest = data.wins[data.wins.length - 1];
            if (latest && latest.id && latest.id !== this.lastGlobalWinId) {
              this.lastGlobalWinId = latest.id;
              this.showGlobalWinBanner(latest);
            }
          }
        } catch (_) {}
      };

      this.pingOnlineNow = pingOnline;
      pingOnline();
      setInterval(pingOnline, 2500);
    }

    triggerLuckyDropCheck() {
      if (document.getElementById('lucky-drop-overlay')) return false;
      let dropAmt = 0;
      let dropTitle = '';
      let dropSub = '';
      let dropStars = '✨ 🏆 ✨';

      if (cryptoRandomInt(500000) === 0) {
        dropAmt = 10000000;
        dropTitle = '¡JACKPOT MÍTICO!';
        dropSub = 'Premio supremo (1 entre 500.000)';
        dropStars = '👑 💎 👑';
      } else if (cryptoRandomInt(100000) === 0) {
        dropAmt = 1000000;
        dropTitle = '¡PREMIO MILLONARIO!';
        dropSub = 'Suerte épica (1 entre 100.000)';
        dropStars = '💎 🏆 💎';
      } else if (cryptoRandomInt(550) === 0) {
        dropAmt = 20000;
        dropTitle = '¡SUERTE LEGENDARIA!';
        dropSub = 'Te ha tocado el premio oculto (1 entre 550)';
      } else {
        return false;
      }

      this.state.balance += dropAmt;
      this.saveState();
      this.refreshHUD(false, dropAmt);
      this.updateControlsAvailability();
      this.announceGlobalWin(dropAmt, dropTitle);
      App.Audio.playLuckyDropFanfare();
      App.Audio.playPotSweep();

      const old = document.getElementById('lucky-drop-overlay');
      if (old) old.remove();
      const overlay = document.createElement('div');
      overlay.id = 'lucky-drop-overlay';
      overlay.className = 'lucky-drop-overlay';
      overlay.innerHTML = `
        <div class="lucky-drop-card">
          <div class="lucky-drop-stars">${dropStars}</div>
          <h2>${dropTitle}</h2>
          <p class="lucky-drop-sub">${dropSub}</p>
          <div class="lucky-drop-amount">+${formatEuro(dropAmt)}</div>
          <button class="btn btn-gold lucky-drop-close" type="button">¡A seguir jugando!</button>
        </div>
      `;
      const closeDrop = () => overlay.remove();
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay || e.target.closest('.lucky-drop-close')) closeDrop();
      });
      document.body.appendChild(overlay);
      setTimeout(closeDrop, 6000);
      return true;
    }

    announceGlobalWin(amount, gameLabel) {
      if (amount < 10000) return;
      fetch('/api/wins/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: this.state.playerName || 'Jugador 1',
          amount: Math.round(amount),
          game: gameLabel || 'Casino'
        })
      }).catch(() => {});
    }

    async sendRoomInvite(toSessionId, toName, roomCode, mode) {
      try {
        await fetch('/api/rooms/invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            toSessionId,
            toName,
            fromName: this.state.playerName || 'Jugador 1',
            roomCode,
            mode
          })
        });
        this.showGlobalWinBanner({ name: toName, amount: 0, game: `Invitación enviada a la sala ${roomCode} 📩`, isJoin: true });
      } catch (_) {}
    }

    showRoomInviteToast(inv) {
      const old = document.getElementById('room-invite-toast');
      if (old) old.remove();
      if (App.Audio && App.Audio.playChatPing) App.Audio.playChatPing();
      const safeFrom = String(inv.fromName || 'Un jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const modeLbl = this.mp ? this.mp.getModeLabel(inv.mode) : inv.mode;
      const el = document.createElement('div');
      el.id = 'room-invite-toast';
      el.className = 'room-invite-toast';
      el.innerHTML = `
        <div class="room-invite-text">
          <strong>📩 Invitación de ${safeFrom}</strong>
          <small>Te invita a jugar a <b>${modeLbl}</b> (Sala <code>${inv.roomCode}</code>)</small>
        </div>
        <div class="room-invite-actions">
          <button id="btn-accept-invite" class="btn btn-gold" type="button">✅ Aceptar</button>
          <button id="btn-decline-invite" class="btn btn-subtle" type="button">✕</button>
        </div>
      `;
      document.body.appendChild(el);
      document.getElementById('btn-accept-invite').addEventListener('click', () => {
        el.remove();
        if (this.dom.mpJoinCode) this.dom.mpJoinCode.value = inv.roomCode;
        if (this.dom.btnMpJoin) this.dom.btnMpJoin.click();
      });
      document.getElementById('btn-decline-invite').addEventListener('click', () => el.remove());
      setTimeout(() => el.remove(), 25000);
    }

    showGlobalWinBanner(win) {
      const old = document.getElementById('global-win-ticker');
      if (old) old.remove();
      const safeName = String(win.name || 'Jugador').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const safeGame = String(win.game || 'Casino').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const isJoin = Boolean(win.isJoin);
      const isMega = !isJoin && Number(win.amount) >= 100000;
      const el = document.createElement('div');
      el.id = 'global-win-ticker';
      el.className = `global-win-ticker ${isMega ? 'mega' : ''}`;
      el.innerHTML = isJoin
        ? `<span class="global-win-badge">🟢 CONECTADO</span><span class="global-win-text"><strong>${safeName}</strong> ${safeGame}</span>`
        : `
        <span class="global-win-badge">${isMega ? '🔥 MEGA PREMIO' : '🏆 PREMIO GLOBAL'}</span>
        <span class="global-win-text"><strong>${safeName}</strong> ha ganado <strong class="emerald">${formatEuro(win.amount)}</strong> en ${safeGame}</span>
      `;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), isJoin ? 4000 : 6500);
    }

    betRacetrackSector(sector) {
      if (this.wheel.isBusy()) return;
      const sectors = {
        voisins: [22, 18, 29, 7, 28, 12, 35, 3, 26, 0, 32, 15, 19, 4, 21, 2, 25],
        tiers: [27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33],
        orphelins: [1, 20, 14, 31, 9, 17, 34, 6],
        zero: [12, 35, 3, 26, 0, 32, 15]
      };
      const nums = sectors[sector];
      if (!nums) return;
      const chip = Math.max(1, this.selectedChip || 25);
      const totalNeeded = chip * nums.length;
      if (this.state.balance < totalNeeded) {
        this.croupier.setState('betting', `Necesitas ${formatEuro(totalNeeded)} para cubrir ese sector.`);
        return;
      }
      nums.forEach((n) => {
        const spot = this.table.spots.get(`straight-${n}`);
        if (spot) this.handleSpotInteraction(spot, 0);
      });
    }

    getDailyMissions() {
      const today = getTodayDateKey();
      const key = 'casino_missions_v1';
      let data = {
        date: today,
        progress: {
          roulette_spins: 0,
          roulette_wins: 0,
          poker_hands: 0,
          poker_wins: 0,
          blackjack_hands: 0,
          slots_spins: 0,
          slots_wins: 0,
          high_roller: 0
        },
        claimed: {}
      };
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.date === today) data = parsed;
        }
      } catch (_) {}
      return data;
    }

    trackMission(missionKey, delta = 1) {
      const data = this.getDailyMissions();
      data.progress[missionKey] = (data.progress[missionKey] || 0) + delta;
      try { localStorage.setItem('casino_missions_v1', JSON.stringify(data)); } catch (_) {}
    }

    openLeaderboardModal() {
      if (this.dom.lbModal) this.dom.lbModal.classList.remove('hidden');
      this.renderMissions();
      this.loadLeaderboard();
    }

    closeLeaderboardModal() {
      if (this.dom.lbModal) this.dom.lbModal.classList.add('hidden');
    }

    async loadLeaderboard() {
      if (!this.dom.leaderboardList) return;
      try {
        const res = await fetch('/api/leaderboard', { cache: 'no-store' });
        if (!res.ok) throw new Error();
        const data = await res.json();
        const list = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        if (list.length === 0) {
          this.dom.leaderboardList.innerHTML = '<p class="croupier-hint">Aún no hay cuentas registradas en el ranking.</p>';
          return;
        }
        this.dom.leaderboardList.innerHTML = list.map((u, idx) => {
          const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
          const safeN = String(u.displayName || u.username).replace(/</g, '&lt;').replace(/>/g, '&gt;');
          return `
            <div class="lb-row">
              <span class="lb-rank">${medal}</span>
              <span class="lb-name">${safeN}</span>
              <strong class="lb-total gold">${formatEuro(u.total)}</strong>
            </div>
          `;
        }).join('');
      } catch (_) {
        this.dom.leaderboardList.innerHTML = '<p class="croupier-hint">Conecta el servidor local para ver el ranking global.</p>';
      }
    }

    renderMissions() {
      if (!this.dom.missionsList) return;
      const data = this.getDailyMissions();
      const defs = [
        { id: 'roulette_spins', title: '🎡 3 tiradas en Ruleta', goal: 3, reward: 2500 },
        { id: 'roulette_wins', title: '🎯 Gana 2 apuestas en Ruleta', goal: 2, reward: 6000 },
        { id: 'poker_hands', title: '🃏 3 manos en Póker', goal: 3, reward: 5000 },
        { id: 'poker_wins', title: '🏆 Gana 1 mano de Póker', goal: 1, reward: 8000 },
        { id: 'blackjack_hands', title: '🂡 3 manos en Blackjack 21', goal: 3, reward: 4000 },
        { id: 'slots_spins', title: '🎰 5 tiradas en Slots VIP', goal: 5, reward: 3500 },
        { id: 'slots_wins', title: '💎 2 premios en Slots VIP', goal: 2, reward: 7500 },
        { id: 'high_roller', title: '💰 Apuesta 10.000 € acumulados', goal: 10000, reward: 12000 }
      ];
      this.dom.missionsList.innerHTML = defs.map((m) => {
        const cur = Math.min(m.goal, data.progress[m.id] || 0);
        const done = cur >= m.goal;
        const claimed = Boolean(data.claimed[m.id]);
        return `
          <div class="mission-card">
            <div>
              <strong>${m.title}</strong>
              <small>${cur}/${m.goal} • Premio: <span class="emerald">+${formatEuro(m.reward)}</span></small>
            </div>
            <button class="btn ${claimed ? 'btn-subtle' : done ? 'btn-gold' : 'btn-subtle'}" data-claim-mission="${m.id}" data-reward="${m.reward}" type="button" ${!done || claimed ? 'disabled' : ''}>
              ${claimed ? '✓ Cobrado' : done ? 'Reclamar' : 'En curso'}
            </button>
          </div>
        `;
      }).join('');

      this.dom.missionsList.querySelectorAll('[data-claim-mission]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.claimMission;
          const reward = Number(btn.dataset.reward) || 0;
          const fresh = this.getDailyMissions();
          if (fresh.claimed[id]) return;
          fresh.claimed[id] = true;
          try { localStorage.setItem('casino_missions_v1', JSON.stringify(fresh)); } catch (_) {}
          this.state.balance += reward;
          this.saveState();
          this.refreshHUD(false, reward);
          App.Audio.playWin(false);
          this.renderMissions();
        });
      });
    }

    openThemeModal() {
      this.renderThemeSwatches();
      if (this.dom.themeModal) this.dom.themeModal.classList.remove('hidden');
    }

    closeThemeModal() {
      if (this.dom.themeModal) this.dom.themeModal.classList.add('hidden');
    }

    renderThemeSwatches() {
      if (!App.Themes || !this.dom.themeTableGrid || !this.dom.themeCardsGrid) return;
      const activeTable = App.Themes.tableId;
      const activeCard = App.Themes.cardId;
      if (this.dom.btnToggleFourColor) {
        const fc = App.Themes.fourColorDeck !== false;
        this.dom.btnToggleFourColor.classList.toggle('autovault-on', fc);
        this.dom.btnToggleFourColor.setAttribute('aria-pressed', String(fc));
        this.dom.btnToggleFourColor.textContent = `♠♥♦♣ Baraja 4 colores (PokerStars): ${fc ? 'SÍ' : 'NO'}`;
      }

      this.dom.themeTableGrid.innerHTML = App.TABLE_THEMES.map((t) => `
        <button class="theme-swatch-btn ${t.id === activeTable ? 'active' : ''}" data-table-theme="${t.id}" type="button">
          <span class="theme-swatch-preview" style="background:${t.swatch};border-color:${t.accent};"></span>
          <span class="theme-swatch-name">${t.name}</span>
        </button>
      `).join('');

      this.dom.themeCardsGrid.innerHTML = App.CARD_THEMES.map((c) => `
        <button class="theme-swatch-btn ${c.id === activeCard ? 'active' : ''}" data-card-theme="${c.id}" type="button">
          <span class="card-swatch-preview" style="background:linear-gradient(135deg,${c.bgA},${c.bgB});border:2px solid ${c.border};color:${c.ink};">♠</span>
          <span class="theme-swatch-name">${c.name}</span>
        </button>
      `).join('');

      this.dom.themeTableGrid.querySelectorAll('[data-table-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          App.Themes.setTableTheme(btn.dataset.tableTheme);
          App.Audio.playChipPlace();
          this.renderThemeSwatches();
        });
      });

      this.dom.themeCardsGrid.querySelectorAll('[data-card-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          App.Themes.setCardTheme(btn.dataset.cardTheme);
          App.Audio.playChipPlace();
          this.renderThemeSwatches();
        });
      });
    }

    moveToVault(amount) {
      const amt = Math.min(this.state.balance, Math.floor(amount));
      if (amt <= 0) return;
      this.state.balance -= amt;
      this.state.vault += amt;
      if (this.mp && this.mp.isActive()) {
        this.mp.sendAction('vault_move', { direction: 'toVault', amount: amt });
      }
      App.Audio.playCashier();
      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
    }

    withdrawFromVault(amount) {
      const amt = Math.min(this.state.vault, Math.floor(amount));
      if (amt <= 0) return;
      this.state.vault -= amt;
      this.state.balance += amt;
      if (this.mp && this.mp.isActive()) {
        this.mp.sendAction('vault_move', { direction: 'fromVault', amount: amt });
      }
      App.Audio.playCashier();
      this.saveState();
      this.refreshHUD();
      this.updateControlsAvailability();
    }

    openYtMusicModal() {
      if (this.dom.ytModalError) {
        this.dom.ytModalError.textContent = '';
        this.dom.ytModalError.classList.add('hidden');
      }
      if (this.dom.ytUrlInput) {
        try {
          const saved = localStorage.getItem('casino_yt_url_v1') || '';
          if (saved && !this.dom.ytUrlInput.value) this.dom.ytUrlInput.value = saved;
        } catch (_) {}
      }
      if (this.dom.ytMusicModal) {
        this.dom.ytMusicModal.classList.remove('hidden');
        if (this.dom.ytUrlInput) setTimeout(() => this.dom.ytUrlInput.focus(), 40);
      }
    }

    closeYtMusicModal() {
      if (this.dom.ytMusicModal) this.dom.ytMusicModal.classList.add('hidden');
    }

    extractYouTubeId(raw) {
      const txt = String(raw || '').trim();
      if (!txt) return '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(txt)) return txt;
      const m = txt.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      return m ? m[1] : '';
    }

    playYouTubeFromInput() {
      const raw = this.dom.ytUrlInput ? this.dom.ytUrlInput.value : '';
      const vid = this.extractYouTubeId(raw);
      if (!vid) {
        if (this.dom.ytModalError) {
          this.dom.ytModalError.textContent = 'Pega un enlace válido de YouTube (ej: https://www.youtube.com/watch?v=...).';
          this.dom.ytModalError.classList.remove('hidden');
        }
        return;
      }
      try { localStorage.setItem('casino_yt_url_v1', raw.trim()); } catch (_) {}
      this.playYouTubeVideoId(vid, false);
      this.closeYtMusicModal();
    }

    playYouTubeVideoId(vid, autoLiars = false) {
      if (!vid) return;
      if (global.location && global.location.protocol === 'file:') {
        // YouTube bloquea los iframe embebidos desde file:// con Error 153 (sin cabecera Referer)
        this.ytManualActive = false;
        this.ytAutoLiarsActive = false;
        if (!autoLiars && this.dom.ytModalError) {
          this.dom.ytModalError.textContent = 'YouTube bloquea el reproductor desde archivo local (file://). Súbelo a Render (https://) para escucharlo.';
          this.dom.ytModalError.classList.remove('hidden');
        }
        return;
      }
      this.ytManualActive = !autoLiars;
      this.ytAutoLiarsActive = Boolean(autoLiars);
      if (App.Audio) {
        App.Audio.musicOn = false;
        App.Audio.stopAmbientMusic();
      }
      if (this.dom.ytIframeHost && this.dom.ytMiniPlayer) {
        this.dom.ytIframeHost.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&loop=1&playlist=${vid}&rel=0" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
        this.dom.ytMiniPlayer.classList.remove('hidden');
      }
      if (this.dom.btnMusic) {
        this.dom.btnMusic.classList.add('music-on');
        this.dom.btnMusic.title = autoLiars ? "Música de Liar's Bar" : 'Reproduciendo música de YouTube';
      }
    }

    stopYouTubeMusic() {
      this.ytManualActive = false;
      this.ytAutoLiarsActive = false;
      if (this.dom.ytIframeHost) this.dom.ytIframeHost.innerHTML = '';
      if (this.dom.ytMiniPlayer) this.dom.ytMiniPlayer.classList.add('hidden');
    }
  }

  App.showBigWinBanner = function showBigWinBanner(title, amount) {
    const old = document.getElementById('big-win-toast');
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = 'big-win-toast';
    el.className = 'big-win-toast';
    el.innerHTML = `<div class="big-win-toast-title">${String(title || '¡PREMIO!').replace(/</g, '&lt;')}</div><div class="big-win-toast-amt">+${formatEuro(amount)}</div>`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1900);
  };

  document.addEventListener('DOMContentLoaded', () => {
    App.controller = new CasinoController();
  });
})(window);
