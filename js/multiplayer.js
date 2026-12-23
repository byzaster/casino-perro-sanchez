(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});

  const MODE_LABELS = {
    'poker-1v1': 'Póker 1 vs 1',
    'poker-2v2': 'Póker 2 vs 2 (Equipos)',
    'poker-5p': 'Póker hasta 5 jugadores',
    'poker-sng': 'Sit & Go Multijugador',
    roulette: 'Ruleta Compartida',
    blackjack: 'Blackjack 21 Multijugador',
    liarsbar: "Liar's Bar (2–4 amigos)"
  };

  const MP_SESSION_KEY = 'casino_royale_mp_session_v1';

  class MultiplayerClient {
    constructor(callbacks) {
      this.callbacks = callbacks || {}; // { onState(state), onLeave() }
      this.session = null; // { code, playerId, token, engine }
      this.roomState = null;
      this.eventSource = null;
      this.pollTimer = null;
      this.inFlightPoll = false;
    }

    isActive() {
      return Boolean(this.session && this.roomState);
    }

    getModeLabel(mode) {
      return MODE_LABELS[mode] || mode;
    }

    async checkEngine() {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        return data.engine || 'node';
      } catch (_) {
        return null;
      }
    }

    async createRoom(mode, playerName, balance, meta = {}) {
      const engine = await this.checkEngine();
      if (!engine) {
        throw new Error('Servidor multijugador no disponible. Abre la web desde http://127.0.0.1:8765/ o desde tu URL en Render.');
      }

      const res = await fetch('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          playerName,
          balance,
          vault: meta.vault || 0,
          bonusClaimsUsed: meta.bonusClaimsUsed || 0,
          bonusClaimDate: meta.bonusClaimDate || '',
          lastBonusClaimAt: meta.lastBonusClaimAt || 0,
          autoVaultPoker: meta.autoVaultPoker !== false,
          autoVaultRoulette: meta.autoVaultRoulette !== false,
          avatarImg: meta.avatarImg || '',
          fourColorDeck: meta.fourColorDeck !== false,
          accountUsername: meta.accountUsername || '',
          accountToken: meta.accountToken || ''
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo crear la sala.');

      this.startSession({
        code: data.code,
        playerId: data.playerId,
        token: data.token,
        engine
      }, data.state);

      return data.state;
    }

    async joinRoom(code, playerName, balance, meta = {}) {
      const engine = await this.checkEngine();
      if (!engine) {
        throw new Error('Servidor multijugador no disponible. Abre la web desde http://127.0.0.1:8765/ o desde tu URL en Render.');
      }

      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: String(code || '').trim().toUpperCase(),
          playerName,
          balance,
          vault: meta.vault || 0,
          bonusClaimsUsed: meta.bonusClaimsUsed || 0,
          bonusClaimDate: meta.bonusClaimDate || '',
          lastBonusClaimAt: meta.lastBonusClaimAt || 0,
          autoVaultPoker: meta.autoVaultPoker !== false,
          autoVaultRoulette: meta.autoVaultRoulette !== false,
          avatarImg: meta.avatarImg || '',
          accountUsername: meta.accountUsername || '',
          accountToken: meta.accountToken || ''
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo entrar en la sala.');

      this.startSession({
        code: data.code,
        playerId: data.playerId,
        token: data.token,
        engine
      }, data.state);

      return data.state;
    }

    startSession(session, initialState) {
      this.stopTransport();
      this.session = session;
      try {
        sessionStorage.setItem(MP_SESSION_KEY, JSON.stringify(session));
      } catch (_) {}
      this.handleIncomingState(initialState);

      if (session.engine === 'node' && global.EventSource) {
        const qs = `code=${encodeURIComponent(session.code)}&pid=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`;
        this.eventSource = new EventSource(`/api/rooms/stream?${qs}`);
        this.eventSource.onmessage = (ev) => {
          try {
            const parsed = JSON.parse(ev.data);
            this.handleIncomingState(parsed);
          } catch (_) {}
        };
        this.eventSource.onerror = () => {
          // Si SSE falla, pasar a polling automático
          if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
          }
          this.startPolling();
        };
      } else {
        this.startPolling();
      }
    }

    startPolling() {
      if (this.pollTimer || !this.session) return;
      this.pollTimer = setInterval(async () => {
        if (!this.session || this.inFlightPoll) return;
        this.inFlightPoll = true;
        try {
          const { code, playerId, token } = this.session;
          const qs = `code=${encodeURIComponent(code)}&pid=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`;
          const res = await fetch(`/api/rooms/state?${qs}`, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data.state) this.handleIncomingState(data.state);
          }
        } catch (_) {
          // Reintentar en el siguiente ciclo
        } finally {
          this.inFlightPoll = false;
        }
      }, 380);
    }

    stopTransport() {
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }

    handleIncomingState(state) {
      if (!state) return;
      this.roomState = state;
      if (this.callbacks.onState) this.callbacks.onState(state);
    }

    async sendAction(action, payload = {}) {
      if (!this.session) return null;
      try {
        const res = await fetch('/api/rooms/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: this.session.code,
            playerId: this.session.playerId,
            token: this.session.token,
            action,
            payload
          })
        });
        const data = await res.json();
        if (res.ok && data.state) {
          this.handleIncomingState(data.state);
        }
        return data;
      } catch (_) {
        return null;
      }
    }

    async tryRestoreSession() {
      try {
        const raw = sessionStorage.getItem(MP_SESSION_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw);
        if (!saved || !saved.code || !saved.playerId || !saved.token) return null;
        const engine = await this.checkEngine();
        if (!engine) return null;
        const qs = `code=${encodeURIComponent(saved.code)}&pid=${encodeURIComponent(saved.playerId)}&token=${encodeURIComponent(saved.token)}`;
        const res = await fetch(`/api/rooms/state?${qs}`, { cache: 'no-store' });
        if (!res.ok) {
          sessionStorage.removeItem(MP_SESSION_KEY);
          return null;
        }
        const data = await res.json();
        if (data.state) {
          this.startSession({ ...saved, engine }, data.state);
          return data.state;
        }
      } catch (_) {}
      return null;
    }

    leaveRoom() {
      const prevSession = this.session;
      this.stopTransport();
      this.session = null;
      this.roomState = null;
      try {
        sessionStorage.removeItem(MP_SESSION_KEY);
      } catch (_) {}
      if (prevSession) {
        fetch('/api/rooms/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: prevSession.code,
            playerId: prevSession.playerId,
            token: prevSession.token,
            action: 'leave_room',
            payload: {}
          })
        }).catch(() => {});
      }
      if (this.callbacks.onLeave) this.callbacks.onLeave();
    }
  }

  class VoiceChat {
    constructor() {
      this.enabled = false;
      this.muted = false;
      this.localStream = null;
      this.peers = new Map();
      this.seenSignals = new Set();
      this.audioEls = new Map();
    }

    async toggleVoice(mpClient) {
      if (this.enabled) {
        this.stop(mpClient);
        return false;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Tu navegador o enlace actual no permite acceso al micrófono (requiere HTTPS).');
      }
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.enabled = true;
      this.muted = false;
      if (mpClient) mpClient.sendAction('voice_join', {});
      return true;
    }

    toggleMute() {
      if (!this.localStream) return false;
      this.muted = !this.muted;
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = !this.muted;
      });
      return this.muted;
    }

    stop(mpClient) {
      const wasEnabled = this.enabled;
      this.enabled = false;
      this.muted = false;
      this.peers.forEach((pc) => {
        try { pc.close(); } catch (_) {}
      });
      this.peers.clear();
      this.audioEls.forEach((el) => {
        try { el.remove(); } catch (_) {}
      });
      this.audioEls.clear();
      this.seenSignals.clear();
      if (this.localStream) {
        this.localStream.getTracks().forEach((t) => t.stop());
        this.localStream = null;
      }
      if (wasEnabled && mpClient && mpClient.isActive()) {
        mpClient.sendAction('voice_leave', {});
      }
    }

    createPeer(peerId, mpClient) {
      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      });
      if (this.localStream) {
        this.localStream.getTracks().forEach((t) => pc.addTrack(t, this.localStream));
      }
      pc.onicecandidate = (e) => {
        if (e.candidate && mpClient && mpClient.isActive()) {
          mpClient.sendAction('voice_signal', { toId: peerId, kind: 'ice', data: e.candidate });
        }
      };
      pc.ontrack = (e) => {
        let el = this.audioEls.get(peerId);
        if (!el) {
          el = document.createElement('audio');
          el.autoplay = true;
          el.playsInline = true;
          document.body.appendChild(el);
          this.audioEls.set(peerId, el);
        }
        if (e.streams && e.streams[0]) el.srcObject = e.streams[0];
      };
      this.peers.set(peerId, pc);
      return pc;
    }

    async handleRoomState(roomState, mpClient) {
      if (!this.enabled || !roomState || !mpClient) return;
      const voicePeers = new Set(Array.isArray(roomState.voicePeers) ? roomState.voicePeers : []);
      const youId = roomState.youId;

      // Limpiar peers desconectados de voz
      for (const [pid, pc] of this.peers.entries()) {
        if (!voicePeers.has(pid)) {
          try { pc.close(); } catch (_) {}
          this.peers.delete(pid);
          const el = this.audioEls.get(pid);
          if (el) { try { el.remove(); } catch (_) {} this.audioEls.delete(pid); }
        }
      }

      // Iniciar ofertas hacia nuevos compañeros (desempate determinista por ID)
      for (const pid of voicePeers) {
        if (pid === youId || this.peers.has(pid)) continue;
        if (String(youId) < String(pid)) {
          try {
            const pc = this.createPeer(pid, mpClient);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            mpClient.sendAction('voice_signal', { toId: pid, kind: 'offer', data: offer });
          } catch (_) {}
        }
      }

      // Procesar señales entrantes
      const sigs = Array.isArray(roomState.voiceSignals) ? roomState.voiceSignals : [];
      for (const sig of sigs) {
        if (!sig || !sig.id || this.seenSignals.has(sig.id)) continue;
        this.seenSignals.add(sig.id);
        if (this.seenSignals.size > 150) this.seenSignals.clear();
        const fromId = sig.fromId;
        if (!fromId || fromId === youId) continue;

        try {
          if (sig.kind === 'offer' && sig.data) {
            const pc = this.peers.get(fromId) || this.createPeer(fromId, mpClient);
            await pc.setRemoteDescription(new RTCSessionDescription(sig.data));
            const ans = await pc.createAnswer();
            await pc.setLocalDescription(ans);
            mpClient.sendAction('voice_signal', { toId: fromId, kind: 'answer', data: ans });
          } else if (sig.kind === 'answer' && sig.data) {
            const pc = this.peers.get(fromId);
            if (pc) await pc.setRemoteDescription(new RTCSessionDescription(sig.data));
          } else if (sig.kind === 'ice' && sig.data) {
            const pc = this.peers.get(fromId);
            if (pc) await pc.addIceCandidate(new RTCIceCandidate(sig.data));
          }
        } catch (_) {}
      }
    }
  }

  App.VoiceChat = VoiceChat;
  App.MultiplayerClient = MultiplayerClient;
})(window);
