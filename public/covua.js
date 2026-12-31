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

  // Crisp Staunton Tournament SVG vector pieces (consistent & razor-sharp on all phones & desktops!)
  const PIECE_SVGS = {
    wK: '<svg viewBox="0 0 45 45"><g fill="#fff" stroke="#18181b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/><path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" fill="none"/></g></svg>',
    wQ: '<svg viewBox="0 0 45 45"><g fill="#fff" stroke="#18181b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.6"/><circle cx="14" cy="9" r="2.6"/><circle cx="22.5" cy="8" r="2.6"/><circle cx="31" cy="9" r="2.6"/><circle cx="39" cy="12" r="2.6"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/></g></svg>',
    wR: '<svg viewBox="0 0 45 45"><g fill="#fff" stroke="#18181b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" stroke-linecap="butt"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path d="M11 14h23" fill="none" stroke-linejoin="miter"/></g></svg>',
    wB: '<svg viewBox="0 0 45 45"><g fill="#fff" stroke="#18181b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" fill="none" stroke-linejoin="miter"/></g></svg>',
    wN: '<svg viewBox="0 0 45 45"><g fill="#fff" stroke="#18181b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="9.5" cy="25.5" r=".7" fill="#18181b"/><circle cx="15" cy="15.5" r="1.1" fill="#18181b"/></g></svg>',
    wP: '<svg viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#18181b" stroke-width="1.6" stroke-linecap="round"/></svg>',
    bK: '<svg viewBox="0 0 45 45"><g fill="#1c1f24" stroke="#111317" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" fill="none" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/><path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" fill="none" stroke="#e2e8f0" stroke-width="1.3"/></g></svg>',
    bQ: '<svg viewBox="0 0 45 45"><g fill="#1c1f24" stroke="#111317" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.6"/><circle cx="14" cy="9" r="2.6"/><circle cx="22.5" cy="8" r="2.6"/><circle cx="31" cy="9" r="2.6"/><circle cx="39" cy="12" r="2.6"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 30c3.5-1 19.5-1 23 0M11.5 33.5c6-1 16-1 22 0M11.5 37c6-1 16-1 22 0" fill="none" stroke="#e2e8f0" stroke-width="1.3"/></g></svg>',
    bR: '<svg viewBox="0 0 45 45"><g fill="#1c1f24" stroke="#111317" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12.5 32l1.5-2.5h17l1.5 2.5h-20zM12 36v-4h21v4H12z"/><path d="M14 29.5v-13h17v13H14zM14 16.5L11 14h23l-3 2.5H14zM11 14V9h4v2h5V9h5v2h5V9h4v5H11z"/><path d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23" fill="none" stroke="#e2e8f0" stroke-width="1.2"/></g></svg>',
    bB: '<svg viewBox="0 0 45 45"><g fill="#1c1f24" stroke="#111317" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" fill="none" stroke="#e2e8f0" stroke-width="1.4"/></g></svg>',
    bN: '<svg viewBox="0 0 45 45"><g fill="#1c1f24" stroke="#111317" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="9.5" cy="25.5" r=".7" fill="#e2e8f0" stroke="#e2e8f0"/><circle cx="15" cy="15.5" r="1.1" fill="#e2e8f0" stroke="#e2e8f0"/><path d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39l-.05.5h2.25l.05-.5c.5-10.06-.88-16.85-3.25-21.34-2.37-4.49-5.79-6.64-9.19-7.16l-.51-.1z" fill="#e2e8f0" stroke="none" opacity="0.32"/></g></svg>',
    bP: '<svg viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#1c1f24" stroke="#111317" stroke-width="1.5" stroke-linecap="round"/></svg>',
  };

  function pieceSvgHtml(code, cls = 'cv-piece-svg') {
    const raw = PIECE_SVGS[code];
    if (!raw) return '';
    return raw.replace('<svg ', `<svg class="${cls}" `);
  }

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
    const icon = player.side === 'w' ? '⬜' : '⬛';
    const capHtml = (capturedList || []).map((p) => pieceSvgHtml(p, 'cv-cap-icon')).join('');
    const hasTimer = player.isTurn && cvState.game?.turnDeadline;
    el.innerHTML = `
      <div class="caro-player-row">
        <span>${icon} ${escapeHtml(player.name)}${player.id === cvState.viewerId ? ' (Bạn)' : ''}</span>
        <span class="caro-score-badge">🏆 ${player.wins}</span>
      </div>
      <div class="cv-captured-strip">${capHtml || '&nbsp;'}</div>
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

    const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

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

        const rankLabel = vc === 0 ? String(8 - r) : '';
        const fileLabel = vr === 7 ? FILES[c] : '';
        const contentKey = `${piece ? `P:${piece}` : isTarget ? 'D' : 'E'}|${rankLabel}|${fileLabel}`;
        if (cell.dataset.ck !== contentKey) {
          cell.dataset.ck = contentKey;
          let html = '';
          if (rankLabel) html += `<span class="cv-coord-rank">${rankLabel}</span>`;
          if (fileLabel) html += `<span class="cv-coord-file">${fileLabel}</span>`;
          if (piece) {
            html += pieceSvgHtml(piece);
          } else if (isTarget) {
            html += '<span class="cv-dot"></span>';
          }
          cell.innerHTML = html;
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
