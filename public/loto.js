(() => {
  const Hub = window.GameHub;
  const L = window.LotoEngine;
  if (!Hub || !L) return;
  const socket = Hub.socket;
  const $ = (id) => document.getElementById(id);

  let ltPlayerId = localStorage.getItem('lt_player_id') || '';
  let ltState = null;
  let markedNumbers = new Set();
  let autoMark = false;
  let voiceEnabled = true;
  let lastSpokenNumber = null;
  let lastRoundNumber = 0;

  const ltTopBar = $('ltTopBar');
  const viewLtEntry = $('viewLtEntry');
  const viewLtLobby = $('viewLtLobby');
  const viewLtGame = $('viewLtGame');
  const ltInputName = $('ltInputName');
  const ltInputCode = $('ltInputCode');
  const ltEntryError = $('ltEntryError');

  ltInputName.value = localStorage.getItem('tl_player_name') || '';

  ltInputCode.addEventListener('input', () => {
    ltInputCode.value = ltInputCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showError(msg) {
    ltEntryError.textContent = msg;
    ltEntryError.classList.remove('hidden');
  }

  function hideAllLtViews() {
    document.body.classList.remove('in-loto-mode');
    ltTopBar.classList.add('hidden');
    viewLtEntry.classList.add('hidden');
    viewLtLobby.classList.add('hidden');
    viewLtGame.classList.add('hidden');
  }

  function openEntry() {
    ltState = null;
    ltEntryError.classList.add('hidden');
    ltInputName.value = localStorage.getItem('tl_player_name') || ltInputName.value;
    hideAllLtViews();
    viewLtEntry.classList.remove('hidden');
    ltInputName.focus();
  }

  function speakVietnamese(text) {
    if (!voiceEnabled || !Hub.getSoundEnabled()) return;
    if (typeof window.speechSynthesis === 'undefined') return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'vi-VN';
      u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  function copyLtCode() {
    if (!ltState) return;
    navigator.clipboard.writeText(ltState.code).then(
      () => Hub.showToast(`Đã copy mã phòng Lô Tô: ${ltState.code}`),
      () => Hub.showToast(`Mã phòng Lô Tô: ${ltState.code}`)
    );
  }

  function copyLtLink() {
    if (!ltState) return;
    const url = `${window.location.origin}/?game=loto&room=${ltState.code}`;
    navigator.clipboard.writeText(url).then(
      () => Hub.showToast(`Đã copy link mời phòng Lô Tô ${ltState.code}!`),
      () => Hub.showToast(`Mã phòng Lô Tô: ${ltState.code}`)
    );
  }

  $('btnLtBackToHub').addEventListener('click', () => {
    hideAllLtViews();
    Hub.returnToHub();
  });

  $('btnLtCreate').addEventListener('click', () => {
    const name = ltInputName.value.trim();
    if (!name) return showError('Vui lòng nhập tên của bạn.');
    localStorage.setItem('tl_player_name', name);
    ltEntryError.classList.add('hidden');
    socket.emit('lt_create_room', { name, playerId: ltPlayerId }, (res) => {
      if (!res || !res.ok) return showError(res?.error || 'Không thể tạo phòng.');
      ltPlayerId = res.playerId;
      localStorage.setItem('lt_player_id', ltPlayerId);
      history.replaceState(null, '', `/?game=loto&room=${res.roomCode}`);
    });
  });

  $('btnLtJoin').addEventListener('click', () => {
    const name = ltInputName.value.trim();
    const roomCode = ltInputCode.value.trim();
    if (!name) return showError('Vui lòng nhập tên của bạn.');
    if (!roomCode) return showError('Vui lòng nhập mã phòng.');
    localStorage.setItem('tl_player_name', name);
    ltEntryError.classList.add('hidden');
    socket.emit('lt_join_room', { name, roomCode, playerId: ltPlayerId }, (res) => {
      if (!res || !res.ok) return showError(res?.error || 'Không thể vào phòng.');
      ltPlayerId = res.playerId;
      localStorage.setItem('lt_player_id', ltPlayerId);
      history.replaceState(null, '', `/?game=loto&room=${res.roomCode}`);
    });
  });

  $('btnLtCopyCode').addEventListener('click', copyLtCode);
  $('btnLtCopyLink').addEventListener('click', copyLtLink);
  $('btnLtLobbyCopyLink').addEventListener('click', copyLtLink);
  $('btnLtSound').addEventListener('click', () => Hub.toggleSound());
  $('btnLtFullscreen').addEventListener('click', () => Hub.toggleFullscreen(false));

  $('btnLtVoice').addEventListener('click', () => {
    voiceEnabled = !voiceEnabled;
    $('btnLtVoice').textContent = voiceEnabled ? '🗣️ Đọc' : '🔇 Tắt đọc';
  });

  $('btnLtBoard90').addEventListener('click', () => {
    renderBoard90();
    $('modalLtBoard90').classList.remove('hidden');
  });
  $('btnCloseLtBoard90').addEventListener('click', () => $('modalLtBoard90').classList.add('hidden'));
  $('modalLtBoard90').addEventListener('click', (e) => {
    if (e.target === $('modalLtBoard90')) $('modalLtBoard90').classList.add('hidden');
  });

  $('btnLtLeave').addEventListener('click', () => {
    socket.emit('lt_leave_room');
    ltState = null;
    markedNumbers.clear();
    hideAllLtViews();
    Hub.returnToHub();
  });

  $('btnLtReroll').addEventListener('click', () => {
    socket.emit('lt_reroll_ticket', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.sfx.deal();
    });
  });

  $('btnLtReady').addEventListener('click', () => {
    socket.emit('lt_toggle_ready', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.sfx.select();
    });
  });

  $('btnLtStart').addEventListener('click', () => {
    socket.emit('lt_start_game', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnLtNewRound').addEventListener('click', () => {
    // Return everyone to Lobby so each player picks a fresh ticket & clicks Ready
    socket.emit('lt_return_lobby', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnLtBackLobby').addEventListener('click', () => {
    socket.emit('lt_return_lobby', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnLtDraw').addEventListener('click', () => {
    socket.emit('lt_draw', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnLtAutoDraw').addEventListener('click', () => {
    const cur = ltState?.autoDrawIntervalSec || 0;
    const next = cur === 0 ? 4 : cur === 4 ? 3 : 0; // wait: server accepts 0, 3, 5
    const nextSec = cur === 0 ? 5 : cur === 5 ? 3 : 0;
    socket.emit('lt_set_auto', { intervalSec: nextSec }, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnLtAutoMark').addEventListener('click', () => {
    autoMark = !autoMark;
    $('btnLtAutoMark').textContent = autoMark ? '☑ Tự dò: Bật' : '☑ Tự dò: Tắt';
    if (autoMark && ltState?.game) {
      ltState.game.calledNumbers.forEach((n) => markedNumbers.add(n));
    }
    renderLt();
  });

  $('btnLtKinh').addEventListener('click', () => {
    socket.emit('lt_claim_kinh', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  socket.on('lt_state', (state) => {
    const prevStatus = ltState?.status;
    ltState = state;

    if (state.roundNumber > lastRoundNumber) {
      lastRoundNumber = state.roundNumber;
      markedNumbers.clear();
      lastSpokenNumber = null;
    }

    if (state.status === 'PLAYING' && state.game?.currentNumber) {
      const n = state.game.currentNumber;
      if (autoMark) markedNumbers.add(n);
      if (n !== lastSpokenNumber) {
        lastSpokenNumber = n;
        Hub.sfx.select();
        speakVietnamese(`Số ${n}`);
      }
    }

    if (state.status === 'FINISHED' && prevStatus === 'PLAYING' && state.game?.winner) {
      Hub.sfx.win();
      speakVietnamese(`Kinh rồi! Chúc mừng ${state.game.winner.name} chiến thắng!`);
    }

    renderLt();
  });

  function renderLt() {
    if (!ltState) return;
    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    viewLtEntry.classList.add('hidden');
    ltTopBar.classList.remove('hidden');
    $('ltHeaderCode').textContent = ltState.code;

    if (ltState.status === 'LOBBY') {
      document.body.classList.remove('in-loto-mode');
      Hub.hideMobileFullscreenPrompt();
      viewLtLobby.classList.remove('hidden');
      viewLtGame.classList.add('hidden');
      renderLtLobby();
    } else {
      document.body.classList.add('in-loto-mode');
      viewLtLobby.classList.add('hidden');
      viewLtGame.classList.remove('hidden');
      renderLtGame();
      Hub.maybeShowMobileFullscreenPrompt(false);
    }
  }

  function renderLtLobby() {
    const isHost = ltState.hostId === ltState.viewerId;
    $('ltLobbyCode').textContent = ltState.code;

    // 20-ticket numbered deck picker (#01 -> #20)
    const deckEl = $('ltTicketDeck');
    deckEl.innerHTML = '';
    (ltState.ticketDeck || []).forEach((item) => {
      const isMine = item.ownerId === ltState.viewerId;
      const isTakenByOther = Boolean(item.ownerId && !isMine);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lt-deck-btn ${isMine ? 'mine' : ''} ${isTakenByOther ? 'taken' : ''}`;
      btn.style.setProperty('--t-bg', item.themeBg);
      btn.style.setProperty('--t-accent', item.themeAccent);
      btn.disabled = isTakenByOther;
      const numLabel = `#${String(item.serial).padStart(2, '0')}`;
      const sub = isMine ? 'Bạn' : isTakenByOther ? `🔒 ${item.ownerName}` : 'Trống';
      btn.innerHTML = `<span>${numLabel}</span><span class="lt-deck-owner">${escapeHtml(sub)}</span>`;
      if (!isTakenByOther) {
        btn.addEventListener('click', () => {
          socket.emit('lt_pick_ticket', { serial: item.serial }, (res) => {
            if (res && !res.ok) Hub.showToast(res.error);
            else Hub.sfx.select();
          });
        });
      }
      deckEl.appendChild(btn);
    });

    const readyBtn = $('btnLtReady');
    if (ltState.myReady) {
      readyBtn.textContent = '✓ Đã chốt vé (Bấm để đổi)';
      readyBtn.className = 'btn btn-secondary';
    } else {
      readyBtn.textContent = '✅ Chốt vé & Sẵn sàng';
      readyBtn.className = 'btn btn-emerald';
    }

    renderTicketInto($('ltLobbyTicketPreview'), ltState.myTicket, [], null, false);

    const pBox = $('ltLobbyPlayers');
    pBox.innerHTML = ltState.players
      .map((p) => {
        const readyTag = p.isReady ? '✅' : '⏳';
        return `<span class="lt-player-chip ${p.isReady ? 'ready' : ''}">${readyTag} ${escapeHtml(p.name)}${p.id === ltState.hostId ? ' 🎤' : ''} (🏆 ${p.wins})</span>`;
      })
      .join('');

    const notReadyCount = ltState.players.filter((p) => !p.isReady).length;
    $('btnLtStart').textContent =
      notReadyCount === 0
        ? '▶ Bắt đầu gọi số'
        : `▶ Bắt đầu (phát ngẫu nhiên ${notReadyCount} vé)`;

    $('ltHostControls').classList.toggle('hidden', !isHost);
    $('ltGuestWait').classList.toggle('hidden', isHost);
  }

  function renderLtGame() {
    const g = ltState.game;
    const isHost = ltState.hostId === ltState.viewerId;
    const isPlaying = ltState.status === 'PLAYING';

    const ball = $('ltCurrentBall');
    ball.textContent = g.currentNumber ? String(g.currentNumber) : '--';
    ball.classList.remove('pop');
    void ball.offsetWidth;
    if (g.currentNumber) ball.classList.add('pop');

    $('ltCalloutText').textContent = g.callout || '';

    const recent = g.calledNumbers.slice(-8).reverse();
    $('ltRecentStrip').innerHTML = recent
      .map((n) => `<span class="lt-recent-num">${n}</span>`)
      .join('');

    // Players status pills (highlight who is 4/5 SẮP KINH or Spectator)
    $('ltPlayersStatus').innerHTML = ltState.players
      .map((p) => {
        const cls = g.winner?.id === p.id ? 'winner' : p.isWaitingKinh ? 'waiting' : '';
        const tag =
          g.winner?.id === p.id
            ? ' 🎉 KINH!'
            : p.isSpectator
              ? ' 👀 Xem'
              : p.isWaitingKinh
                ? ' 🔥 Sắp Kinh!'
                : '';
        return `<span class="lt-player-chip ${cls}">${escapeHtml(p.name)}${tag}</span>`;
      })
      .join('');

    // If viewer joined mid-game as Spectator -> show live 90-number board instead of an active ticket!
    if (ltState.isSpectator && !g.winner) {
      const box = $('ltGameTicket');
      const calledSet = new Set(g.calledNumbers || []);
      const latest = g.currentNumber;
      let cellsHtml = '';
      for (let n = 1; n <= 90; n++) {
        cellsHtml += `<div class="lt-b90-cell ${calledSet.has(n) ? 'called' : ''} ${n === latest ? 'latest' : ''}">${n}</div>`;
      }
      box.innerHTML = `
        <div class="lt-spectator-box">
          <div class="lt-spectator-banner">👀 Ván đang dò số — bạn đang ngồi xem (tự động vào chọn vé ván sau!)</div>
          <div class="lt-board90-grid">${cellsHtml}</div>
        </div>
      `;
    } else {
      const ticketToShow = g.winner ? g.winner.ticket : ltState.myTicket;
      const evalInfo = g.winner
        ? { hasKinh: true, winningRows: g.winner.winningRows, waitingRows: [] }
        : ltState.myEval;
      renderTicketInto($('ltGameTicket'), ticketToShow, g.calledNumbers, evalInfo, isPlaying && !g.winner);
    }

    // Controls
    $('btnLtAutoMark').classList.toggle('hidden', !isPlaying || ltState.isSpectator);
    $('btnLtDraw').classList.toggle('hidden', !isHost || !isPlaying);
    $('btnLtAutoDraw').classList.toggle('hidden', !isHost || !isPlaying);
    $('btnLtAutoDraw').textContent =
      ltState.autoDrawIntervalSec > 0
        ? `⏸ Tự động: ${ltState.autoDrawIntervalSec}s`
        : '▶ Tự động: Tắt';

    const kinhBtn = $('btnLtKinh');
    kinhBtn.classList.toggle('hidden', !isPlaying || ltState.isSpectator);
    kinhBtn.disabled = !ltState.myEval?.hasKinh;

    $('btnLtNewRound').classList.toggle('hidden', isPlaying || !isHost);
    $('btnLtBackLobby').classList.toggle('hidden', isPlaying || !isHost);
  }

  function renderTicketInto(container, ticket, calledNumbers, evalInfo, interactive) {
    container.innerHTML = '';
    if (!ticket) return;
    const calledSet = new Set(calledNumbers || []);
    const winRows = new Set(evalInfo?.winningRows || []);
    const waitRows = new Set(evalInfo?.waitingRows || []);

    const el = document.createElement('div');
    el.className = 'lt-ticket';
    el.style.setProperty('--lt-cell', ticket.theme.cell || '#f45549');
    el.style.setProperty('--lt-text', ticket.theme.text || '#d9382c');

    const serialNum = String(ticket.serial || 1).padStart(2, '0');
    const blessing = ticket.theme.blessing || 'Phúc lộc đầy nhà';

    // 3 visual blocks of 3x9 rows with authentic Vietnamese paper dividers between them
    for (let blockIdx = 0; blockIdx < 3; blockIdx++) {
      if (blockIdx === 1) {
        const divBrand = document.createElement('div');
        divBrand.className = 'lt-divider-brand';
        divBrand.innerHTML = `<strong>GAME NHÓM 🌊</strong><span>gamenhom.onrender.com</span>`;
        el.appendChild(divBrand);
      } else if (blockIdx === 2) {
        const divBless = document.createElement('div');
        divBless.className = 'lt-divider-blessing';
        divBless.innerHTML = `<span class="lt-serial-box">${serialNum}</span><span class="lt-blessing-dots">✦✦✦</span><span class="lt-blessing-text">${escapeHtml(blessing)}</span><span class="lt-blessing-dots">✦✦✦</span>`;
        el.appendChild(divBless);
      }

      const block = document.createElement('div');
      block.className = 'lt-block';
      for (let r = blockIdx * 3; r < blockIdx * 3 + 3; r++) {
        for (let c = 0; c < 9; c++) {
          const val = ticket.grid[r][c];
          const cell = document.createElement('div');
          if (val === 0) {
            cell.className = 'lt-cell blank';
          } else {
            cell.className = 'lt-cell num';
            if (winRows.has(r)) cell.classList.add('row-win');
            else if (waitRows.has(r)) cell.classList.add('row-waiting');

            const isMarked = (!interactive && calledSet.has(val)) || (interactive && markedNumbers.has(val));
            if (isMarked) cell.classList.add('marked');

            cell.innerHTML = `<span>${val}</span>`;

            if (interactive) {
              cell.addEventListener('click', () => {
                if (!calledSet.has(val)) {
                  Hub.showToast(`Số ${val} chưa được gọi!`);
                  return;
                }
                if (markedNumbers.has(val)) markedNumbers.delete(val);
                else markedNumbers.add(val);
                Hub.sfx.select();
                cell.classList.toggle('marked');
              });
            }
          }
          block.appendChild(cell);
        }
      }
      el.appendChild(block);
    }

    container.appendChild(el);
  }

  function renderBoard90() {
    const called = ltState?.game?.calledNumbers || [];
    const calledSet = new Set(called);
    const latest = ltState?.game?.currentNumber;
    $('ltCalledCount').textContent = String(called.length);
    const grid = $('ltBoard90Grid');
    grid.innerHTML = '';
    for (let n = 1; n <= 90; n++) {
      const cell = document.createElement('div');
      cell.className = `lt-b90-cell ${calledSet.has(n) ? 'called' : ''} ${n === latest ? 'latest' : ''}`;
      cell.textContent = String(n);
      grid.appendChild(cell);
    }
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

  window.LotoApp = { openEntry };

  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'loto') {
    const r = params.get('room');
    if (r) ltInputCode.value = r.replace(/\D/g, '').slice(0, 6);
    openEntry();
  }
})();
