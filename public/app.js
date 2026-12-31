(() => {
  const E = window.TienLenEngine;
  const socket = io();

  // Persistent identity for seamless reconnect
  let myPlayerId = localStorage.getItem('tl_player_id') || '';
  let myName = localStorage.getItem('tl_player_name') || '';
  let roomState = null;
  let selectedIds = new Set();
  let sortMode = 'POWER'; // POWER | GROUP | SUIT | CUSTOM
  let customHandOrder = []; // cardIds in user's manual drag-and-drop order
  let activeDrag = null; // window-level drag state (prevents orphaned ghosts)
  let pendingHandRerender = false;
  let soundEnabled = true;
  let timerRaf = null;
  let lastEventSignature = '';
  let lastTableSignature = '';
  let lastDealtRound = 0;
  let isDealingVisual = false;
  let activeThrowPicker = null;
  let summaryDelayTimer = null;
  let summaryShownForRound = 0;
  let wasMyTurn = false;
  let lastTickSec = -1;
  let hintCycle = { key: '', index: -1, list: [] };

  // Rich Casino-Grade Web Audio Sound Engine (filtered paper snap, wood knock, marimba, brassy chop, victory fanfare)
  let audioCtx = null;
  let noiseBuffer = null;

  function getAudioCtx() {
    if (!soundEnabled) return null;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (!noiseBuffer) {
        const len = Math.floor(audioCtx.sampleRate * 0.25);
        noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playNoiseBurst({ duration = 0.045, freq = 2200, q = 1.2, gainVal = 0.14, delay = 0, filterType = 'bandpass' } = {}) {
    const ctx = getAudioCtx();
    if (!ctx || !noiseBuffer) return;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.01);
  }

  function playTone(freq, duration, type = 'triangle', gainVal = 0.09, delay = 0, slideTo = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const sfx = {
    deal: () => {
      // Crisp 10-card riffle-deal flutter synced with visual dealing animation
      for (let i = 0; i < 10; i++) {
        const d = i * 0.052;
        playNoiseBurst({ duration: 0.032, freq: 2100 + i * 130, q: 1.5, gainVal: 0.14, delay: d });
        playTone(260 + i * 24, 0.04, 'triangle', 0.045, d, 160);
      }
    },
    select: () => {
      // Crisp tactile card snap
      playNoiseBurst({ duration: 0.024, freq: 3800, q: 2.2, gainVal: 0.12 });
      playTone(860, 0.04, 'sine', 0.055, 0, 540);
    },
    play: (count = 1, isTwo = false) => {
      // Tactile felt slap + ascending pentatonic sparkle for combos + deep punch for Heo (2)
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      const n = Math.min(Math.max(count, 1), 6);
      for (let i = 0; i < n; i++) {
        const d = i * 0.048;
        playNoiseBurst({ duration: 0.06, freq: 1650 + i * 190, q: 1.0, gainVal: 0.21, delay: d });
        playTone(isTwo ? 110 : 140 + i * 12, 0.085, 'triangle', isTwo ? 0.16 : 0.13, d, 58);
        if (n >= 2) {
          playTone(scale[i % scale.length], 0.16, 'sine', 0.075, d + 0.01);
        }
      }
      if (isTwo) {
        playTone(392, 0.14, 'triangle', 0.09, 0.03, 523.25);
      }
    },
    pass: () => {
      // Realistic wooden table double-knock ("tok-tok")
      [0, 0.085].forEach((d, idx) => {
        playTone(idx === 0 ? 300 : 255, 0.055, 'triangle', 0.13, d, 130);
        playNoiseBurst({ duration: 0.026, freq: 950, q: 2.4, gainVal: 0.1, delay: d });
      });
    },
    myTurn: () => {
      // Warm marimba bell chime (C6 -> E6)
      playTone(1046.5, 0.16, 'sine', 0.09, 0);
      playTone(1318.5, 0.24, 'sine', 0.1, 0.095);
    },
    huongSai: () => {
      [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => playTone(f, 0.18, 'sine', 0.08, i * 0.065));
    },
    tick: () => {
      playNoiseBurst({ duration: 0.018, freq: 3000, q: 3.5, gainVal: 0.08 });
      playTone(1100, 0.03, 'triangle', 0.045);
    },
    chop: () => {
      playTone(110, 0.32, 'sawtooth', 0.17, 0, 40);
      playTone(220, 0.24, 'triangle', 0.13, 0, 75);
      playNoiseBurst({ duration: 0.18, freq: 2200, q: 0.7, gainVal: 0.28, delay: 0.01, filterType: 'highpass' });
      [329.63, 392.0, 493.88, 659.25].forEach((f, i) =>
        playTone(f, 0.3, 'triangle', 0.11, 0.05 + i * 0.045)
      );
    },
    throwWhoosh: () => {
      playNoiseBurst({ duration: 0.18, freq: 1100, q: 1.4, gainVal: 0.12 });
      playTone(480, 0.2, 'sine', 0.05, 0, 220);
    },
    impactBomb: () => {
      playTone(95, 0.42, 'sawtooth', 0.2, 0, 28);
      playTone(62, 0.48, 'sine', 0.22, 0, 24);
      playNoiseBurst({ duration: 0.24, freq: 520, q: 0.6, gainVal: 0.3, filterType: 'lowpass' });
      playNoiseBurst({ duration: 0.14, freq: 1800, q: 0.8, gainVal: 0.18, delay: 0.02 });
    },
    impactSplat: () => {
      playNoiseBurst({ duration: 0.14, freq: 880, q: 1.1, gainVal: 0.22 });
      playTone(340, 0.12, 'triangle', 0.12, 0, 95);
      playTone(190, 0.1, 'sine', 0.09, 0.04, 70);
    },
    impactSlap: () => {
      playNoiseBurst({ duration: 0.09, freq: 2400, q: 0.9, gainVal: 0.28 });
      playTone(260, 0.09, 'sawtooth', 0.12, 0, 85);
    },
    impactRose: () => {
      [880, 1108.73, 1318.5, 1760].forEach((f, i) => playTone(f, 0.24, 'sine', 0.08, i * 0.065));
    },
    impactBeer: () => {
      playTone(2350, 0.22, 'sine', 0.09, 0);
      playTone(3520, 0.18, 'sine', 0.06, 0.02);
      playTone(2680, 0.24, 'sine', 0.08, 0.07);
    },
    win: () => {
      const chords = [
        [523.25, 659.25, 783.99],
        [587.33, 739.99, 880.0],
        [659.25, 783.99, 987.77],
        [523.25, 783.99, 1046.5, 1318.5],
      ];
      chords.forEach((notes, ci) => {
        const d = ci * 0.12;
        const dur = ci === chords.length - 1 ? 0.52 : 0.16;
        notes.forEach((f) => playTone(f, dur, 'triangle', 0.08, d));
      });
    },
    lose: () => {
      [392.0, 369.99, 349.23, 311.13].forEach((f, i) =>
        playTone(f, i === 3 ? 0.4 : 0.15, 'triangle', 0.085, i * 0.13)
      );
    },
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  // Elements
  const topBar = $('topBar');
  const viewHub = $('viewHub');
  const viewHome = $('viewHome');
  const viewLobby = $('viewLobby');
  const viewGame = $('viewGame');

  const inputName = $('inputName');
  const inputRoomCode = $('inputRoomCode');
  const selectBet = $('selectBet');
  const homeError = $('homeError');

  let selectedGame = 'tienlen';
  let currentPreRoomView = 'HUB'; // HUB | ENTRY

  inputName.value = myName;

  // Pre-fill room code from URL query (?room=48291 or ?game=caro/xidach/loto&room=...)
  const urlParams = new URLSearchParams(window.location.search);
  const urlGame = urlParams.get('game');
  const urlRoom = urlParams.get('room');
  if (urlGame === 'caro') {
    selectedGame = 'caro';
    currentPreRoomView = 'CARO';
  } else if (urlGame === 'xidach') {
    selectedGame = 'xidach';
    currentPreRoomView = 'XIDACH';
  } else if (urlGame === 'loto') {
    selectedGame = 'loto';
    currentPreRoomView = 'LOTO';
  } else if (urlGame === 'cotuong') {
    selectedGame = 'cotuong';
    currentPreRoomView = 'COTUONG';
  } else if (urlGame === 'wheel') {
    selectedGame = 'wheel';
    currentPreRoomView = 'WHEEL';
  } else if (urlGame === 'covua') {
    selectedGame = 'covua';
    currentPreRoomView = 'COVUA';
  } else if (urlGame === 'masoi') {
    selectedGame = 'masoi';
    currentPreRoomView = 'MASOI';
  } else if (urlRoom) {
    inputRoomCode.value = urlRoom.replace(/\D/g, '').slice(0, 6);
    currentPreRoomView = 'ENTRY';
  }

  // Only allow digits in room code input
  inputRoomCode.addEventListener('input', () => {
    inputRoomCode.value = inputRoomCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function showHomeError(msg) {
    homeError.textContent = msg;
    homeError.classList.remove('hidden');
  }

  function copyInviteLink() {
    if (!roomState) return;
    const url = `${window.location.origin}/?room=${roomState.code}`;
    navigator.clipboard.writeText(url).then(
      () => showToast(`Đã copy link mời phòng ${roomState.code}!`),
      () => showToast(`Mã phòng của bạn: ${roomState.code}`)
    );
  }

  function copyRoomCode() {
    if (!roomState) return;
    navigator.clipboard.writeText(roomState.code).then(
      () => showToast(`Đã copy mã phòng: ${roomState.code}`),
      () => showToast(`Mã phòng: ${roomState.code}`)
    );
  }

  // Game Nhóm Hub tiles (tap a tile to reveal its inline "▶ Chơi" button; tapping another reverts the previous tile to its logo)
  const GAME_LABELS = {
    tienlen: 'Tiến Lên',
    caro: 'Cờ Caro',
    xidach: 'Xì Dách',
    loto: 'Lô Tô',
    cotuong: 'Cờ Tướng',
    wheel: 'Vòng Quay',
    covua: 'Cờ Vua',
    masoi: 'Ma Sói',
  };

  function resetHubSelection() {
    document.querySelectorAll('.game-tile').forEach((t) => t.classList.remove('active'));
  }

  function enterSelectedGame(g) {
    selectedGame = g;
    if (g === 'caro') {
      currentPreRoomView = 'CARO';
      render();
      if (window.CaroApp) window.CaroApp.openEntry();
      return;
    }
    if (g === 'xidach') {
      currentPreRoomView = 'XIDACH';
      render();
      if (window.XiDachApp) window.XiDachApp.openEntry();
      return;
    }
    if (g === 'loto') {
      currentPreRoomView = 'LOTO';
      render();
      if (window.LotoApp) window.LotoApp.openEntry();
      return;
    }
    if (g === 'cotuong') {
      currentPreRoomView = 'COTUONG';
      render();
      if (window.CoTuongApp) window.CoTuongApp.openEntry();
      return;
    }
    if (g === 'wheel') {
      currentPreRoomView = 'WHEEL';
      render();
      if (window.WheelApp) window.WheelApp.open();
      return;
    }
    if (g === 'covua') {
      currentPreRoomView = 'COVUA';
      render();
      if (window.CoVuaApp) window.CoVuaApp.openEntry();
      return;
    }
    if (g === 'masoi') {
      currentPreRoomView = 'MASOI';
      render();
      if (window.MaSoiApp) window.MaSoiApp.openEntry();
      return;
    }
    currentPreRoomView = 'ENTRY';
    render();
    inputName.focus();
  }

  document.querySelectorAll('.game-tile').forEach((tile) => {
    const playBtn = tile.querySelector('.game-tile-play-btn');
    if (playBtn) {
      playBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const g = tile.dataset.game;
        if (GAME_LABELS[g]) enterSelectedGame(g);
      });
    }

    const handleTileActivate = () => {
      const g = tile.dataset.game;
      if (!GAME_LABELS[g]) {
        resetHubSelection();
        showToast('Game này đang được phát triển và sẽ sớm mở trong Game Nhóm!');
        return;
      }
      if (tile.classList.contains('active')) {
        return;
      }
      selectedGame = g;
      resetHubSelection();
      tile.classList.add('active');
    };

    tile.addEventListener('click', handleTileActivate);
    tile.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (tile.classList.contains('active') && GAME_LABELS[tile.dataset.game]) {
          enterSelectedGame(tile.dataset.game);
        } else {
          handleTileActivate();
        }
      }
    });
  });

  // Shared Fullscreen Manager (all 3 games: Tiến Lên, Cờ Caro, Xì Dách)
  let fsPromptDismissed = false;
  let fsRequestedLandscape = false;
  const mobileFsOverlay = $('mobileFsOverlay');

  function isMobileDevice() {
    return window.matchMedia('(max-width: 900px)').matches || window.matchMedia('(pointer: coarse)').matches;
  }

  function updateFullscreenButtons() {
    const isFs = Boolean(document.fullscreenElement);
    ['btnFullscreen', 'btnCaroFullscreen', 'btnXdFullscreen', 'btnLtFullscreen', 'btnCtFullscreen', 'btnWhFullscreen', 'btnCvFullscreen', 'btnMsFullscreen'].forEach((id) => {
      const btn = $(id);
      if (!btn) return;
      btn.textContent = isFs ? '↩ Thu nhỏ' : '⛶';
      btn.title = isFs ? 'Thoát toàn màn hình' : 'Mở toàn màn hình';
      btn.classList.toggle('btn-fs-active', isFs);
    });
    if (isFs && mobileFsOverlay) {
      mobileFsOverlay.classList.add('hidden');
    }
  }

  async function enterFullscreen(preferLandscape = false) {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      if (preferLandscape && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    } catch (_) {
      showToast('Trình duyệt không hỗ trợ tự khóa toàn màn hình — bạn xoay ngang máy để chơi nhé!');
    } finally {
      if (mobileFsOverlay) mobileFsOverlay.classList.add('hidden');
      updateFullscreenButtons();
    }
  }

  async function exitFullscreen() {
    try {
      if (screen.orientation && screen.orientation.unlock) {
        try { screen.orientation.unlock(); } catch (_) {}
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch (_) {}
    updateFullscreenButtons();
  }

  async function toggleFullscreen(preferLandscape = false) {
    if (document.fullscreenElement) await exitFullscreen();
    else await enterFullscreen(preferLandscape);
  }

  function maybeShowMobileFullscreenPrompt(preferLandscape = false) {
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    if (!mobileFsOverlay) return;
    if (fsPromptDismissed || document.fullscreenElement || !isMobileDevice()) return;
    if (!document.documentElement.requestFullscreen) return;
    fsRequestedLandscape = preferLandscape;
    mobileFsOverlay.classList.remove('hidden');
  }

  function hideMobileFullscreenPrompt() {
    if (mobileFsOverlay) mobileFsOverlay.classList.add('hidden');
  }

  document.addEventListener('fullscreenchange', updateFullscreenButtons);
  $('btnMobileFsEnter').addEventListener('click', () => {
    fsPromptDismissed = true;
    enterFullscreen(fsRequestedLandscape);
  });
  $('btnMobileFsSkip').addEventListener('click', () => {
    fsPromptDismissed = true;
    hideMobileFullscreenPrompt();
  });

  // Shared bridge for sibling games (Cờ Caro, Xì Dách, etc.)
  window.GameHub = {
    socket,
    showToast,
    sfx,
    toggleFullscreen,
    maybeShowMobileFullscreenPrompt,
    hideMobileFullscreenPrompt,
    getSoundEnabled: () => soundEnabled,
    toggleSound: () => {
      soundEnabled = !soundEnabled;
      $('btnSound').textContent = soundEnabled ? '🔊' : '🔇';
      const caroSound = $('btnCaroSound');
      if (caroSound) caroSound.textContent = soundEnabled ? '🔊' : '🔇';
      const xdSound = $('btnXdSound');
      if (xdSound) xdSound.textContent = soundEnabled ? '🔊' : '🔇';
      const ltSound = $('btnLtSound');
      if (ltSound) ltSound.textContent = soundEnabled ? '🔊' : '🔇';
      const ctSound = $('btnCtSound');
      if (ctSound) ctSound.textContent = soundEnabled ? '🔊' : '🔇';
      const whSound = $('btnWhSound');
      if (whSound) whSound.textContent = soundEnabled ? '🔊' : '🔇';
      const cvSound = $('btnCvSound');
      if (cvSound) cvSound.textContent = soundEnabled ? '🔊' : '🔇';
      const msSound = $('btnMsSound');
      if (msSound) msSound.textContent = soundEnabled ? '🔊' : '🔇';
      return soundEnabled;
    },
    returnToHub: () => {
      hideMobileFullscreenPrompt();
      resetHubSelection();
      currentPreRoomView = 'HUB';
      history.replaceState(null, '', '/');
      render();
    },
  };

  $('btnBackToHub').addEventListener('click', () => {
    resetHubSelection();
    currentPreRoomView = 'HUB';
    homeError.classList.add('hidden');
    history.replaceState(null, '', '/');
    render();
  });

  // Initial render (shows Hub or jumps to Entry if ?room= invite link)
  render();

  // --- HOME ACTIONS ---
  $('btnCreateRoom').addEventListener('click', () => {
    const name = inputName.value.trim();
    if (!name) return showHomeError('Vui lòng nhập tên của bạn.');
    localStorage.setItem('tl_player_name', name);
    homeError.classList.add('hidden');
    const settings = {
      mode: $('createMode').value,
      endMode: $('createEndMode').value,
      turnSeconds: Number($('createTurnSec').value),
      enableInstantWin: $('createInstantWin').checked,
      enableCong: $('createCong').checked,
      enableThoi: $('createThoi').checked,
    };
    socket.emit('create_room', { name, playerId: myPlayerId, bet: Number(selectBet.value), settings }, (res) => {
      if (!res || !res.ok) return showHomeError(res?.error || 'Không thể tạo phòng.');
      myPlayerId = res.playerId;
      localStorage.setItem('tl_player_id', myPlayerId);
      history.replaceState(null, '', `/?room=${res.roomCode}`);
    });
  });

  $('btnJoinRoom').addEventListener('click', () => {
    const name = inputName.value.trim();
    const roomCode = inputRoomCode.value.trim().toUpperCase();
    if (!name) return showHomeError('Vui lòng nhập tên của bạn.');
    if (!roomCode) return showHomeError('Vui lòng nhập mã phòng.');
    localStorage.setItem('tl_player_name', name);
    homeError.classList.add('hidden');
    socket.emit('join_room', { name, roomCode, playerId: myPlayerId }, (res) => {
      if (!res || !res.ok) return showHomeError(res?.error || 'Không thể vào phòng.');
      myPlayerId = res.playerId;
      localStorage.setItem('tl_player_id', myPlayerId);
      history.replaceState(null, '', `/?room=${res.roomCode}`);
    });
  });

  // --- TOP BAR & MODALS ---
  $('btnCopyCode').addEventListener('click', copyRoomCode);
  $('btnCopyLink').addEventListener('click', copyInviteLink);
  $('btnLobbyCopyLink').addEventListener('click', copyInviteLink);

  $('btnRules').addEventListener('click', () => $('modalRules').classList.remove('hidden'));
  $('btnHomeRules').addEventListener('click', () => $('modalRules').classList.remove('hidden'));
  $('btnCloseRules').addEventListener('click', () => $('modalRules').classList.add('hidden'));
  $('modalRules').addEventListener('click', (e) => {
    if (e.target === $('modalRules')) $('modalRules').classList.add('hidden');
  });

  $('btnSound').addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    $('btnSound').textContent = soundEnabled ? '🔊' : '🔇';
  });

  $('btnFullscreen').addEventListener('click', () => toggleFullscreen(true));

  $('btnLeave').addEventListener('click', () => {
    socket.emit('leave_room');
    roomState = null;
    selectedIds.clear();
    history.replaceState(null, '', '/');
    render();
  });

  // --- LOBBY ACTIONS ---
  $('btnAddBot').addEventListener('click', () => {
    socket.emit('add_bot', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  function emitLobbySettingsUpdate() {
    socket.emit(
      'update_settings',
      {
        bet: Number($('lobbyBetSelect').value),
        settings: {
          mode: $('lobbyModeSelect').value,
          endMode: $('lobbyEndModeSelect').value,
          turnSeconds: Number($('lobbyTurnSecSelect').value),
          enableInstantWin: $('lobbyInstantWin').checked,
          enableCong: $('lobbyCong').checked,
          enableThoi: $('lobbyThoi').checked,
        },
      },
      (res) => {
        if (res && !res.ok) showToast(res.error);
      }
    );
  }

  ['lobbyBetSelect', 'lobbyModeSelect', 'lobbyEndModeSelect', 'lobbyTurnSecSelect', 'lobbyInstantWin', 'lobbyCong', 'lobbyThoi'].forEach(
    (id) => $(id).addEventListener('change', emitLobbySettingsUpdate)
  );

  $('btnStartGame').addEventListener('click', () => {
    socket.emit('start_game', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('btnNextRound').addEventListener('click', () => {
    socket.emit('start_game', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('btnBackLobby').addEventListener('click', () => {
    socket.emit('return_lobby', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  // --- GAMEPLAY ACTIONS ---
  const SORT_CYCLE = ['POWER', 'GROUP', 'SUIT'];
  const SORT_LABELS = {
    POWER: '⇅ Xếp: Giá trị',
    GROUP: '⇅ Xếp: Theo bộ',
    SUIT: '⇅ Xếp: Theo nước',
    CUSTOM: '⇅ Xếp: Tự xếp',
  };

  $('btnSort').addEventListener('click', () => {
    const idx = SORT_CYCLE.indexOf(sortMode);
    sortMode = SORT_CYCLE[(idx + 1) % SORT_CYCLE.length];
    customHandOrder = [];
    $('btnSort').textContent = SORT_LABELS[sortMode];
    sfx.select();
    renderHand();
  });

  $('btnClear').addEventListener('click', () => {
    selectedIds.clear();
    renderHand();
    updateSelectionUI();
  });

  $('btnHint').addEventListener('click', () => {
    if (!roomState || !roomState.game) return;
    const g = roomState.game;
    const me = roomState.players.find((p) => p.id === roomState.viewerId);
    const isMyTurn = g.turnPlayerId === roomState.viewerId;

    const cycleKey = `${roomState.roundNumber}:${g.tableCombo ? g.tableCombo.cards.map((c) => c.id).join(',') : 'OPEN'}:${g.myHand.map((c) => c.id).join(',')}`;

    if (hintCycle.key !== cycleKey) {
      const mode = roomState.settings?.mode || 'NAM';
      const raw = E.findPlayableCombos(g.myHand, g.tableCombo, {
        isPassedInRound: !isMyTurn || me?.passed,
        mustContainCardId: g.mustContainCardId,
        mode,
      });

      // Deduplicate by exact card IDs
      const seen = new Set();
      const unique = [];
      for (const item of raw) {
        const sig = item.combo.cards.map((c) => c.id).join(',');
        if (!seen.has(sig)) {
          seen.add(sig);
          unique.push(item);
        }
      }

      // Rank frequencies in hand so Hint avoids breaking pairs/triples/quads unnecessarily
      const rankFreq = {};
      g.myHand.forEach((c) => (rankFreq[c.rank] = (rankFreq[c.rank] || 0) + 1));

      if (!g.tableCombo) {
        // Opening a new round: prefer non-2 longer combos first (Sảnh / Đôi thông / Sám / Đôi), then low singles
        unique.sort((a, b) => {
          const aTwo = a.combo.cards.some((c) => c.rank === 12) ? 1 : 0;
          const bTwo = b.combo.cards.some((c) => c.rank === 12) ? 1 : 0;
          if (aTwo !== bTwo) return aTwo - bTwo;
          const aQuad = a.combo.type === 'QUAD' ? 1 : 0;
          const bQuad = b.combo.type === 'QUAD' ? 1 : 0;
          if (aQuad !== bQuad) return aQuad - bQuad;
          if (b.combo.length !== a.combo.length) return b.combo.length - a.combo.length;
          return a.combo.power - b.combo.power;
        });
      } else {
        // Responding: chops first, then avoid breaking bigger groups, then smallest winning power
        unique.sort((a, b) => {
          if (a.isChop !== b.isChop) return a.isChop ? -1 : 1;
          const aBreaks = a.combo.type === 'SINGLE' && rankFreq[a.combo.rank] > 1 ? 1 : 0;
          const bBreaks = b.combo.type === 'SINGLE' && rankFreq[b.combo.rank] > 1 ? 1 : 0;
          if (aBreaks !== bBreaks) return aBreaks - bBreaks;
          return a.combo.power - b.combo.power;
        });
      }

      hintCycle = { key: cycleKey, index: -1, list: unique };
    }

    if (hintCycle.list.length === 0) {
      showToast('Không có bộ bài nào chặn được — bạn nên Bỏ lượt.');
      return;
    }

    hintCycle.index = (hintCycle.index + 1) % hintCycle.list.length;
    const pick = hintCycle.list[hintCycle.index];
    selectedIds = new Set(pick.combo.cards.map((c) => c.id));
    sfx.select();
    renderHand();
    updateSelectionUI();

    const total = hintCycle.list.length;
    showToast(
      `💡 Gợi ý ${hintCycle.index + 1}/${total}: ${pick.combo.label}${total > 1 ? ' (bấm tiếp để đổi bộ)' : ''}`
    );
  });

  $('btnPass').addEventListener('click', () => {
    socket.emit('pass_turn', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
      else sfx.pass();
    });
  });

  $('btnPlay').addEventListener('click', () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return showToast('Hãy chọn bài trước khi đánh.');
    socket.emit('play_cards', { cardIds: ids }, (res) => {
      if (res && !res.ok) {
        showToast(res.error);
      } else {
        selectedIds.clear();
      }
    });
  });

  // --- SOCKET EVENTS ---
  socket.on('room_state', (state) => {
    const prevEvent = roomState?.game?.lastEvent?.text;
    roomState = state;

    // Clean selectedIds of cards no longer in hand
    if (state.game?.myHand) {
      const validIds = new Set(state.game.myHand.map((c) => c.id));
      for (const id of Array.from(selectedIds)) {
        if (!validIds.has(id)) selectedIds.delete(id);
      }
    } else {
      selectedIds.clear();
    }

    // Play contextual SFX on new events
    const ev = state.game?.lastEvent;
    const sig = ev ? `${state.roundNumber}:${ev.type}:${ev.text}` : '';
    if (ev && sig !== lastEventSignature && ev.text !== prevEvent) {
      lastEventSignature = sig;
      if (ev.type === 'ROUND_START') sfx.deal();
      else if (ev.type === 'CHOP') sfx.chop();
      else if (ev.type === 'PLAY') {
        const isTwo = state.game?.tableCombo?.rank === 12;
        sfx.play(state.game?.tableCombo?.length || 1, isTwo);
      } else if (ev.type === 'PASS') sfx.pass();
      else if (ev.type === 'HUONG_SAI') sfx.huongSai();
      else if (ev.type === 'CONG') sfx.lose();
      else if (ev.type === 'FINISH' || ev.type === 'INSTANT_WIN') sfx.win();
    }

    // Chime gently when turn transitions to YOU
    const isNowMyTurn = state.status === 'PLAYING' && state.game?.turnPlayerId === state.viewerId;
    if (isNowMyTurn && !wasMyTurn) {
      lastTickSec = -1;
      sfx.myTurn();
    }
    wasMyTurn = isNowMyTurn;

    render();
  });

  const THROW_META = {
    bomb: { icon: '💣', impact: '💥', label: 'BÙM!', shake: true, sound: () => sfx.impactBomb() },
    egg: { icon: '🥚', impact: '🍳', label: 'BẸP!', shake: true, sound: () => sfx.impactSplat() },
    tomato: { icon: '🍅', impact: '🔴', label: 'TÓE!', shake: true, sound: () => sfx.impactSplat() },
    slipper: { icon: '🩴', impact: '💫', label: 'BỐP!', shake: true, sound: () => sfx.impactSlap() },
    rose: { icon: '🌹', impact: '✨💖', label: 'Tặng hoa!', shake: false, sound: () => sfx.impactRose() },
    beer: { icon: '🍻', impact: '🥂✨', label: 'Dzô!', shake: false, sound: () => sfx.impactBeer() },
  };

  function getPointInFelt(el) {
    const felt = document.querySelector('.table-felt');
    if (!felt || !el) return { x: 200, y: 150 };
    const fRect = felt.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const isRotated =
      document.body.classList.contains('in-game-mode') &&
      window.matchMedia('(max-width: 900px) and (orientation: portrait)').matches;
    if (isRotated) {
      return {
        x: cy - fRect.top,
        y: fRect.right - cx,
      };
    }
    return {
      x: cx - fRect.left,
      y: cy - fRect.top,
    };
  }

  function closeThrowPicker() {
    if (activeThrowPicker) {
      activeThrowPicker.remove();
      activeThrowPicker = null;
    }
  }

  function openThrowPicker(targetPlayer, seatEl) {
    closeThrowPicker();
    const felt = document.querySelector('.table-felt');
    if (!felt) return;
    const pt = getPointInFelt(seatEl);
    const picker = document.createElement('div');
    picker.className = 'throw-picker';
    // Clamp inside felt so it never clips off-edge
    const clampedX = Math.max(120, Math.min(felt.clientWidth - 120, pt.x));
    const clampedY = Math.max(55, Math.min(felt.clientHeight - 75, pt.y + 42));
    picker.style.left = `${clampedX}px`;
    picker.style.top = `${clampedY}px`;
    picker.innerHTML = `
      <div class="throw-picker-title">Ném ${escapeHtml(targetPlayer.name)}</div>
      <div class="throw-picker-row">
        <button class="throw-item-btn" data-item="bomb" title="Ném Bom">💣</button>
        <button class="throw-item-btn" data-item="egg" title="Ném Trứng">🥚</button>
        <button class="throw-item-btn" data-item="tomato" title="Ném Cà chua">🍅</button>
        <button class="throw-item-btn" data-item="slipper" title="Ném Dép">🩴</button>
        <button class="throw-item-btn" data-item="rose" title="Tặng Hoa">🌹</button>
        <button class="throw-item-btn" data-item="beer" title="Cụng Ly">🍻</button>
      </div>
    `;
    picker.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('.throw-item-btn');
      if (!btn) return;
      const item = btn.dataset.item;
      socket.emit('throw_item', { targetId: targetPlayer.id, item }, (res) => {
        if (res && !res.ok) showToast(res.error);
      });
      closeThrowPicker();
    });
    felt.appendChild(picker);
    activeThrowPicker = picker;
  }

  document.addEventListener('click', () => closeThrowPicker());

  socket.on('item_thrown', ({ fromId, targetId, item }) => {
    const meta = THROW_META[item];
    const felt = document.querySelector('.table-felt');
    if (!meta || !felt) return;
    const fromEl = document.querySelector(`[data-player-id="${fromId}"]`);
    const targetEl = document.querySelector(`[data-player-id="${targetId}"]`);
    if (!fromEl || !targetEl) return;

    const start = getPointInFelt(fromEl);
    const end = getPointInFelt(targetEl);
    const midX = (start.x + end.x) / 2;
    const midY = Math.min(start.y, end.y) - 55;

    sfx.throwWhoosh();

    const proj = document.createElement('div');
    proj.className = 'flying-item';
    proj.textContent = meta.icon;
    proj.style.left = `${start.x}px`;
    proj.style.top = `${start.y}px`;
    felt.appendChild(proj);

    const anim = proj.animate(
      [
        { left: `${start.x}px`, top: `${start.y}px`, transform: 'translate(-50%, -50%) scale(0.7) rotate(0deg)' },
        { left: `${midX}px`, top: `${midY}px`, transform: 'translate(-50%, -50%) scale(1.25) rotate(220deg)' },
        { left: `${end.x}px`, top: `${end.y}px`, transform: 'translate(-50%, -50%) scale(1.0) rotate(480deg)' },
      ],
      { duration: 520, easing: 'cubic-bezier(0.25, 0.8, 0.35, 1)' }
    );

    anim.onfinish = () => {
      proj.remove();
      meta.sound();

      if (meta.shake) {
        targetEl.classList.remove('seat-hit');
        void targetEl.offsetWidth;
        targetEl.classList.add('seat-hit');
        setTimeout(() => targetEl.classList.remove('seat-hit'), 450);
      }

      const burst = document.createElement('div');
      burst.className = 'impact-burst';
      burst.style.left = `${end.x}px`;
      burst.style.top = `${end.y}px`;
      burst.innerHTML = `<span>${meta.impact}</span><span class="impact-label">${meta.label}</span>`;
      felt.appendChild(burst);
      setTimeout(() => burst.remove(), 980);
    };
  });

  function playDealAnimation() {
    const felt = document.querySelector('.table-felt');
    if (!felt) return;
    const centerX = felt.clientWidth / 2;
    const centerY = felt.clientHeight * 0.42;
    const targets = Array.from(document.querySelectorAll('.opponent-seat:not(.hidden)')).map((el) =>
      getPointInFelt(el)
    );
    if (targets.length === 0) return;

    // Deal 3 rapid flying card backs to each opponent from center deck
    for (let wave = 0; wave < 3; wave++) {
      targets.forEach((pt, idx) => {
        const delay = (wave * targets.length + idx) * 65;
        setTimeout(() => {
          const card = document.createElement('div');
          card.className = 'flying-deal-card';
          card.style.left = `${centerX}px`;
          card.style.top = `${centerY}px`;
          felt.appendChild(card);
          const anim = card.animate(
            [
              { left: `${centerX}px`, top: `${centerY}px`, opacity: 1, transform: 'translate(-50%, -50%) scale(0.9) rotate(0deg)' },
              { left: `${pt.x}px`, top: `${pt.y}px`, opacity: 0.25, transform: 'translate(-50%, -50%) scale(0.55) rotate(28deg)' },
            ],
            { duration: 290, easing: 'ease-out' }
          );
          anim.onfinish = () => card.remove();
        }, delay);
      });
    }
  }

  socket.on('kicked', ({ message }) => {
    roomState = null;
    showToast(message || 'Bạn đã bị mời khỏi phòng.');
    history.replaceState(null, '', '/');
    render();
  });

  // --- RENDERING ---
  function render() {
    cancelAnimationFrame(timerRaf);

    if (!roomState) {
      closeThrowPicker();
      clearTimeout(summaryDelayTimer);
      lastTableSignature = '';
      lastDealtRound = 0;
      summaryShownForRound = 0;
      document.body.classList.remove('in-game-mode');
      topBar.classList.add('hidden');
      viewHub.classList.toggle('hidden', currentPreRoomView !== 'HUB');
      viewHome.classList.toggle('hidden', currentPreRoomView !== 'ENTRY');
      viewLobby.classList.add('hidden');
      viewGame.classList.add('hidden');
      $('modalSummary').classList.add('hidden');
      return;
    }

    topBar.classList.remove('hidden');
    const st = roomState.settings || { mode: 'NAM', endMode: 'RANKING', turnSeconds: 25, enableInstantWin: true, enableCong: true, enableThoi: false };
    $('headerRoomCode').textContent = roomState.code;
    $('headerMode').textContent = st.mode === 'BAC' ? 'Theo nước (Bắc)' : 'Miền Nam';
    $('headerBet').textContent = `Cược: ${roomState.bet.toLocaleString()}`;
    viewHub.classList.add('hidden');
    viewHome.classList.add('hidden');

    if (roomState.status === 'LOBBY') {
      document.body.classList.remove('in-game-mode');
      hideMobileFullscreenPrompt();
      viewLobby.classList.remove('hidden');
      viewGame.classList.add('hidden');
      $('modalSummary').classList.add('hidden');
      renderLobby();
    } else {
      document.body.classList.add('in-game-mode');
      viewLobby.classList.add('hidden');
      viewGame.classList.remove('hidden');
      renderGame();
      maybeShowMobileFullscreenPrompt(true);
    }
  }

  function renderLobby() {
    const isHost = roomState.hostId === roomState.viewerId;
    const st = roomState.settings || { mode: 'NAM', endMode: 'RANKING', turnSeconds: 25, enableInstantWin: true, enableCong: true, enableThoi: false };
    $('lobbyCode').textContent = roomState.code;
    $('lobbyBetSelect').value = String(roomState.bet);
    $('lobbyModeSelect').value = st.mode;
    $('lobbyEndModeSelect').value = st.endMode;
    $('lobbyTurnSecSelect').value = String(st.turnSeconds);
    $('lobbyInstantWin').checked = Boolean(st.enableInstantWin);
    $('lobbyCong').checked = Boolean(st.enableCong);
    $('lobbyThoi').checked = Boolean(st.enableThoi);

    const summaryParts = [
      st.mode === 'BAC' ? '🌊 Theo nước (Miền Bắc)' : '🌴 Tiến Lên Miền Nam',
      st.endMode === 'WINNER_TAKES_ALL' ? 'Nhất ăn tất (Đếm lá)' : 'Nhất-Nhì-Ba-Bét',
      `⏱ ${st.turnSeconds}s/lượt`,
      `💰 ${roomState.bet.toLocaleString()}/1x`,
      st.enableInstantWin ? 'Tới Trắng: Bật' : 'Tới Trắng: Tắt',
      st.enableCong ? 'Cóng: Bật' : 'Cóng: Tắt',
      st.enableThoi ? 'Thối: Bật (áp chót hưởng)' : 'Thối: Tắt',
    ];
    $('lobbySettingsSummary').textContent = summaryParts.join('  •  ');

    const grid = $('lobbySeats');
    grid.innerHTML = '';

    for (let i = 0; i < 4; i++) {
      const p = roomState.players[i];
      const div = document.createElement('div');
      if (!p) {
        div.className = 'seat-card empty';
        div.textContent = `Ghế ${i + 1} — Đang trống`;
      } else {
        div.className = 'seat-card';
        const left = document.createElement('div');
        left.className = 'seat-left-info';

        const av = document.createElement('div');
        av.className = `avatar ${p.isBot ? 'bot' : ''}`;
        av.textContent = p.isBot ? '🤖' : p.name[0].toUpperCase();

        const info = document.createElement('div');
        const nameRow = document.createElement('div');
        nameRow.innerHTML = `<strong>${escapeHtml(p.name)}</strong>` +
          (p.id === roomState.hostId ? '<span class="tag tag-host">Chủ phòng</span>' : '') +
          (p.isBot ? '<span class="tag tag-bot">AI</span>' : '') +
          (p.id === roomState.viewerId ? '<span class="tag tag-host">Bạn</span>' : '');
        const chipRow = document.createElement('div');
        chipRow.className = 'muted';
        chipRow.textContent = `💰 ${p.chips.toLocaleString()} chip`;
        info.appendChild(nameRow);
        info.appendChild(chipRow);

        left.appendChild(av);
        left.appendChild(info);
        div.appendChild(left);

        if (isHost && p.id !== roomState.viewerId) {
          const kickBtn = document.createElement('button');
          kickBtn.className = 'btn-icon btn-danger-outline';
          kickBtn.textContent = p.isBot ? 'Xóa Bot' : 'Mời ra';
          kickBtn.addEventListener('click', () => {
            socket.emit('remove_player', { targetId: p.id });
          });
          div.appendChild(kickBtn);
        }
      }
      grid.appendChild(div);
    }

    if (isHost) {
      $('hostControls').classList.remove('hidden');
      $('guestWaitMsg').classList.add('hidden');
      $('btnAddBot').disabled = roomState.players.length >= 4;
      $('btnStartGame').disabled = roomState.players.length < 2;
    } else {
      $('hostControls').classList.add('hidden');
      $('guestWaitMsg').classList.remove('hidden');
    }
  }

  function renderGame() {
    const g = roomState.game;
    const players = roomState.players;
    const myIdx = players.findIndex((p) => p.id === roomState.viewerId);

    // Map opponents relative to viewer (clockwise: Right -> Top -> Left)
    const seatSlots = { top: null, left: null, right: null };
    const others = [];
    for (let step = 1; step < players.length; step++) {
      others.push(players[(myIdx + step) % players.length]);
    }
    if (others.length === 1) {
      seatSlots.top = others[0];
    } else if (others.length === 2) {
      seatSlots.right = others[0];
      seatSlots.left = others[1];
    } else if (others.length === 3) {
      seatSlots.right = others[0];
      seatSlots.top = others[1];
      seatSlots.left = others[2];
    }

    renderOpponentSeat($('seatTop'), seatSlots.top, g);
    renderOpponentSeat($('seatLeft'), seatSlots.left, g);
    renderOpponentSeat($('seatRight'), seatSlots.right, g);

    // Trigger dealing animation once at the start of each new round
    if (roomState.status === 'PLAYING' && roomState.roundNumber > lastDealtRound) {
      lastDealtRound = roomState.roundNumber;
      customHandOrder = [];
      if (sortMode === 'CUSTOM') {
        sortMode = roomState.settings?.mode === 'BAC' ? 'SUIT' : 'POWER';
        $('btnSort').textContent = SORT_LABELS[sortMode];
      }
      isDealingVisual = true;
      setTimeout(() => playDealAnimation(), 30);
      setTimeout(() => {
        isDealingVisual = false;
        $('myHand').classList.remove('dealing');
      }, 950);
    }

    // Event banner
    const banner = $('eventBanner');
    if (g.lastEvent?.text) {
      banner.textContent = g.lastEvent.text;
      banner.className = `event-banner ${g.lastEvent.type === 'CHOP' || g.lastEvent.type === 'CONG' ? 'chop' : ''}`;
    } else {
      banner.classList.add('hidden');
    }

    // Pending chop badge
    const chopBadge = $('pendingChopBadge');
    if (g.pendingChop) {
      chopBadge.textContent = `⚡ Đang có kèo chặt: ${g.pendingChop.totalUnits}x (${(g.pendingChop.totalUnits * roomState.bet).toLocaleString()} chip)`;
      chopBadge.classList.remove('hidden');
    } else {
      chopBadge.classList.add('hidden');
    }

    // Table center cards — ONLY re-render (and animate) when tableCombo actually changes!
    // Prevents false card-bounce animation when another player passes.
    const tableArea = $('tableCardsArea');
    const comboLabel = $('tableComboLabel');
    const currentTableSig = g.tableCombo
      ? `${roomState.roundNumber}:${g.tablePlayerId}:${g.tableCombo.cards.map((c) => c.id).join(',')}`
      : `${roomState.roundNumber}:EMPTY`;

    if (currentTableSig !== lastTableSignature) {
      lastTableSignature = currentTableSig;
      if (g.tableCombo) {
        const fan = document.createElement('div');
        fan.className = 'table-cards-fan';
        g.tableCombo.cards.forEach((c) => fan.appendChild(createCardEl(c, false)));
        tableArea.innerHTML = '';
        tableArea.appendChild(fan);
      } else {
        tableArea.innerHTML = '<div class="table-empty-hint">Bàn trống — Mở vòng mới</div>';
      }
    }

    if (g.tableCombo) {
      const owner = players.find((p) => p.id === g.tablePlayerId);
      comboLabel.textContent = `${owner ? owner.name : ''}: ${g.tableCombo.label}`;
      comboLabel.classList.remove('hidden');
    } else {
      comboLabel.classList.add('hidden');
    }

    // Self status pill + own turn countdown timer
    const me = players[myIdx];
    const selfInfo = $('selfInfo');
    selfInfo.setAttribute('data-player-id', me.id);
    selfInfo.className = `self-info-pill ${me.isTurn ? 'is-turn' : ''}`;
    let myBadge = '';
    if (me.finishRank > 0) myBadge = `<span class="status-pill status-rank">Về ${['Nhất', 'Nhì', 'Ba'][me.finishRank - 1]}</span>`;
    else if (me.isCong) myBadge = `<span class="status-pill status-cong">Cóng</span>`;
    else if (me.passed) myBadge = `<span class="status-pill status-pass">Bỏ lượt</span>`;
    else if (me.isTurn) myBadge = `<span class="status-pill status-turn">Lượt của bạn</span><span class="timer-text" data-timer-text="1">⏱ 25s</span>`;

    selfInfo.innerHTML = `
      <div class="self-info-top">
        <span>${escapeHtml(me.name)}</span>
        <span class="gold-text">💰 ${me.chips.toLocaleString()}</span>
        ${myBadge}
      </div>
      ${me.isTurn ? '<div class="timer-bar-wrap"><div class="timer-bar-fill" data-timer-bar="1"></div></div>' : ''}
    `;

    renderHand();
    updateSelectionUI();

    // Summary modal if round over — wait 2.2s so players can clearly see the final played card(s)!
    if (roomState.status === 'ROUND_OVER' && g.summary) {
      if (summaryShownForRound === roomState.roundNumber) {
        renderSummaryModal(g.summary);
      } else {
        clearTimeout(summaryDelayTimer);
        const roundToReveal = roomState.roundNumber;
        const summarySnapshot = g.summary;
        summaryDelayTimer = setTimeout(() => {
          if (roomState && roomState.status === 'ROUND_OVER' && roomState.roundNumber === roundToReveal) {
            summaryShownForRound = roundToReveal;
            renderSummaryModal(summarySnapshot);
          }
        }, 2200);
      }
    } else {
      clearTimeout(summaryDelayTimer);
      $('modalSummary').classList.add('hidden');
      startTimerLoop();
    }
  }

  function renderOpponentSeat(el, player, g) {
    if (!player) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.setAttribute('data-player-id', player.id);
    el.className = `opponent-seat ${el.id === 'seatTop' ? 'seat-top' : el.id === 'seatLeft' ? 'seat-left' : 'seat-right'} ${player.isTurn ? 'is-turn' : ''} ${player.passed ? 'passed' : ''}`;

    let statusHtml = '';
    if (player.finishRank > 0) {
      const names = ['NHẤT', 'NHÌ', 'BA'];
      statusHtml = `<span class="status-pill status-rank">${names[player.finishRank - 1]}</span>`;
    } else if (player.isCong) {
      statusHtml = `<span class="status-pill status-cong">CÓNG</span>`;
    } else if (player.passed) {
      statusHtml = `<span class="status-pill status-pass">BỎ LƯỢT</span>`;
    } else if (player.isTurn) {
      statusHtml = `<span class="status-pill status-turn">ĐANG ĐÁNH</span>`;
    }

    el.innerHTML = `
      <div class="opp-head">
        <div class="avatar ${player.isBot ? 'bot' : ''}">${player.isBot ? '🤖' : escapeHtml(player.name[0].toUpperCase())}</div>
        <div>
          <div class="opp-name">${escapeHtml(player.name)}${!player.connected && !player.isBot ? ' (OFF)' : ''}</div>
          <div class="opp-chips">💰 ${player.chips.toLocaleString()}</div>
        </div>
      </div>
      <div class="opp-meta">
        <span class="card-count-pill">🂠 ${player.cardCount} lá</span>
        ${statusHtml}
        ${player.isTurn ? '<span class="timer-text" data-timer-text="1">⏱ 25s</span>' : ''}
      </div>
      ${player.isTurn ? '<div class="timer-bar-wrap"><div class="timer-bar-fill" data-timer-bar="1"></div></div>' : ''}
    `;
    el.title = `Chạm để ném bom/trứng vào ${player.name}`;
    el.onclick = (e) => {
      e.stopPropagation();
      openThrowPicker(player, el);
    };
  }

  function getOrderedHandCards() {
    if (!roomState?.game?.myHand) return [];
    const cards = roomState.game.myHand.slice();

    if (sortMode === 'CUSTOM' && customHandOrder.length > 0) {
      const orderMap = new Map(customHandOrder.map((id, i) => [id, i]));
      cards.sort((a, b) => {
        const ai = orderMap.has(a.id) ? orderMap.get(a.id) : 999;
        const bi = orderMap.has(b.id) ? orderMap.get(b.id) : 999;
        if (ai !== bi) return ai - bi;
        return a.power - b.power;
      });
      return cards;
    }

    if (sortMode === 'GROUP') {
      const freq = {};
      cards.forEach((c) => (freq[c.rank] = (freq[c.rank] || 0) + 1));
      cards.sort((a, b) => {
        if (freq[b.rank] !== freq[a.rank]) return freq[b.rank] - freq[a.rank];
        return a.power - b.power;
      });
      return cards;
    }

    if (sortMode === 'SUIT') {
      // Group by suit (♠ < ♣ < ♦ < ♥), ascending rank within each suit
      cards.sort((a, b) => {
        if (a.suit !== b.suit) return a.suit - b.suit;
        return a.rank - b.rank;
      });
      return cards;
    }

    return E.sortCards(cards);
  }

  function cleanupAllDragGhosts() {
    document.querySelectorAll('.drag-ghost-card').forEach((n) => n.remove());
    document.querySelectorAll('.dragging-source').forEach((n) => n.classList.remove('dragging-source'));
  }

  function finishActiveDrag(cancelOnly = false) {
    if (!activeDrag) return;
    const d = activeDrag;
    activeDrag = null;
    cleanupAllDragGhosts();

    if (!cancelOnly) {
      if (d.dragging) {
        sfx.select();
      } else {
        if (selectedIds.has(d.cardId)) selectedIds.delete(d.cardId);
        else selectedIds.add(d.cardId);
        sfx.select();
        d.el.classList.toggle('selected');
        updateSelectionUI();
      }
    }

    if (pendingHandRerender) {
      pendingHandRerender = false;
      renderHand();
      updateSelectionUI();
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    const d = activeDrag;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    const isRotated =
      document.body.classList.contains('in-game-mode') &&
      window.matchMedia('(max-width: 900px) and (orientation: portrait)').matches;

    if (!d.dragging && dist > 10) {
      d.dragging = true;
      cleanupAllDragGhosts();
      d.el.classList.add('dragging-source');
      sortMode = 'CUSTOM';
      $('btnSort').textContent = SORT_LABELS.CUSTOM;

      const ghost = d.el.cloneNode(true);
      ghost.classList.remove('dragging-source', 'selected');
      ghost.classList.add('drag-ghost-card');
      if (isRotated) ghost.classList.add('rotated');
      ghost.style.width = `${d.el.offsetWidth}px`;
      ghost.style.height = `${d.el.offsetHeight}px`;
      ghost.style.left = `${e.clientX}px`;
      ghost.style.top = `${e.clientY}px`;
      document.documentElement.appendChild(ghost);
      d.ghost = ghost;
    }

    if (!d.dragging) return;

    if (d.ghost) {
      d.ghost.style.left = `${e.clientX}px`;
      d.ghost.style.top = `${e.clientY}px`;
    }

    const container = $('myHand');
    const pointerAxis = isRotated ? e.clientY : e.clientX;
    const others = Array.from(container.children).filter((node) => node !== d.el);
    let insertBeforeNode = null;
    for (const other of others) {
      const r = other.getBoundingClientRect();
      const mid = isRotated ? r.top + r.height / 2 : r.left + r.width / 2;
      if (pointerAxis < mid) {
        insertBeforeNode = other;
        break;
      }
    }

    const alreadyInPlace = insertBeforeNode
      ? d.el.nextSibling === insertBeforeNode
      : d.el === container.lastElementChild;

    if (!alreadyInPlace) {
      container.insertBefore(d.el, insertBeforeNode);
      customHandOrder = Array.from(container.children).map((node) => node.dataset.cardId);
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (activeDrag && e.pointerId === activeDrag.pointerId) finishActiveDrag(false);
  });
  window.addEventListener('pointercancel', (e) => {
    if (activeDrag && e.pointerId === activeDrag.pointerId) finishActiveDrag(true);
  });
  window.addEventListener('blur', () => finishActiveDrag(true));

  function renderHand() {
    // If user is mid-drag, defer re-render until they release the card!
    if (activeDrag && activeDrag.dragging) {
      pendingHandRerender = true;
      return;
    }
    cleanupAllDragGhosts();

    const container = $('myHand');
    container.innerHTML = '';
    container.classList.toggle('dealing', isDealingVisual);
    if (!roomState?.game?.myHand) return;

    const cards = getOrderedHandCards();
    customHandOrder = cards.map((c) => c.id);

    cards.forEach((card, idx) => {
      const el = createCardEl(card, true);
      el.style.setProperty('--deal-i', idx);
      if (selectedIds.has(card.id)) el.classList.add('selected');

      el.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (activeDrag) finishActiveDrag(true);
        activeDrag = {
          cardId: card.id,
          el,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          dragging: false,
          ghost: null,
        };
      });

      container.appendChild(el);
    });
  }

  function createCardEl(card, interactive) {
    const div = document.createElement('div');
    div.className = `card ${card.isRed ? 'red' : ''}`;
    if (interactive) div.dataset.cardId = card.id;
    div.innerHTML = `
      <div class="card-corner">
        <span class="card-rank">${card.rankLabel}</span>
        <span class="card-suit">${card.symbol}</span>
      </div>
      <div class="card-center-suit">${card.symbol}</div>
    `;
    return div;
  }

  function updateSelectionUI() {
    if (!roomState?.game) return;
    const g = roomState.game;
    const me = roomState.players.find((p) => p.id === roomState.viewerId);
    const isMyTurn = g.turnPlayerId === roomState.viewerId && roomState.status === 'PLAYING';
    const selectedCards = g.myHand.filter((c) => selectedIds.has(c.id));

    const preview = $('comboPreview');
    const btnPlay = $('btnPlay');
    const btnPass = $('btnPass');

    btnPass.disabled = !isMyTurn || !g.tableCombo;
    btnPlay.classList.remove('chop-ready');

    if (selectedCards.length === 0) {
      preview.classList.add('hidden');
      btnPlay.disabled = true;
      btnPlay.textContent = g.canJumpInFourPairs ? '⚡ Chặt 4 đôi thông' : 'Đánh bài';
      if (g.canJumpInFourPairs) btnPlay.classList.add('chop-ready');
      return;
    }

    const mode = roomState.settings?.mode || 'NAM';
    const combo = E.detectCombo(selectedCards, { mode });
    if (!combo) {
      preview.textContent =
        mode === 'BAC'
          ? '✗ Theo nước: Đôi phải cùng màu, Sảnh phải đồng chất'
          : '✗ Tổ hợp bài không hợp lệ';
      preview.className = 'combo-preview invalid';
      btnPlay.disabled = true;
      btnPlay.textContent = 'Đánh bài';
      return;
    }

    if (mode === 'BAC' && g.myHand.length === selectedCards.length && selectedCards.some((c) => c.rank === 12)) {
      preview.textContent = '✗ Luật Theo nước: Không được đánh lá 2 cuối cùng!';
      preview.className = 'combo-preview invalid';
      btnPlay.disabled = true;
      btnPlay.textContent = 'Đánh bài';
      return;
    }

    // Check mustContainCardId
    if (g.mustContainCardId && !selectedCards.some((c) => c.id === g.mustContainCardId)) {
      const req = E.parseCard(g.mustContainCardId);
      preview.textContent = `✗ Lượt đầu phải có ${req.rankLabel}${req.symbol}`;
      preview.className = 'combo-preview invalid';
      btnPlay.disabled = true;
      btnPlay.textContent = 'Đánh bài';
      return;
    }

    const isJumpIn = !isMyTurn && g.tableCombo && g.tablePlayerId !== roomState.viewerId && E.isFourPairSeq(combo);
    const beat = E.canBeat(combo, g.tableCombo, {
      isPassedInRound: me?.passed || isJumpIn,
      mode,
    });

    if (beat.valid && (isMyTurn || isJumpIn)) {
      if (beat.isChop) {
        preview.textContent = `⚡ CHẶT! ${combo.label} (+${beat.chopValue}x)`;
        preview.className = 'combo-preview chop';
        btnPlay.textContent = `⚡ Chặt (${combo.label})`;
        btnPlay.classList.add('chop-ready');
      } else {
        preview.textContent = `✓ Hợp lệ: ${combo.label}`;
        preview.className = 'combo-preview valid';
        btnPlay.textContent = 'Đánh bài';
      }
      btnPlay.disabled = false;
    } else {
      preview.textContent = !isMyTurn
        ? `${combo.label} (chưa tới lượt)`
        : `✗ ${beat.reason || 'Không chặn được'}`;
      preview.className = 'combo-preview invalid';
      btnPlay.disabled = true;
      btnPlay.textContent = 'Đánh bài';
    }
  }

  function renderSummaryModal(summary) {
    const modal = $('modalSummary');
    modal.classList.remove('hidden');

    $('summaryTitle').textContent = summary.isInstantWin
      ? `👑 TỚI TRẮNG — ${summary.winnerName}`
      : `🏆 Kết thúc Ván ${roomState.roundNumber}`;
    $('summarySubtitle').textContent = summary.isInstantWin
      ? `Chiến thắng tuyệt đối với ${summary.instantWinLabel}!`
      : `Người về Nhất: ${summary.winnerName} (đi trước ván sau)`;

    const list = $('summaryList');
    list.innerHTML = '';
    summary.results.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'summary-row';
      const deltaStr = `${r.delta >= 0 ? '+' : ''}${r.delta.toLocaleString()} chip`;
      const miniCardsHtml = (r.remainingCards || [])
        .map((c) => `<span class="mini-card ${c.isRed ? 'red' : ''}">${c.rankLabel}${c.symbol}</span>`)
        .join('');
      row.innerHTML = `
        <div class="summary-row-top">
          <span>${escapeHtml(r.name)} — <span class="gold-text">${escapeHtml(r.rankLabel)}</span></span>
          <span class="${r.delta >= 0 ? 'delta-pos' : 'delta-neg'}">${deltaStr}</span>
        </div>
        <div class="summary-notes">${r.notes.map(escapeHtml).join(' • ')}</div>
        ${miniCardsHtml ? `<div class="mini-cards">${miniCardsHtml}</div>` : ''}
      `;
      list.appendChild(row);
    });

    const isHost = roomState.hostId === roomState.viewerId;
    $('btnNextRound').classList.toggle('hidden', !isHost);
    $('btnBackLobby').classList.toggle('hidden', !isHost);
    $('summaryGuestWait').classList.toggle('hidden', isHost);
  }

  function startTimerLoop() {
    let prevRenderedSec = -1;
    function tick() {
      if (!roomState || roomState.status !== 'PLAYING' || !roomState.game?.turnDeadline) return;
      const remaining = Math.max(0, roomState.game.turnDeadline - Date.now());
      const pct = Math.min(100, (remaining / roomState.game.turnTimeoutMs) * 100);
      const secs = Math.ceil(remaining / 1000);

      document.querySelectorAll('[data-timer-bar="1"]').forEach((bar) => {
        bar.style.width = `${pct}%`;
      });
      if (secs !== prevRenderedSec) {
        prevRenderedSec = secs;
        document.querySelectorAll('[data-timer-text="1"]').forEach((txt) => {
          txt.textContent = `⏱ ${secs}s`;
          txt.classList.toggle('urgent', secs <= 5);
        });
      }

      if (roomState.game.turnPlayerId === roomState.viewerId && secs <= 5 && secs > 0 && secs !== lastTickSec) {
        lastTickSec = secs;
        sfx.tick();
      }

      timerRaf = requestAnimationFrame(tick);
    }
    timerRaf = requestAnimationFrame(tick);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }
})();
