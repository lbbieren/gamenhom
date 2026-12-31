(() => {
  const Hub = window.GameHub;
  if (!Hub) return;
  const socket = Hub.socket;
  const $ = (id) => document.getElementById(id);

  let caroPlayerId = localStorage.getItem('caro_player_id') || '';
  let caroState = null;
  let caroTimerRaf = null;
  let renderedBoardSize = 0;
  let renderedBoardCells = [];
  let lastMoveCount = -1;
  let wasCaroMyTurn = false;

  const caroTopBar = $('caroTopBar');
  const viewCaroEntry = $('viewCaroEntry');
  const viewCaroLobby = $('viewCaroLobby');
  const viewCaroGame = $('viewCaroGame');
  const caroInputName = $('caroInputName');
  const caroInputCode = $('caroInputCode');
  const caroEntryError = $('caroEntryError');

  caroInputName.value = localStorage.getItem('tl_player_name') || '';

  caroInputCode.addEventListener('input', () => {
    caroInputCode.value = caroInputCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showEntryError(msg) {
    caroEntryError.textContent = msg;
    caroEntryError.classList.remove('hidden');
  }

  function hideAllCaroViews() {
    document.body.classList.remove('in-caro-mode');
    caroTopBar.classList.add('hidden');
    viewCaroEntry.classList.add('hidden');
    viewCaroLobby.classList.add('hidden');
    viewCaroGame.classList.add('hidden');
  }

  function openEntry() {
    caroState = null;
    caroEntryError.classList.add('hidden');
    caroInputName.value = localStorage.getItem('tl_player_name') || caroInputName.value;
    hideAllCaroViews();
    viewCaroEntry.classList.remove('hidden');
    caroInputName.focus();
  }

  function copyCaroCode() {
    if (!caroState) return;
    navigator.clipboard.writeText(caroState.code).then(
      () => Hub.showToast(`Đã copy mã phòng Caro: ${caroState.code}`),
      () => Hub.showToast(`Mã phòng Caro: ${caroState.code}`)
    );
  }

  function copyCaroLink() {
    if (!caroState) return;
    const url = `${window.location.origin}/?game=caro&room=${caroState.code}`;
    navigator.clipboard.writeText(url).then(
      () => Hub.showToast(`Đã copy link mời phòng Caro ${caroState.code}!`),
      () => Hub.showToast(`Mã phòng Caro: ${caroState.code}`)
    );
  }

  $('btnCaroBackToHub').addEventListener('click', () => {
    hideAllCaroViews();
    Hub.returnToHub();
  });

  $('btnCaroCreate').addEventListener('click', () => {
    const name = caroInputName.value.trim();
    if (!name) return showEntryError('Vui lòng nhập tên của bạn.');
    localStorage.setItem('tl_player_name', name);
    caroEntryError.classList.add('hidden');
    const settings = {
      boardSize: Number($('caroCreateSize').value),
      blockTwoEnds: $('caroCreateRule').value === 'block',
      turnSeconds: Number($('caroCreateTurnSec').value),
    };
    socket.emit('caro_create_room', { name, playerId: caroPlayerId, settings }, (res) => {
      if (!res || !res.ok) return showEntryError(res?.error || 'Không thể tạo phòng.');
      caroPlayerId = res.playerId;
      localStorage.setItem('caro_player_id', caroPlayerId);
      history.replaceState(null, '', `/?game=caro&room=${res.roomCode}`);
    });
  });

  $('btnCaroJoin').addEventListener('click', () => {
    const name = caroInputName.value.trim();
    const roomCode = caroInputCode.value.trim();
    if (!name) return showEntryError('Vui lòng nhập tên của bạn.');
    if (!roomCode) return showEntryError('Vui lòng nhập mã phòng.');
    localStorage.setItem('tl_player_name', name);
    caroEntryError.classList.add('hidden');
    socket.emit('caro_join_room', { name, roomCode, playerId: caroPlayerId }, (res) => {
      if (!res || !res.ok) return showEntryError(res?.error || 'Không thể vào phòng.');
      caroPlayerId = res.playerId;
      localStorage.setItem('caro_player_id', caroPlayerId);
      history.replaceState(null, '', `/?game=caro&room=${res.roomCode}`);
    });
  });

  $('btnCaroCopyCode').addEventListener('click', copyCaroCode);
  $('btnCaroCopyLink').addEventListener('click', copyCaroLink);
  $('btnCaroLobbyCopyLink').addEventListener('click', copyCaroLink);
  $('btnCaroSound').addEventListener('click', () => Hub.toggleSound());
  $('btnCaroFullscreen').addEventListener('click', () => Hub.toggleFullscreen(false));

  $('btnCaroLeave').addEventListener('click', () => {
    socket.emit('caro_leave_room');
    caroState = null;
    cancelAnimationFrame(caroTimerRaf);
    hideAllCaroViews();
    Hub.returnToHub();
  });

  // Lobby host controls
  function emitCaroSettings() {
    socket.emit(
      'caro_update_settings',
      {
        settings: {
          boardSize: Number($('caroLobbySize').value),
          blockTwoEnds: $('caroLobbyRule').value === 'block',
          turnSeconds: Number($('caroLobbyTurnSec').value),
        },
      },
      (res) => {
        if (res && !res.ok) Hub.showToast(res.error);
      }
    );
  }
  ['caroLobbySize', 'caroLobbyRule', 'caroLobbyTurnSec'].forEach((id) =>
    $(id).addEventListener('change', emitCaroSettings)
  );

  $('btnCaroAddBot').addEventListener('click', () => {
    socket.emit('caro_add_bot', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCaroStart').addEventListener('click', () => {
    socket.emit('caro_start_game', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCaroRematch').addEventListener('click', () => {
    socket.emit('caro_rematch', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCaroBackLobby').addEventListener('click', () => {
    socket.emit('caro_return_lobby', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCaroSurrender').addEventListener('click', () => {
    socket.emit('caro_surrender', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  socket.on('caro_kicked', ({ message }) => {
    caroState = null;
    Hub.showToast(message || 'Bạn đã bị mời khỏi phòng.');
    hideAllCaroViews();
    Hub.returnToHub();
  });

  socket.on('caro_state', (state) => {
    const prevStatus = caroState?.status;
    caroState = state;

    if (state.status === 'PLAYING' && state.game) {
      if (state.game.moveCount > lastMoveCount && lastMoveCount >= 0) {
        Hub.sfx.pass(); // crisp wooden stone tap ("tok")
      }
      lastMoveCount = state.game.moveCount;

      const isMyTurn = state.game.turnPlayerId === state.viewerId;
      if (isMyTurn && !wasCaroMyTurn && state.game.moveCount > 0) {
        Hub.sfx.myTurn();
      }
      wasCaroMyTurn = isMyTurn;
    } else if (state.status === 'FINISHED' && prevStatus === 'PLAYING') {
      if (state.game?.winnerId === state.viewerId) Hub.sfx.win();
      else if (state.game?.isDraw) Hub.sfx.huongSai();
      else Hub.sfx.lose();
      wasCaroMyTurn = false;
    } else {
      lastMoveCount = -1;
      wasCaroMyTurn = false;
    }

    renderCaro();
  });

  function renderCaro() {
    cancelAnimationFrame(caroTimerRaf);
    if (!caroState) return;

    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    viewCaroEntry.classList.add('hidden');
    caroTopBar.classList.remove('hidden');

    const st = caroState.settings;
    $('caroHeaderCode').textContent = caroState.code;
    $('caroHeaderRule').textContent = `${st.boardSize}×${st.boardSize} • ${st.blockTwoEnds ? 'Chặn 2 đầu' : 'Tự do'}`;

    if (caroState.status === 'LOBBY') {
      document.body.classList.remove('in-caro-mode');
      Hub.hideMobileFullscreenPrompt();
      viewCaroLobby.classList.remove('hidden');
      viewCaroGame.classList.add('hidden');
      renderCaroLobby();
    } else {
      document.body.classList.add('in-caro-mode');
      viewCaroLobby.classList.add('hidden');
      viewCaroGame.classList.remove('hidden');
      renderCaroBoard();
      Hub.maybeShowMobileFullscreenPrompt(false);
    }
  }

  function renderCaroLobby() {
    const isHost = caroState.hostId === caroState.viewerId;
    const st = caroState.settings;
    $('caroLobbyCode').textContent = caroState.code;
    $('caroLobbySize').value = String(st.boardSize);
    $('caroLobbyRule').value = st.blockTwoEnds ? 'block' : 'free';
    $('caroLobbyTurnSec').value = String(st.turnSeconds);

    $('caroLobbySummary').textContent = [
      `📐 Bàn ${st.boardSize}×${st.boardSize}`,
      st.blockTwoEnds ? '🛡️ Chặn 2 đầu không thắng (VN)' : '⚡ Luật tự do (5 quân là thắng)',
      `⏱ ${st.turnSeconds}s/nước`,
      caroState.spectatorCount > 0 ? `👀 ${caroState.spectatorCount} khán giả` : null,
    ]
      .filter(Boolean)
      .join('  •  ');

    const grid = $('caroLobbySeats');
    grid.innerHTML = '';
    for (let i = 0; i < 2; i++) {
      const p = caroState.players[i];
      const div = document.createElement('div');
      if (!p) {
        div.className = 'seat-card empty';
        div.textContent = `Người chơi ${i + 1} (${i === 0 ? 'X' : 'O'}) — Đang trống`;
      } else {
        div.className = 'seat-card';
        const symBadge = p.symbol === 1 ? '<span class="caro-sym-x">❌ Quân X</span>' : '<span class="caro-sym-o">⭕ Quân O</span>';
        div.innerHTML = `
          <div class="seat-left-info">
            <div class="avatar ${p.isBot ? 'bot' : ''}">${p.isBot ? '🤖' : escapeHtml(p.name[0].toUpperCase())}</div>
            <div>
              <div><strong>${escapeHtml(p.name)}</strong>${p.id === caroState.hostId ? '<span class="tag tag-host">Chủ phòng</span>' : ''}${p.isBot ? '<span class="tag tag-bot">AI</span>' : ''}</div>
              <div class="muted">${symBadge} • 🏆 ${p.wins} thắng</div>
            </div>
          </div>
        `;
        if (isHost && p.id !== caroState.viewerId) {
          const btn = document.createElement('button');
          btn.className = 'btn-icon btn-danger-outline';
          btn.textContent = p.isBot ? 'Xóa Bot' : 'Mời ra';
          btn.onclick = () => socket.emit('caro_remove_player', { targetId: p.id });
          div.appendChild(btn);
        }
      }
      grid.appendChild(div);
    }

    $('caroHostControls').classList.toggle('hidden', !isHost);
    $('caroGuestWait').classList.toggle('hidden', isHost);
    $('btnCaroAddBot').disabled = caroState.players.length >= 2;
    $('btnCaroStart').disabled = caroState.players.length < 2;
  }

  // Single delegated click listener on #caroBoard (zero per-cell listeners, buttery fast on mobile!)
  $('caroBoard').addEventListener('click', (e) => {
    if (!caroState || caroState.status !== 'PLAYING' || caroState.isSpectator) return;
    if (caroState.game?.turnPlayerId !== caroState.viewerId) return;
    const cell = e.target.closest('.caro-cell');
    if (!cell || cell.classList.contains('filled')) return;
    const row = Number(cell.dataset.r);
    const col = Number(cell.dataset.c);
    socket.emit('caro_move', { row, col }, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  function ensureCaroGrid(size) {
    const boardEl = $('caroBoard');
    if (renderedBoardSize === size && renderedBoardCells.length === size * size) return;
    renderedBoardSize = size;
    renderedBoardCells = [];
    boardEl.style.setProperty('--caro-size', size);
    const frag = document.createDocumentFragment();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const cell = document.createElement('div');
        cell.className = 'caro-cell';
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);
        cell.dataset.val = '0';
        frag.appendChild(cell);
        renderedBoardCells.push(cell);
      }
    }
    boardEl.innerHTML = '';
    boardEl.appendChild(frag);
  }

  function renderCaroBoard() {
    const g = caroState.game;
    const isHost = caroState.hostId === caroState.viewerId;
    const pX = caroState.players.find((p) => p.symbol === 1);
    const pO = caroState.players.find((p) => p.symbol === 2);

    renderCaroPlayerCard($('caroPlayerX'), pX, 1);
    renderCaroPlayerCard($('caroPlayerO'), pO, 2);

    const statusPill = $('caroStatusText');
    if (caroState.status === 'FINISHED') {
      statusPill.textContent = g.isDraw ? '🤝 Hòa cờ!' : `🏆 ${g.winReason}`;
      statusPill.className = 'caro-status-pill win';
    } else {
      const turnPlayer = caroState.players.find((p) => p.id === g.turnPlayerId);
      const isMe = g.turnPlayerId === caroState.viewerId;
      statusPill.textContent = isMe
        ? '✨ Lượt của bạn!'
        : `Lượt: ${turnPlayer ? turnPlayer.name : ''}`;
      statusPill.className = 'caro-status-pill';
    }

    const specBadge = $('caroSpectatorInfo');
    if (caroState.isSpectator || caroState.spectatorCount > 0) {
      specBadge.textContent = caroState.isSpectator
        ? `👀 Bạn đang xem (${caroState.spectatorCount} khán giả)`
        : `👀 ${caroState.spectatorCount} khán giả`;
      specBadge.classList.remove('hidden');
    } else {
      specBadge.classList.add('hidden');
    }

    // Diff-update ONLY changed cells (no full grid rebuild, no flicker!)
    ensureCaroGrid(g.size);
    const winSet = new Set((g.winLine || []).map(([r, c]) => `${r},${c}`));
    for (let i = 0; i < g.board.length; i++) {
      const val = g.board[i];
      const cell = renderedBoardCells[i];
      const r = Math.floor(i / g.size);
      const c = i % g.size;

      if (Number(cell.dataset.val) !== val) {
        cell.dataset.val = String(val);
        if (val === 0) {
          cell.classList.remove('filled');
          cell.innerHTML = '';
        } else {
          cell.classList.add('filled');
          cell.innerHTML = `<span class="caro-stone ${val === 1 ? 'x' : 'o'}">${val === 1 ? '✕' : '◯'}</span>`;
        }
      }

      const isLast = Boolean(g.lastMove && g.lastMove.row === r && g.lastMove.col === c);
      cell.classList.toggle('last-move', isLast);
      cell.classList.toggle('win-cell', winSet.has(`${r},${c}`));
    }

    // Bottom bar buttons
    const isPlaying = caroState.status === 'PLAYING';
    $('btnCaroSurrender').classList.toggle('hidden', !isPlaying || caroState.isSpectator);
    $('btnCaroRematch').classList.toggle('hidden', isPlaying || !isHost);
    $('btnCaroBackLobby').classList.toggle('hidden', isPlaying || !isHost);

    if (isPlaying) startCaroTimerLoop();
  }

  function renderCaroPlayerCard(el, player, sym) {
    if (!player) {
      el.innerHTML = '';
      return;
    }
    el.className = `caro-player-card ${player.isTurn ? 'is-turn' : ''}`;
    const symHtml = sym === 1 ? '<span class="caro-sym-x">✕</span>' : '<span class="caro-sym-o">◯</span>';
    el.innerHTML = `
      <div class="caro-player-row">
        <span>${symHtml} ${escapeHtml(player.name)}${player.id === caroState.viewerId ? ' (Bạn)' : ''}</span>
        <span class="caro-score-badge">🏆 ${player.wins}</span>
      </div>
      ${
        player.isTurn
          ? '<div class="caro-player-row"><span class="timer-text" data-caro-timer-text="1">⏱ 30s</span></div><div class="timer-bar-wrap"><div class="timer-bar-fill" data-caro-timer-bar="1"></div></div>'
          : ''
      }
    `;
  }

  function startCaroTimerLoop() {
    let prevSec = -1;
    function tick() {
      if (!caroState || caroState.status !== 'PLAYING' || !caroState.game?.turnDeadline) return;
      const remaining = Math.max(0, caroState.game.turnDeadline - Date.now());
      const pct = Math.min(100, (remaining / caroState.game.turnTimeoutMs) * 100);
      const secs = Math.ceil(remaining / 1000);
      document.querySelectorAll('[data-caro-timer-bar="1"]').forEach((bar) => {
        bar.style.width = `${pct}%`;
      });
      if (secs !== prevSec) {
        prevSec = secs;
        document.querySelectorAll('[data-caro-timer-text="1"]').forEach((txt) => {
          txt.textContent = `⏱ ${secs}s`;
          txt.classList.toggle('urgent', secs <= 5);
        });
      }
      caroTimerRaf = requestAnimationFrame(tick);
    }
    caroTimerRaf = requestAnimationFrame(tick);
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

  window.CaroApp = { openEntry };

  // Handle direct invite link: /?game=caro&room=48291
  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'caro') {
    const r = params.get('room');
    if (r) caroInputCode.value = r.replace(/\D/g, '').slice(0, 6);
    openEntry();
  }
})();
