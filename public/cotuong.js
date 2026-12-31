(() => {
  const Hub = window.GameHub;
  const CT = window.CoTuongEngine;
  if (!Hub || !CT) return;

  const { socket } = Hub;
  const $ = (id) => document.getElementById(id);

  const ctTopBar = $('ctTopBar');
  const viewCtEntry = $('viewCtEntry');
  const viewCtLobby = $('viewCtLobby');
  const viewCtGame = $('viewCtGame');
  const ctInputName = $('ctInputName');
  const ctInputRoomCode = $('ctInputRoomCode');
  const ctEntryError = $('ctEntryError');
  const ctBoardGrid = $('ctBoardGrid');

  let ctPlayerId = localStorage.getItem('ct_player_id') || '';
  let ctState = null;
  let ctTimerRaf = null;
  let selectedCell = null; // { r, c } in board coordinates
  let legalTargets = []; // [{ tr, tc, captured }]
  let moveInFlight = false;
  let lastMoveCount = -1;
  let wasMyTurn = false;
  let gridCells = []; // 90 DOM cells

  ctInputName.value = localStorage.getItem('tl_player_name') || '';

  ctInputRoomCode.addEventListener('input', () => {
    ctInputRoomCode.value = ctInputRoomCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showCtError(msg) {
    ctEntryError.textContent = msg;
    ctEntryError.classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function hideAllCtViews() {
    document.body.classList.remove('in-cotuong-mode');
    Hub.hideMobileFullscreenPrompt();
    ctTopBar.classList.add('hidden');
    viewCtEntry.classList.add('hidden');
    viewCtLobby.classList.add('hidden');
    viewCtGame.classList.add('hidden');
    ctEntryError.classList.add('hidden');
    cancelAnimationFrame(ctTimerRaf);
  }

  function openEntry(prefillRoom = '') {
    hideAllCtViews();
    ctInputName.value = localStorage.getItem('tl_player_name') || ctInputName.value;
    if (prefillRoom) ctInputRoomCode.value = prefillRoom.replace(/\D/g, '').slice(0, 6);
    viewCtEntry.classList.remove('hidden');
    ctInputName.focus();
  }

  window.CoTuongApp = { openEntry, hideAll: hideAllCtViews };

  // Handle direct invite link ?game=cotuong&room=12345
  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'cotuong') {
    openEntry(params.get('room') || '');
  }

  $('btnCtBackHub').addEventListener('click', () => {
    hideAllCtViews();
    Hub.returnToHub();
  });

  $('btnCtCreate').addEventListener('click', () => {
    const name = ctInputName.value.trim();
    if (!name) return showCtError('Vui lòng nhập tên hiển thị của bạn.');
    localStorage.setItem('tl_player_name', name);
    ctEntryError.classList.add('hidden');

    const settings = {
      turnSeconds: Number($('ctCreateTurnSec').value),
      allowUndo: $('ctCreateAllowUndo').checked,
    };

    socket.emit('ct_create_room', { name, playerId: ctPlayerId || undefined, settings }, (res) => {
      if (!res || !res.ok) return showCtError(res?.error || 'Không thể tạo phòng Cờ Tướng.');
      ctPlayerId = res.playerId;
      localStorage.setItem('ct_player_id', ctPlayerId);
      history.replaceState(null, '', `/?game=cotuong&room=${res.roomCode}`);
    });
  });

  $('btnCtJoin').addEventListener('click', () => {
    const name = ctInputName.value.trim();
    const roomCode = ctInputRoomCode.value.trim();
    if (!name) return showCtError('Vui lòng nhập tên hiển thị của bạn.');
    if (!roomCode) return showCtError('Vui lòng nhập mã phòng 5 số.');
    localStorage.setItem('tl_player_name', name);
    ctEntryError.classList.add('hidden');

    socket.emit('ct_join_room', { roomCode, name, playerId: ctPlayerId || undefined }, (res) => {
      if (!res || !res.ok) return showCtError(res?.error || 'Không thể vào phòng Cờ Tướng.');
      ctPlayerId = res.playerId;
      localStorage.setItem('ct_player_id', ctPlayerId);
      history.replaceState(null, '', `/?game=cotuong&room=${res.roomCode}`);
    });
  });

  $('btnCtCopyCode').addEventListener('click', () => {
    if (!ctState) return;
    navigator.clipboard.writeText(ctState.code).then(
      () => Hub.showToast(`Đã copy mã phòng Cờ Tướng: ${ctState.code}`),
      () => Hub.showToast(`Mã phòng: ${ctState.code}`)
    );
  });

  $('btnCtCopyLink').addEventListener('click', () => {
    if (!ctState) return;
    const url = `${window.location.origin}/?game=cotuong&room=${ctState.code}`;
    navigator.clipboard.writeText(url).then(
      () => Hub.showToast('Đã copy link mời bạn bè vào bàn Cờ Tướng!'),
      () => Hub.showToast(url)
    );
  });

  $('btnCtSound').addEventListener('click', () => {
    const on = Hub.toggleSound();
    Hub.showToast(on ? 'Đã bật âm thanh' : 'Đã tắt âm thanh');
  });

  $('btnCtFullscreen').addEventListener('click', () => Hub.toggleFullscreen(false));

  $('btnCtLeave').addEventListener('click', () => {
    socket.emit('ct_leave_room');
    ctState = null;
    selectedCell = null;
    legalTargets = [];
    hideAllCtViews();
    Hub.returnToHub();
  });

  function pushCtSettings() {
    if (!ctState || ctState.hostId !== ctState.viewerId || ctState.status !== 'LOBBY') return;
    socket.emit('ct_update_settings', {
      settings: {
        turnSeconds: Number($('ctLobbyTurnSec').value),
        allowUndo: $('ctLobbyAllowUndo').checked,
      },
    });
  }
  $('ctLobbyTurnSec').addEventListener('change', pushCtSettings);
  $('ctLobbyAllowUndo').addEventListener('change', pushCtSettings);

  $('btnCtAddBot').addEventListener('click', () => {
    socket.emit('ct_add_bot', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCtStart').addEventListener('click', () => {
    socket.emit('ct_start_game', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCtUndo').addEventListener('click', () => {
    socket.emit('ct_undo', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCtOfferDraw').addEventListener('click', () => {
    socket.emit('ct_offer_draw', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else if (ctState?.game?.drawOfferBy === ctState?.viewerId) {
        Hub.showToast('Đã gửi lời cầu hòa cho đối thủ.');
      }
    });
  });

  $('btnCtSurrender').addEventListener('click', () => {
    socket.emit('ct_surrender', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCtRematch').addEventListener('click', () => {
    socket.emit('ct_rematch', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnCtBackLobby').addEventListener('click', () => {
    socket.emit('ct_return_lobby', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  socket.on('connect', () => {
    if (ctState && ctState.code && ctPlayerId) {
      const name = localStorage.getItem('tl_player_name') || ctInputName.value.trim() || 'Người chơi';
      socket.emit('ct_join_room', { roomCode: ctState.code, name, playerId: ctPlayerId });
    }
  });

  socket.on('ct_kicked', ({ message }) => {
    ctState = null;
    Hub.showToast(message || 'Bạn đã bị mời khỏi phòng.');
    hideAllCtViews();
    Hub.returnToHub();
  });

  socket.on('ct_state', (state) => {
    const prevStatus = ctState?.status;
    ctState = state;
    selectedCell = null;
    legalTargets = [];
    moveInFlight = false;

    if (state.status === 'PLAYING' && state.game) {
      if (state.game.moveCount > lastMoveCount && lastMoveCount >= 0) {
        if (state.game.inCheckSide) {
          Hub.sfx.chop();
        } else if (state.game.lastMove?.captured) {
          Hub.sfx.play(2, false);
        } else {
          Hub.sfx.pass();
        }
      }
      lastMoveCount = state.game.moveCount;

      const isMyTurn = state.game.turnPlayerId === state.viewerId;
      if (isMyTurn && !wasMyTurn && state.game.moveCount > 0) {
        Hub.sfx.myTurn();
      }
      wasMyTurn = isMyTurn;
    } else if (state.status === 'FINISHED' && prevStatus === 'PLAYING') {
      if (state.game?.winnerId === state.viewerId) Hub.sfx.win();
      else if (state.game?.isDraw) Hub.sfx.huongSai();
      else Hub.sfx.lose();
      wasMyTurn = false;
    } else {
      lastMoveCount = -1;
      wasMyTurn = false;
    }

    renderCt();
  });

  function ensureBoardGrid() {
    if (gridCells.length === 90) return;
    gridCells = [];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 90; i++) {
      const cell = document.createElement('div');
      cell.className = 'ct-cell';
      cell.dataset.idx = String(i);
      frag.appendChild(cell);
      gridCells.push(cell);
    }
    ctBoardGrid.innerHTML = '';
    ctBoardGrid.appendChild(frag);
  }

  function isBoardFlipped() {
    return Boolean(ctState && !ctState.isSpectator && ctState.viewerSide === 'b');
  }

  ctBoardGrid.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    e.preventDefault();
    if (moveInFlight) return;
    if (!ctState || ctState.status !== 'PLAYING' || !ctState.game || ctState.isSpectator) return;
    if (ctState.game.turnPlayerId !== ctState.viewerId) return;

    const cell = e.target.closest('.ct-cell');
    if (!cell) return;

    const idx = Number(cell.dataset.idx);
    const vr = Math.floor(idx / 9);
    const vc = idx % 9;
    const flipped = isBoardFlipped();
    const r = flipped ? 9 - vr : vr;
    const c = flipped ? 8 - vc : vc;

    const board = ctState.game.board;
    const clickedPiece = board[r][c];
    const mySide = ctState.viewerSide;

    // If a piece is already selected and user tapped a legal target -> execute move
    if (selectedCell) {
      const targetMove = legalTargets.find((m) => m.tr === r && m.tc === c);
      if (targetMove) {
        const { r: fr, c: fc } = selectedCell;
        const srcPiece = board[fr] && board[fr][fc];
        if (!srcPiece || srcPiece[0] !== mySide) {
          selectedCell = null;
          legalTargets = [];
          renderCtBoard();
          return;
        }
        selectedCell = null;
        legalTargets = [];
        moveInFlight = true;
        renderCtBoard();
        socket.emit('ct_move', { fr, fc, tr: r, tc: c }, (res) => {
          moveInFlight = false;
          if (res && !res.ok) {
            Hub.showToast(res.error);
            renderCtBoard();
          }
        });
        return;
      }
      // Tap same piece -> deselect
      if (selectedCell.r === r && selectedCell.c === c) {
        selectedCell = null;
        legalTargets = [];
        renderCtBoard();
        return;
      }
    }

    // Select own piece
    if (clickedPiece && clickedPiece[0] === mySide) {
      selectedCell = { r, c };
      legalTargets = CT.getLegalMovesForPiece(board, r, c);
      Hub.sfx.select();
      renderCtBoard();
    } else if (selectedCell) {
      selectedCell = null;
      legalTargets = [];
      renderCtBoard();
    }
  });

  function renderCt() {
    cancelAnimationFrame(ctTimerRaf);
    if (!ctState) return;

    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    viewCtEntry.classList.add('hidden');
    ctTopBar.classList.remove('hidden');

    const st = ctState.settings;
    $('ctHeaderCode').textContent = ctState.code;
    $('ctHeaderRule').textContent = st.turnSeconds > 0 ? `${st.turnSeconds}s/nước` : 'Không giới hạn';

    if (ctState.status === 'LOBBY') {
      document.body.classList.remove('in-cotuong-mode');
      Hub.hideMobileFullscreenPrompt();
      viewCtLobby.classList.remove('hidden');
      viewCtGame.classList.add('hidden');
      renderCtLobby();
    } else {
      document.body.classList.add('in-cotuong-mode');
      viewCtLobby.classList.add('hidden');
      viewCtGame.classList.remove('hidden');
      renderCtHud();
      renderCtBoard();
      Hub.maybeShowMobileFullscreenPrompt(false);
    }
  }

  function renderCtLobby() {
    const isHost = ctState.hostId === ctState.viewerId;
    const st = ctState.settings;
    $('ctLobbyCode').textContent = ctState.code;
    $('ctLobbyTurnSec').value = String(st.turnSeconds);
    $('ctLobbyAllowUndo').checked = Boolean(st.allowUndo);

    $('ctLobbySummary').textContent = [
      st.turnSeconds > 0 ? `⏱ ${st.turnSeconds}s/nước` : '⏱ Không giới hạn giờ',
      st.allowUndo ? '↩ Cho phép đi lại' : '🔒 Không đi lại',
      ctState.spectatorCount > 0 ? `👀 ${ctState.spectatorCount} khán giả` : null,
    ]
      .filter(Boolean)
      .join('  •  ');

    const grid = $('ctLobbySeats');
    grid.innerHTML = '';
    for (let i = 0; i < 2; i++) {
      const p = ctState.players[i];
      const div = document.createElement('div');
      if (!p) {
        div.className = 'seat-card empty';
        div.textContent = `Kỳ thủ ${i + 1} (${i === 0 ? 'Đỏ 帥' : 'Đen 將'}) — Đang trống`;
      } else {
        div.className = 'seat-card';
        const sideBadge =
          p.side === 'r'
            ? '<span class="ct-side-red">🔴 Quân Đỏ (帥 — Đi trước)</span>'
            : '<span class="ct-side-black">⚫ Quân Đen (將 — Đi sau)</span>';
        div.innerHTML = `
          <div class="seat-left-info">
            <div class="avatar ${p.isBot ? 'bot' : ''}">${p.isBot ? '🤖' : escapeHtml(p.name[0].toUpperCase())}</div>
            <div>
              <div><strong>${escapeHtml(p.name)}</strong>${p.id === ctState.hostId ? '<span class="tag tag-host">Chủ phòng</span>' : ''}${p.isBot ? '<span class="tag tag-bot">AI</span>' : ''}</div>
              <div class="muted">${sideBadge} • 🏆 ${p.wins} thắng</div>
            </div>
          </div>
        `;
        if (isHost && p.id !== ctState.viewerId) {
          const btn = document.createElement('button');
          btn.className = 'btn-icon btn-danger-outline';
          btn.textContent = p.isBot ? 'Xóa Bot' : 'Mời ra';
          btn.onclick = () => socket.emit('ct_remove_player', { targetId: p.id });
          div.appendChild(btn);
        }
      }
      grid.appendChild(div);
    }

    $('ctHostControls').classList.toggle('hidden', !isHost);
    $('ctGuestWait').classList.toggle('hidden', isHost);
    $('btnCtAddBot').disabled = ctState.players.length >= 2;
    $('btnCtStart').disabled = ctState.players.length < 2;
  }

  function renderCtPlayerCard(el, player, capturedList) {
    if (!player) {
      el.innerHTML = '';
      return;
    }
    el.className = `ct-player-card ${player.isTurn ? 'is-turn' : ''}`;
    const sideBadge =
      player.side === 'r'
        ? '<span class="ct-side-red">帥</span>'
        : '<span class="ct-side-black">將</span>';
    const capChars = (capturedList || []).map((p) => CT.PIECE_LABELS[p]?.han || '').join(' ');
    const hasTimer = player.isTurn && ctState.game?.turnDeadline;
    el.innerHTML = `
      <div class="caro-player-row">
        <span>${sideBadge} ${escapeHtml(player.name)}${player.id === ctState.viewerId ? ' (Bạn)' : ''}</span>
        <span class="caro-score-badge">🏆 ${player.wins}</span>
      </div>
      <div class="ct-captured-strip">${capChars ? `Ăn: ${capChars}` : '&nbsp;'}</div>
      ${
        hasTimer
          ? '<div class="caro-player-row"><span class="timer-text" data-ct-timer-text="1">⏱ --s</span></div><div class="timer-bar-wrap"><div class="timer-bar-fill" data-ct-timer-bar="1"></div></div>'
          : ''
      }
    `;
  }

  function renderCtHud() {
    const g = ctState.game;
    const isHost = ctState.hostId === ctState.viewerId;
    const flipped = isBoardFlipped();
    const pRed = ctState.players.find((p) => p.side === 'r');
    const pBlack = ctState.players.find((p) => p.side === 'b');

    const topP = flipped ? pRed : pBlack;
    const botP = flipped ? pBlack : pRed;
    const topCap = topP?.side === 'r' ? g.capturedByRed : g.capturedByBlack;
    const botCap = botP?.side === 'r' ? g.capturedByRed : g.capturedByBlack;

    renderCtPlayerCard($('ctTopPlayer'), topP, topCap);
    renderCtPlayerCard($('ctBottomPlayer'), botP, botCap);

    const statusPill = $('ctStatusText');
    if (ctState.status === 'FINISHED') {
      statusPill.textContent = g.isDraw ? `🤝 ${g.winReason}` : `🏆 ${g.winReason}`;
      statusPill.className = 'caro-status-pill win';
    } else {
      const turnPlayer = ctState.players.find((p) => p.id === g.turnPlayerId);
      const isMe = g.turnPlayerId === ctState.viewerId;
      statusPill.textContent = isMe
        ? '✨ Lượt của bạn!'
        : `Lượt: ${turnPlayer ? turnPlayer.name : ''}`;
      statusPill.className = 'caro-status-pill';
    }

    const checkBanner = $('ctCheckBanner');
    checkBanner.classList.toggle('hidden', !g.inCheckSide || ctState.status === 'FINISHED');

    const specBadge = $('ctSpectatorInfo');
    if (ctState.isSpectator || ctState.spectatorCount > 0) {
      specBadge.textContent = ctState.isSpectator
        ? `👀 Đang xem (${ctState.spectatorCount} khán giả)`
        : `👀 ${ctState.spectatorCount} khán giả`;
      specBadge.classList.remove('hidden');
    } else {
      specBadge.classList.add('hidden');
    }

    const isPlaying = ctState.status === 'PLAYING';
    const canAct = isPlaying && !ctState.isSpectator;
    const btnUndo = $('btnCtUndo');
    const btnDraw = $('btnCtOfferDraw');
    btnUndo.classList.toggle('hidden', !canAct || !ctState.settings.allowUndo);
    btnUndo.disabled = !g.canUndo;

    const hasBot = ctState.players.some((p) => p.isBot);
    btnDraw.classList.toggle('hidden', !canAct || hasBot);
    if (g.drawOfferBy && g.drawOfferBy !== ctState.viewerId) {
      btnDraw.textContent = '🤝 Đồng ý hòa!';
      btnDraw.className = 'btn btn-gold';
    } else if (g.drawOfferBy === ctState.viewerId) {
      btnDraw.textContent = '⏳ Đã xin hòa';
      btnDraw.className = 'btn btn-secondary';
    } else {
      btnDraw.textContent = '🤝 Cầu hòa';
      btnDraw.className = 'btn btn-secondary';
    }

    $('btnCtSurrender').classList.toggle('hidden', !canAct);
    $('btnCtRematch').classList.toggle('hidden', isPlaying || !isHost);
    $('btnCtBackLobby').classList.toggle('hidden', isPlaying || !isHost);

    if (isPlaying && g.turnDeadline) startCtTimerLoop();
  }

  function renderCtBoard() {
    ensureBoardGrid();
    const g = ctState.game;
    const flipped = isBoardFlipped();
    const targetMap = new Map();
    for (const m of legalTargets) {
      targetMap.set(`${m.tr},${m.tc}`, Boolean(m.captured));
    }

    for (let vr = 0; vr < 10; vr++) {
      for (let vc = 0; vc < 9; vc++) {
        const r = flipped ? 9 - vr : vr;
        const c = flipped ? 8 - vc : vc;
        const cell = gridCells[vr * 9 + vc];
        const piece = g.board[r][c];
        const key = `${r},${c}`;
        const isTarget = targetMap.has(key);
        const isCaptureTarget = targetMap.get(key) === true;

        const isLastFrom = Boolean(g.lastMove && g.lastMove.fr === r && g.lastMove.fc === c);
        const isLastTo = Boolean(g.lastMove && g.lastMove.tr === r && g.lastMove.tc === c);
        const isSelected = Boolean(selectedCell && selectedCell.r === r && selectedCell.c === c);
        const isCheckedKing = Boolean(piece && piece[1] === 'K' && g.inCheckSide === piece[0]);

        cell.classList.toggle('last-from', isLastFrom);
        cell.classList.toggle('last-to', isLastTo);
        cell.classList.toggle('can-capture', isCaptureTarget);

        // Diff-update inner DOM ONLY when piece or dot state actually changes (zero flicker, 60fps!)
        const contentKey = piece ? `P:${piece}` : isTarget ? 'D' : 'E';
        if (cell.dataset.ck !== contentKey) {
          cell.dataset.ck = contentKey;
          if (piece) {
            const info = CT.PIECE_LABELS[piece];
            const sideCls = piece[0] === 'r' ? 'red' : 'black';
            cell.innerHTML = `<div class="ct-piece ${sideCls}">${info ? info.han : ''}</div>`;
          } else if (isTarget) {
            cell.innerHTML = '<div class="ct-move-dot"></div>';
          } else {
            cell.innerHTML = '';
          }
        }

        if (piece) {
          const pieceEl = cell.firstElementChild;
          if (pieceEl) {
            pieceEl.classList.toggle('selected', isSelected);
            pieceEl.classList.toggle('in-check', isCheckedKing);
          }
        }
      }
    }
  }

  function startCtTimerLoop() {
    let prevSec = -1;
    function tick() {
      if (!ctState || ctState.status !== 'PLAYING' || !ctState.game?.turnDeadline) return;
      const remaining = Math.max(0, ctState.game.turnDeadline - Date.now());
      const pct = Math.min(100, (remaining / ctState.game.turnTimeoutMs) * 100);
      const secs = Math.ceil(remaining / 1000);
      document.querySelectorAll('[data-ct-timer-bar="1"]').forEach((bar) => {
        bar.style.width = `${pct}%`;
      });
      if (secs !== prevSec) {
        prevSec = secs;
        document.querySelectorAll('[data-ct-timer-text="1"]').forEach((txt) => {
          txt.textContent = `⏱ ${secs}s`;
          txt.classList.toggle('urgent', secs <= 10);
        });
      }
      if (remaining > 0) ctTimerRaf = requestAnimationFrame(tick);
    }
    tick();
  }
})();
