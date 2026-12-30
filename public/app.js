(() => {
  const E = window.TienLenEngine;
  const socket = io();

  // Persistent identity for seamless reconnect
  let myPlayerId = localStorage.getItem('tl_player_id') || '';
  let myName = localStorage.getItem('tl_player_name') || '';
  let roomState = null;
  let selectedIds = new Set();
  let sortMode = 'POWER'; // POWER | GROUP
  let soundEnabled = true;
  let unreadChat = 0;
  let timerRaf = null;
  let lastEventSignature = '';
  let lastTableSignature = '';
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
      // Rapid realistic riffle-deal flutter (6 quick cards)
      for (let i = 0; i < 6; i++) {
        playNoiseBurst({ duration: 0.032, freq: 2400 + i * 160, q: 1.4, gainVal: 0.12, delay: i * 0.055 });
        playTone(300 + i * 25, 0.04, 'sine', 0.035, i * 0.055, 190);
      }
    },
    select: () => {
      // Crisp card flick
      playNoiseBurst({ duration: 0.024, freq: 3800, q: 2.2, gainVal: 0.11 });
      playTone(820, 0.04, 'sine', 0.05, 0, 540);
    },
    play: (count = 1) => {
      // Tactile felt slap + ascending pentatonic sparkle for combos (Đôi / Sảnh / Sám)
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      const n = Math.min(Math.max(count, 1), 6);
      for (let i = 0; i < n; i++) {
        const d = i * 0.048;
        playNoiseBurst({ duration: 0.055, freq: 1700 + i * 190, q: 1.1, gainVal: 0.19, delay: d });
        playTone(135 + i * 12, 0.075, 'triangle', 0.12, d, 62);
        if (n >= 2) {
          playTone(scale[i % scale.length], 0.14, 'sine', 0.065, d + 0.01);
        }
      }
    },
    pass: () => {
      // Realistic wooden table double-knock ("tok-tok")
      [0, 0.085].forEach((d, idx) => {
        playTone(idx === 0 ? 290 : 250, 0.055, 'triangle', 0.12, d, 130);
        playNoiseBurst({ duration: 0.025, freq: 950, q: 2.5, gainVal: 0.09, delay: d });
      });
    },
    myTurn: () => {
      // Warm marimba bell chime (C6 -> E6)
      playTone(1046.5, 0.16, 'sine', 0.085, 0);
      playTone(1318.5, 0.22, 'sine', 0.095, 0.095);
    },
    huongSai: () => {
      // Sparkly ascending chime
      [783.99, 987.77, 1174.66].forEach((f, i) => playTone(f, 0.18, 'sine', 0.08, i * 0.07));
    },
    tick: () => {
      playNoiseBurst({ duration: 0.018, freq: 3000, q: 3.5, gainVal: 0.08 });
      playTone(1100, 0.03, 'triangle', 0.04);
    },
    chop: () => {
      // Big cinematic impact: sub-bass boom + sharp snap + heroic chord sting
      playTone(110, 0.3, 'sawtooth', 0.16, 0, 42);
      playTone(220, 0.22, 'triangle', 0.12, 0, 80);
      playNoiseBurst({ duration: 0.16, freq: 2200, q: 0.7, gainVal: 0.26, delay: 0.01, filterType: 'highpass' });
      [329.63, 392.0, 493.88, 659.25].forEach((f, i) =>
        playTone(f, 0.28, 'triangle', 0.1, 0.05 + i * 0.045)
      );
    },
    win: () => {
      // Celebratory casino victory fanfare (rich harmony)
      const chords = [
        [523.25, 659.25, 783.99],
        [587.33, 739.99, 880.0],
        [659.25, 783.99, 987.77],
        [523.25, 783.99, 1046.5, 1318.5],
      ];
      chords.forEach((notes, ci) => {
        const d = ci * 0.12;
        const dur = ci === chords.length - 1 ? 0.5 : 0.16;
        notes.forEach((f) => playTone(f, dur, 'triangle', 0.075, d));
      });
    },
    lose: () => {
      // Playful descending cadence
      [392.0, 369.99, 349.23, 311.13].forEach((f, i) =>
        playTone(f, i === 3 ? 0.38 : 0.15, 'triangle', 0.08, i * 0.13)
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

  // Pre-fill room code from URL query (?room=48291) and jump straight to Entry screen
  const urlParams = new URLSearchParams(window.location.search);
  const urlRoom = urlParams.get('room');
  if (urlRoom) {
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

  // Game Nhóm Hub tiles
  const btnEnterSelectedGame = $('btnEnterSelectedGame');
  const GAME_LABELS = {
    tienlen: 'Tiến Lên Miền Nam',
    caro: 'Cờ Caro',
    more: 'Phỏm / Xì Dách',
  };

  document.querySelectorAll('.game-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      const g = tile.dataset.game;
      if (g !== 'tienlen') {
        showToast(`${GAME_LABELS[g] || 'Game này'} đang được phát triển và sẽ sớm mở trong Game Nhóm!`);
        return;
      }
      selectedGame = g;
      document.querySelectorAll('.game-tile').forEach((t) => t.classList.remove('active'));
      tile.classList.add('active');
      btnEnterSelectedGame.textContent = `▶ Chơi ${GAME_LABELS[g]}`;
    });
  });

  btnEnterSelectedGame.addEventListener('click', () => {
    if (selectedGame !== 'tienlen') {
      showToast('Game này sắp ra mắt!');
      return;
    }
    currentPreRoomView = 'ENTRY';
    render();
    inputName.focus();
  });

  $('btnBackToHub').addEventListener('click', () => {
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
    socket.emit('create_room', { name, playerId: myPlayerId, bet: Number(selectBet.value) }, (res) => {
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

  $('btnFullscreen').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        if (screen.orientation && screen.orientation.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      } else {
        await document.exitFullscreen();
      }
    } catch (_) {
      showToast('Xoay ngang điện thoại để có trải nghiệm tốt nhất!');
    }
  });

  $('btnLeave').addEventListener('click', () => {
    socket.emit('leave_room');
    roomState = null;
    selectedIds.clear();
    history.replaceState(null, '', '/');
    render();
  });

  // --- CHAT ---
  $('btnChatToggle').addEventListener('click', () => {
    $('chatDrawer').classList.toggle('hidden');
    if (!$('chatDrawer').classList.contains('hidden')) {
      unreadChat = 0;
      $('chatBadge').classList.add('hidden');
      $('chatInput').focus();
    }
  });
  $('btnChatClose').addEventListener('click', () => $('chatDrawer').classList.add('hidden'));
  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('chatInput').value.trim();
    if (!text) return;
    socket.emit('send_chat', { text });
    $('chatInput').value = '';
  });

  document.querySelectorAll('.emote-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      socket.emit('send_chat', { emote: btn.dataset.emote });
    });
  });

  // --- LOBBY ACTIONS ---
  $('btnAddBot').addEventListener('click', () => {
    socket.emit('add_bot', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('lobbyBetSelect').addEventListener('change', (e) => {
    socket.emit('update_settings', { bet: Number(e.target.value) }, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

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
  $('btnSort').addEventListener('click', () => {
    sortMode = sortMode === 'POWER' ? 'GROUP' : 'POWER';
    $('btnSort').textContent = sortMode === 'POWER' ? '⇅ Xếp: Giá trị' : '⇅ Xếp: Theo bộ';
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
      const raw = E.findPlayableCombos(g.myHand, g.tableCombo, {
        isPassedInRound: !isMyTurn || me?.passed,
        mustContainCardId: g.mustContainCardId,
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
      else if (ev.type === 'PLAY') sfx.play(state.game?.tableCombo?.length || 1);
      else if (ev.type === 'PASS') sfx.pass();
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

  socket.on('chat_message', (msg) => {
    appendChatMsg(msg);
    if ($('chatDrawer').classList.contains('hidden') && !msg.system) {
      unreadChat += 1;
      $('chatBadge').textContent = unreadChat;
      $('chatBadge').classList.remove('hidden');
    }
  });

  socket.on('player_emote', ({ playerId, emote }) => {
    const seatEl = document.querySelector(`[data-player-id="${playerId}"]`);
    if (!seatEl) return;
    const pop = document.createElement('div');
    pop.className = 'floating-emote';
    pop.textContent = emote;
    seatEl.appendChild(pop);
    setTimeout(() => pop.remove(), 1900);
  });

  socket.on('kicked', ({ message }) => {
    roomState = null;
    showToast(message || 'Bạn đã bị mời khỏi phòng.');
    history.replaceState(null, '', '/');
    render();
  });

  function appendChatMsg(msg) {
    const box = $('chatMessages');
    const div = document.createElement('div');
    div.className = `chat-msg ${msg.system ? 'system' : ''}`;
    if (msg.system) {
      div.textContent = `[${msg.time || ''}] ${msg.text}`;
    } else {
      const strong = document.createElement('strong');
      strong.textContent = `${msg.name}: `;
      div.appendChild(strong);
      div.appendChild(document.createTextNode(msg.text));
    }
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  // --- RENDERING ---
  function render() {
    cancelAnimationFrame(timerRaf);

    if (!roomState) {
      clearTimeout(summaryDelayTimer);
      lastTableSignature = '';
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
    $('headerRoomCode').textContent = roomState.code;
    $('headerBet').textContent = `Cược: ${roomState.bet.toLocaleString()}`;
    viewHub.classList.add('hidden');
    viewHome.classList.add('hidden');

    // Sync chat history on first load
    if ($('chatMessages').children.length === 0 && roomState.chat?.length) {
      roomState.chat.forEach(appendChatMsg);
    }

    if (roomState.status === 'LOBBY') {
      document.body.classList.remove('in-game-mode');
      viewLobby.classList.remove('hidden');
      viewGame.classList.add('hidden');
      $('modalSummary').classList.add('hidden');
      renderLobby();
    } else {
      document.body.classList.add('in-game-mode');
      viewLobby.classList.add('hidden');
      viewGame.classList.remove('hidden');
      renderGame();
    }
  }

  function renderLobby() {
    const isHost = roomState.hostId === roomState.viewerId;
    $('lobbyCode').textContent = roomState.code;
    $('lobbyBetSelect').value = String(roomState.bet);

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
  }

  function renderHand() {
    const container = $('myHand');
    container.innerHTML = '';
    if (!roomState?.game?.myHand) return;

    let cards = roomState.game.myHand.slice();
    if (sortMode === 'GROUP') {
      // Group pairs/triples/quads together, then sort by rank
      const freq = {};
      cards.forEach((c) => (freq[c.rank] = (freq[c.rank] || 0) + 1));
      cards.sort((a, b) => {
        if (freq[b.rank] !== freq[a.rank]) return freq[b.rank] - freq[a.rank];
        return a.power - b.power;
      });
    } else {
      cards = E.sortCards(cards);
    }

    cards.forEach((card) => {
      const el = createCardEl(card, true);
      if (selectedIds.has(card.id)) el.classList.add('selected');
      el.addEventListener('click', () => {
        if (selectedIds.has(card.id)) selectedIds.delete(card.id);
        else selectedIds.add(card.id);
        sfx.select();
        el.classList.toggle('selected');
        updateSelectionUI();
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

    const combo = E.detectCombo(selectedCards);
    if (!combo) {
      preview.textContent = '✗ Tổ hợp bài không hợp lệ';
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
    function tick() {
      if (!roomState || roomState.status !== 'PLAYING' || !roomState.game?.turnDeadline) return;
      const remaining = Math.max(0, roomState.game.turnDeadline - Date.now());
      const pct = Math.min(100, (remaining / roomState.game.turnTimeoutMs) * 100);
      const secs = Math.ceil(remaining / 1000);

      document.querySelectorAll('[data-timer-bar="1"]').forEach((bar) => {
        bar.style.width = `${pct}%`;
      });
      document.querySelectorAll('[data-timer-text="1"]').forEach((txt) => {
        txt.textContent = `⏱ ${secs}s`;
        txt.classList.toggle('urgent', secs <= 5);
      });

      // Subtle tick sound during last 5 seconds of YOUR turn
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
