(() => {
  const Hub = window.GameHub;
  const CV = window.CoVuaEngine;
  if (!Hub || !CV) return;

  const { socket } = Hub;
  const $ = (id) => document.getElementById(id);

  const cvTopBar = $('cvTopBar');
  const viewCvEntry = $('viewCvEntry');
  const viewCvLobby = $('viewCvLobby');
  const viewCvGame = $('viewCvGame');
  const cvInputName = $('cvInputName');
  const cvInputRoomCode = $('cvInputRoomCode');
  const cvEntryError = $('cvEntryError');
  const cvBoardGrid = $('cvBoardGrid');
  const modalCvPromo = $('modalCvPromo');

  let cvPlayerId = localStorage.getItem('cv_player_id') || '';
  let cvState = null;
  let cvTimerRaf = null;
  let selectedCell = null;
  let legalTargets = [];
  let pendingPromotionMove = null;
  let moveInFlight = false;
  let lastMoveCount = -1;
  let wasMyTurn = false;
  let gridCells = [];

  cvInputName.value = localStorage.getItem('tl_player_name') || '';

  cvInputRoomCode.addEventListener('input', () => {
    cvInputRoomCode.value = cvInputRoomCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showCvError(msg) {
    cvEntryError.textContent = msg;
    cvEntryError.classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function hideAllCvViews() {
    document.body.classList.remove('in-covua-mode');
    Hub.hideMobileFullscreenPrompt();
    cvTopBar.classList.add('hidden');
    viewCvEntry.classList.add('hidden');
    viewCvLobby.classList.add('hidden');
    viewCvGame.classList.add('hidden');
    modalCvPromo.classList.add('hidden');
    cvEntryError.classList.add('hidden');
    cancelAnimationFrame(cvTimerRaf);
  }

  function openEntry(prefillRoom = '') {
    hideAllCvViews();
    cvInputName.value = localStorage.getItem('tl_player_name') || cvInputName.value;
    if (prefillRoom) cvInputRoomCode.value = prefillRoom.replace(/\D/g, '').slice(0, 6);
    viewCvEntry.classList.remove('hidden');
    cvInputName.focus();
  }

  window.CoVuaApp = { openEntry, hideAll: hideAllCvViews };

  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'covua') {
    openEntry(params.get('room') || '');
  }

  $('btnCvBackHub').addEventListener('click', () => {
    hideAllCvViews();
    Hub.returnToHub();
  });

  $('btnCvCreate').addEventListener('click', () => {
    const name = cvInputName.value.trim();
    if (!name) return showCvError('Vui lòng nhập tên hiển thị của bạn.');
    localStorage.setItem('tl_player_name', name);
    cvEntryError.classList.add('hidden');

    const settings = {
      turnSeconds: Number($('cvCreateTurnSec').value),
      allowUndo: $('cvCreateAllowUndo').checked,
    };

    socket.emit('cv_create_room', { name, playerId: cvPlayerId || undefined, settings }, (res) => {
      if (!res || !res.ok) return showCvError(res?.error || 'Không thể tạo phòng Cờ Vua.');
      cvPlayerId = res.playerId;
      localStorage.setItem('cv_player_id', cvPlayerId);
      history.replaceState(null, '', `/?game=covua&room=${res.roomCode}`);
    });
  });

  $('btnCvJoin').addEventListener('click', () => {
    const name = cvInputName.value.trim();
    const roomCode = cvInputRoomCode.value.trim();
    if (!name) return showCvError('Vui lòng nhập tên hiển thị của bạn.');
    if (!roomCode) return showCvError('Vui lòng nhập mã phòng 5 số.');
    localStorage.setItem('tl_player_name', name);
    cvEntryError.classList.add('hidden');

    socket.emit('cv_join_room', { roomCode, name, playerId: cvPlayerId || undefined }, (res) => {
      if (!res || !res.ok) return showCvError(res?.error || 'Không thể vào phòng Cờ Vua.');
      cvPlayerId = res.playerId;
      localStorage.setItem('cv_player_id', cvPlayerId);
      history.replaceState(null, '', `/?game=covua&room=${res.roomCode}`);
    });
  });

  $('btnCvCopyCode').addEventListener('click', () => {
    if (!cvState) return;
    navigator.clipboard.writeText(cvState.code).then(
      () => Hub.showToast(`Đã copy mã phòng Cờ Vua: ${cvState.code}`),
      () => Hub.showToast(`Mã phòng: ${cvState.code}`)
    );
  });

  $('btnCvCopyLink').addEventListener('click', () => {
    if (!cvState) return;
    const url = `${window.location.origin}/?game=covua&room=${cvState.code}`;
    navigator.clipboard.writeText(url).then(
      () => Hub.showToast('Đã copy link mời bạn bè vào bàn Cờ Vua!'),
      () => Hub.showToast(url)
    );
  });

  $('btnCvSound').addEventListener('click', () => {
    const on = Hub.toggleSound();
    Hub.showToast(on ? 'Đã bật âm thanh' : 'Đã tắt âm thanh');
  });

  $('btnCvFullscreen').addEventListener('click', () => Hub.toggleFullscreen(false));

  $('btnCvLeave').addEventListener('click', () => {
    socket.emit('cv_leave_room');
    cvState = null;
    selectedCell = null;
    legalTargets = [];
    hideAllCvViews();
    Hub.returnToHub();
  });

  function pushCvSettings() {
    if (!cvState || cvState.hostId !== cvState.viewerId || cvState.status !== 'LOBBY') return;
    socket.emit('cv_update_settings', {
      settings: {
        turnSeconds: Number($('cvLobbyTurnSec').value),
        allowUndo: $('cvLobbyAllowUndo').checked,
      },
    });
  }
  $('cvLobbyTurnSec').addEventListener('change', pushCvSettings);
  $('cvLobbyAllowUndo').addEventListener('change', pushCvSettings);

  $('btnCvAddBot').addEventListener('click', () => {
    socket.emit('cv_add_bot', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });
  $('btnCvStart').addEventListener('click', () => {
    socket.emit('cv_start_game', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });
  $('btnCvUndo').addEventListener('click', () => {
    socket.emit('cv_undo', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });
  $('btnCvOfferDraw').addEventListener('click', () => {
    socket.emit('cv_offer_draw', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else if (cvState?.game?.drawOfferBy === cvState?.viewerId) Hub.showToast('Đã gửi lời cầu hòa cho đối thủ.');
    });
  });
  $('btnCvSurrender').addEventListener('click', () => {
    socket.emit('cv_surrender', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });
  $('btnCvRematch').addEventListener('click', () => {
    socket.emit('cv_rematch', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });
  $('btnCvBackLobby').addEventListener('click', () => {
    socket.emit('cv_return_lobby', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });

  // Promotion choice buttons
  document.querySelectorAll('.cv-promo-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!pendingPromotionMove) return;
      const { fr, fc, tr, tc } = pendingPromotionMove;
      const promo = btn.dataset.promo || 'Q';
      pendingPromotionMove = null;
      modalCvPromo.classList.add('hidden');
      emitMove(fr, fc, tr, tc, promo);
    });
  });

  socket.on('connect', () => {
    if (cvState && cvState.code && cvPlayerId) {
      const name = localStorage.getItem('tl_player_name') || cvInputName.value.trim() || 'Người chơi';
      socket.emit('cv_join_room', { roomCode: cvState.code, name, playerId: cvPlayerId });
    }
  });

  socket.on('cv_kicked', ({ message }) => {
    cvState = null;
    Hub.showToast(message || 'Bạn đã bị mời khỏi phòng.');
    hideAllCvViews();
    Hub.returnToHub();
  });

  socket.on('cv_state', (state) => {
    const prevStatus = cvState?.status;
    cvState = state;
    selectedCell = null;
    legalTargets = [];
    pendingPromotionMove = null;
    modalCvPromo.classList.add('hidden');
    moveInFlight = false;

    if (state.status === 'PLAYING' && state.game) {
      if (state.game.moveCount > lastMoveCount && lastMoveCount >= 0) {
        if (state.game.inCheckSide) Hub.sfx.chop();
        else if (state.game.lastMove?.captured) Hub.sfx.play(2, false);
        else Hub.sfx.pass();
      }
      lastMoveCount = state.game.moveCount;

      const isMyTurn = state.game.turnPlayerId === state.viewerId;
      if (isMyTurn && !wasMyTurn && state.game.moveCount > 0) Hub.sfx.myTurn();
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

    renderCv();
  });

  function ensureBoardGrid() {
    if (gridCells.length === 64) return;
    gridCells = [];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 64; i++) {
      const vr = Math.floor(i / 8);
      const vc = i % 8;
      const cell = document.createElement('div');
      cell.className = `cv-sq ${(vr + vc) % 2 === 0 ? 'light' : 'dark'}`;
      cell.dataset.idx = String(i);
      frag.appendChild(cell);
      gridCells.push(cell);
    }
    cvBoardGrid.innerHTML = '';
    cvBoardGrid.appendChild(frag);
  }

  function isBoardFlipped() {
    return Boolean(cvState && !cvState.isSpectator && cvState.viewerSide === 'b');
  }

  function emitMove(fr, fc, tr, tc, promotion = 'Q') {
    selectedCell = null;
    legalTargets = [];
    moveInFlight = true;
    renderCvBoard();
    socket.emit('cv_move', { fr, fc, tr, tc, promotion }, (res) => {
      moveInFlight = false;
      if (res && !res.ok) {
        Hub.showToast(res.error);
        renderCvBoard();
      }
    });
  }

  cvBoardGrid.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    e.preventDefault();
    if (moveInFlight) return;
    if (!cvState || cvState.status !== 'PLAYING' || !cvState.game || cvState.isSpectator) return;
    if (cvState.game.turnPlayerId !== cvState.viewerId) return;

    const cell = e.target.closest('.cv-sq');
    if (!cell) return;

    const idx = Number(cell.dataset.idx);
    const vr = Math.floor(idx / 8);
    const vc = idx % 8;
    const flipped = isBoardFlipped();
    const r = flipped ? 7 - vr : vr;
    const c = flipped ? 7 - vc : vc;

    const st = cvState.game.state;
    const clickedPiece = st.board[r][c];
    const mySide = cvState.viewerSide;

    if (selectedCell) {
      const targetMove = legalTargets.find((m) => m.tr === r && m.tc === c);
      if (targetMove) {
        const { r: fr, c: fc } = selectedCell;
        if (targetMove.isPromotion) {
          pendingPromotionMove = { fr, fc, tr: r, tc: c };
          modalCvPromo.classList.remove('hidden');
          return;
        }
        emitMove(fr, fc, r, c, 'Q');
        return;
      }
      if (selectedCell.r === r && selectedCell.c === c) {
        selectedCell = null;
        legalTargets = [];
        renderCvBoard();
        return;
      }
    }

    if (clickedPiece && clickedPiece[0] === mySide) {
      selectedCell = { r, c };
      legalTargets = CV.getLegalMovesForPiece(st, r, c);
      Hub.sfx.select();
      renderCvBoard();
    } else if (selectedCell) {
      selectedCell = null;
      legalTargets = [];
      renderCvBoard();
    }
  });

  function renderCv() {
    cancelAnimationFrame(cvTimerRaf);
    if (!cvState) return;

    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    viewCvEntry.classList.add('hidden');
    cvTopBar.classList.remove('hidden');

    const st = cvState.settings;
    $('cvHeaderCode').textContent = cvState.code;
    $('cvHeaderRule').textContent = st.turnSeconds > 0 ? `${st.turnSeconds}s/nước` : 'Không giới hạn';

    if (cvState.status === 'LOBBY') {
      document.body.classList.remove('in-covua-mode');
      Hub.hideMobileFullscreenPrompt();
      viewCvLobby.classList.remove('hidden');
      viewCvGame.classList.add('hidden');
      renderCvLobby();
    } else {
      document.body.classList.add('in-covua-mode');
      viewCvLobby.classList.add('hidden');
      viewCvGame.classList.remove('hidden');
      renderCvHud();
      renderCvBoard();
      Hub.maybeShowMobileFullscreenPrompt(false);
    }
  }

  function renderCvLobby() {
    const isHost = cvState.hostId === cvState.viewerId;
    const st = cvState.settings;
    $('cvLobbyCode').textContent = cvState.code;
    $('cvLobbyTurnSec').value = String(st.turnSeconds);
    $('cvLobbyAllowUndo').checked = Boolean(st.allowUndo);

    $('cvLobbySummary').textContent = [
      st.turnSeconds > 0 ? `⏱ ${st.turnSeconds}s/nước` : '⏱ Không giới hạn giờ',
      st.allowUndo ? '↩ Cho phép đi lại' : '🔒 Không đi lại',
      cvState.spectatorCount > 0 ? `👀 ${cvState.spectatorCount} khán giả` : null,
    ].filter(Boolean).join('  •  ');

    const grid = $('cvLobbySeats');
    grid.innerHTML = '';
    for (let i = 0; i < 2; i++) {
      const p = cvState.players[i];
      const div = document.createElement('div');
      if (!p) {
        div.className = 'seat-card empty';
        div.textContent = `Kỳ thủ ${i + 1} (${i === 0 ? 'Trắng ♔' : 'Đen ♚'}) — Đang trống`;
      } else {
        div.className = 'seat-card';
        const sideBadge = p.side === 'w'
          ? '<span style="color:#f8fafc;font-weight:800">⬜ Quân Trắng (♔ — Đi trước)</span>'
          : '<span style="color:#94a3b8;font-weight:800">⬛ Quân Đen (♚ — Đi sau)</span>';
        div.innerHTML = `
          <div class="seat-left-info">
            <div class="avatar ${p.isBot ? 'bot' : ''}">${p.isBot ? '🤖' : escapeHtml(p.name[0].toUpperCase())}</div>
            <div>
              <div><strong>${escapeHtml(p.name)}</strong>${p.id === cvState.hostId ? '<span class="tag tag-host">Chủ phòng</span>' : ''}${p.isBot ? '<span class="tag tag-bot">AI</span>' : ''}</div>
              <div class="muted">${sideBadge} • 🏆 ${p.wins} thắng</div>
            </div>
          </div>
        `;
        if (isHost && p.id !== cvState.viewerId) {
          const btn = document.createElement('button');
          btn.className = 'btn-icon btn-danger-outline';
          btn.textContent = p.isBot ? 'Xóa Bot' : 'Mời ra';
          btn.onclick = () => socket.emit('cv_remove_player', { targetId: p.id });
          div.appendChild(btn);
        }
      }
      grid.appendChild(div);
    }

    $('cvHostControls').classList.toggle('hidden', !isHost);
    $('cvGuestWait').classList.toggle('hidden', isHost);
    $('btnCvAddBot').disabled = cvState.players.length >= 2;
    $('btnCvStart').disabled = cvState.players.length < 2;
  }

  function renderCvPlayerCard(el, player, capturedList) {
    if (!player) { el.innerHTML = ''; return; }
    el.className = `cv-player-card ${player.isTurn ? 'is-turn' : ''}`;
    const icon = player.side === 'w' ? '♔' : '♚';
    const capChars = (capturedList || []).map((p) => CV.PIECE_GLYPHS[p] || '').join('');
    const hasTimer = player.isTurn && cvState.game?.turnDeadline;
    el.innerHTML = `
      <div class="caro-player-row">
        <span>${icon} ${escapeHtml(player.name)}${player.id === cvState.viewerId ? ' (Bạn)' : ''}</span>
        <span class="caro-score-badge">🏆 ${player.wins}</span>
      </div>
      <div class="cv-captured-strip">${capChars ? `Ăn: ${capChars}` : '&nbsp;'}</div>
      ${hasTimer ? '<div class="caro-player-row"><span class="timer-text" data-cv-timer-text="1">⏱ --s</span></div><div class="timer-bar-wrap"><div class="timer-bar-fill" data-cv-timer-bar="1"></div></div>' : ''}
    `;
  }

  function renderCvHud() {
    const g = cvState.game;
    const isHost = cvState.hostId === cvState.viewerId;
    const flipped = isBoardFlipped();
    const pW = cvState.players.find((p) => p.side === 'w');
    const pB = cvState.players.find((p) => p.side === 'b');

    const topP = flipped ? pW : pB;
    const botP = flipped ? pB : pW;
    renderCvPlayerCard($('cvTopPlayer'), topP, topP?.side === 'w' ? g.capturedByWhite : g.capturedByBlack);
    renderCvPlayerCard($('cvBottomPlayer'), botP, botP?.side === 'w' ? g.capturedByWhite : g.capturedByBlack);

    const statusPill = $('cvStatusText');
    if (cvState.status === 'FINISHED') {
      statusPill.textContent = g.isDraw ? `🤝 ${g.winReason}` : `🏆 ${g.winReason}`;
      statusPill.className = 'caro-status-pill win';
    } else {
      const turnPlayer = cvState.players.find((p) => p.id === g.turnPlayerId);
      const isMe = g.turnPlayerId === cvState.viewerId;
      statusPill.textContent = isMe ? '✨ Lượt của bạn!' : `Lượt: ${turnPlayer ? turnPlayer.name : ''}`;
      statusPill.className = 'caro-status-pill';
    }

    $('cvCheckBanner').classList.toggle('hidden', !g.inCheckSide || cvState.status === 'FINISHED');

    const specBadge = $('cvSpectatorInfo');
    if (cvState.isSpectator || cvState.spectatorCount > 0) {
      specBadge.textContent = cvState.isSpectator
        ? `👀 Đang xem (${cvState.spectatorCount} khán giả)`
        : `👀 ${cvState.spectatorCount} khán giả`;
      specBadge.classList.remove('hidden');
    } else {
      specBadge.classList.add('hidden');
    }

    const isPlaying = cvState.status === 'PLAYING';
    const canAct = isPlaying && !cvState.isSpectator;
    const btnUndo = $('btnCvUndo');
    const btnDraw = $('btnCvOfferDraw');
    btnUndo.classList.toggle('hidden', !canAct || !cvState.settings.allowUndo);
    btnUndo.disabled = !g.canUndo;

    const hasBot = cvState.players.some((p) => p.isBot);
    btnDraw.classList.toggle('hidden', !canAct || hasBot);
    if (g.drawOfferBy && g.drawOfferBy !== cvState.viewerId) {
      btnDraw.textContent = '🤝 Đồng ý hòa!';
      btnDraw.className = 'btn btn-gold';
    } else if (g.drawOfferBy === cvState.viewerId) {
      btnDraw.textContent = '⏳ Đã xin hòa';
      btnDraw.className = 'btn btn-secondary';
    } else {
      btnDraw.textContent = '🤝 Cầu hòa';
      btnDraw.className = 'btn btn-secondary';
    }

    $('btnCvSurrender').classList.toggle('hidden', !canAct);
    $('btnCvRematch').classList.toggle('hidden', isPlaying || !isHost);
    $('btnCvBackLobby').classList.toggle('hidden', isPlaying || !isHost);

    if (isPlaying && g.turnDeadline) startCvTimerLoop();
  }

  function renderCvBoard() {
    ensureBoardGrid();
    const g = cvState.game;
    const board = g.state.board;
    const flipped = isBoardFlipped();
    const targetMap = new Map();
    for (const m of legalTargets) targetMap.set(`${m.tr},${m.tc}`, Boolean(m.captured));

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flipped ? 7 - vr : vr;
        const c = flipped ? 7 - vc : vc;
        const cell = gridCells[vr * 8 + vc];
        const piece = board[r][c];
        const key = `${r},${c}`;
        const isTarget = targetMap.has(key);
        const isCaptureTarget = targetMap.get(key) === true;

        const isLastFrom = Boolean(g.lastMove && g.lastMove.fr === r && g.lastMove.fc === c);
        const isLastTo = Boolean(g.lastMove && g.lastMove.tr === r && g.lastMove.tc === c);
        const isSelected = Boolean(selectedCell && selectedCell.r === r && selectedCell.c === c);
        const isCheckedKing = Boolean(piece && piece[1] === 'K' && g.inCheckSide === piece[0]);

        cell.classList.toggle('last-move', isLastFrom || isLastTo);
        cell.classList.toggle('selected', isSelected);
        cell.classList.toggle('can-capture', isCaptureTarget);
        cell.classList.toggle('in-check', isCheckedKing);

        const contentKey = piece ? `P:${piece}` : isTarget ? 'D' : 'E';
        if (cell.dataset.ck !== contentKey) {
          cell.dataset.ck = contentKey;
          if (piece) {
            const sideCls = piece[0] === 'w' ? 'white' : 'black';
            cell.innerHTML = `<span class="cv-piece ${sideCls}">${CV.PIECE_GLYPHS[piece] || ''}</span>`;
          } else if (isTarget) {
            cell.innerHTML = '<span class="cv-dot"></span>';
          } else {
            cell.innerHTML = '';
          }
        }
      }
    }
  }

  function startCvTimerLoop() {
    let prevSec = -1;
    function tick() {
      if (!cvState || cvState.status !== 'PLAYING' || !cvState.game?.turnDeadline) return;
      const remaining = Math.max(0, cvState.game.turnDeadline - Date.now());
      const pct = Math.min(100, (remaining / cvState.game.turnTimeoutMs) * 100);
      const secs = Math.ceil(remaining / 1000);
      document.querySelectorAll('[data-cv-timer-bar="1"]').forEach((bar) => { bar.style.width = `${pct}%`; });
      if (secs !== prevSec) {
        prevSec = secs;
        document.querySelectorAll('[data-cv-timer-text="1"]').forEach((txt) => {
          txt.textContent = `⏱ ${secs}s`;
          txt.classList.toggle('urgent', secs <= 10);
        });
      }
      if (remaining > 0) cvTimerRaf = requestAnimationFrame(tick);
    }
    tick();
  }
})();
