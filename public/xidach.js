(() => {
  const Hub = window.GameHub;
  if (!Hub) return;
  const socket = Hub.socket;
  const $ = (id) => document.getElementById(id);

  let xdPlayerId = localStorage.getItem('xd_player_id') || '';
  let xdState = null;
  let xdTimerRaf = null;
  let lastXdRound = 0;
  let wasXdMyTurn = false;

  const xdTopBar = $('xdTopBar');
  const viewXdEntry = $('viewXdEntry');
  const viewXdLobby = $('viewXdLobby');
  const viewXdGame = $('viewXdGame');
  const xdInputName = $('xdInputName');
  const xdInputCode = $('xdInputCode');
  const xdEntryError = $('xdEntryError');

  xdInputName.value = localStorage.getItem('tl_player_name') || '';

  xdInputCode.addEventListener('input', () => {
    xdInputCode.value = xdInputCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showError(msg) {
    xdEntryError.textContent = msg;
    xdEntryError.classList.remove('hidden');
  }

  function hideAllXdViews() {
    document.body.classList.remove('in-xidach-mode');
    xdTopBar.classList.add('hidden');
    viewXdEntry.classList.add('hidden');
    viewXdLobby.classList.add('hidden');
    viewXdGame.classList.add('hidden');
  }

  function openEntry() {
    xdState = null;
    xdEntryError.classList.add('hidden');
    xdInputName.value = localStorage.getItem('tl_player_name') || xdInputName.value;
    hideAllXdViews();
    viewXdEntry.classList.remove('hidden');
    xdInputName.focus();
  }

  function copyXdCode() {
    if (!xdState) return;
    navigator.clipboard.writeText(xdState.code).then(
      () => Hub.showToast(`Đã copy mã phòng Xì Dách: ${xdState.code}`),
      () => Hub.showToast(`Mã phòng Xì Dách: ${xdState.code}`)
    );
  }

  function copyXdLink() {
    if (!xdState) return;
    const url = `${window.location.origin}/?game=xidach&room=${xdState.code}`;
    navigator.clipboard.writeText(url).then(
      () => Hub.showToast(`Đã copy link mời phòng Xì Dách ${xdState.code}!`),
      () => Hub.showToast(`Mã phòng Xì Dách: ${xdState.code}`)
    );
  }

  $('btnXdBackToHub').addEventListener('click', () => {
    hideAllXdViews();
    Hub.returnToHub();
  });

  $('btnXdCreate').addEventListener('click', () => {
    const name = xdInputName.value.trim();
    if (!name) return showError('Vui lòng nhập tên của bạn.');
    localStorage.setItem('tl_player_name', name);
    xdEntryError.classList.add('hidden');
    socket.emit(
      'xd_create_room',
      { name, playerId: xdPlayerId, bet: Number($('xdCreateBet').value) },
      (res) => {
        if (!res || !res.ok) return showError(res?.error || 'Không thể tạo phòng.');
        xdPlayerId = res.playerId;
        localStorage.setItem('xd_player_id', xdPlayerId);
        history.replaceState(null, '', `/?game=xidach&room=${res.roomCode}`);
      }
    );
  });

  $('btnXdJoin').addEventListener('click', () => {
    const name = xdInputName.value.trim();
    const roomCode = xdInputCode.value.trim();
    if (!name) return showError('Vui lòng nhập tên của bạn.');
    if (!roomCode) return showError('Vui lòng nhập mã phòng.');
    localStorage.setItem('tl_player_name', name);
    xdEntryError.classList.add('hidden');
    socket.emit('xd_join_room', { name, roomCode, playerId: xdPlayerId }, (res) => {
      if (!res || !res.ok) return showError(res?.error || 'Không thể vào phòng.');
      xdPlayerId = res.playerId;
      localStorage.setItem('xd_player_id', xdPlayerId);
      history.replaceState(null, '', `/?game=xidach&room=${res.roomCode}`);
    });
  });

  $('btnXdCopyCode').addEventListener('click', copyXdCode);
  $('btnXdCopyLink').addEventListener('click', copyXdLink);
  $('btnXdLobbyCopyLink').addEventListener('click', copyXdLink);
  $('btnXdSound').addEventListener('click', () => Hub.toggleSound());
  $('btnXdFullscreen').addEventListener('click', async () => {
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
      Hub.showToast('Xoay ngang điện thoại để có trải nghiệm tốt nhất!');
    }
  });

  $('btnXdRules').addEventListener('click', () => $('modalXdRules').classList.remove('hidden'));
  $('btnXdEntryRules').addEventListener('click', () => $('modalXdRules').classList.remove('hidden'));
  $('btnCloseXdRules').addEventListener('click', () => $('modalXdRules').classList.add('hidden'));
  $('modalXdRules').addEventListener('click', (e) => {
    if (e.target === $('modalXdRules')) $('modalXdRules').classList.add('hidden');
  });

  $('btnXdLeave').addEventListener('click', () => {
    socket.emit('xd_leave_room');
    xdState = null;
    cancelAnimationFrame(xdTimerRaf);
    hideAllXdViews();
    Hub.returnToHub();
  });

  $('xdLobbyBet').addEventListener('change', (e) => {
    socket.emit('xd_update_settings', { bet: Number(e.target.value) }, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnXdAddBot').addEventListener('click', () => {
    socket.emit('xd_add_bot', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnXdRotateDealer').addEventListener('click', () => {
    socket.emit('xd_rotate_dealer', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnXdSwitchDealer').addEventListener('click', () => {
    socket.emit('xd_rotate_dealer', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.showToast('Đã chuyển Nhà Cái cho người kế tiếp!');
    });
  });

  $('btnXdStart').addEventListener('click', () => {
    socket.emit('xd_start_game', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnXdNextRound').addEventListener('click', () => {
    socket.emit('xd_start_game', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnXdBackLobby').addEventListener('click', () => {
    socket.emit('xd_return_lobby', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnXdHit').addEventListener('click', () => {
    socket.emit('xd_hit', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.sfx.play(1);
    });
  });

  $('btnXdStand').addEventListener('click', () => {
    socket.emit('xd_stand', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.sfx.pass();
    });
  });

  $('btnXdRevealAll').addEventListener('click', () => {
    socket.emit('xd_reveal_all', {}, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.sfx.huongSai();
    });
  });

  socket.on('xd_kicked', ({ message }) => {
    xdState = null;
    Hub.showToast(message || 'Bạn đã bị mời khỏi phòng.');
    hideAllXdViews();
    Hub.returnToHub();
  });

  socket.on('xd_state', (state) => {
    const prevStatus = xdState?.status;
    xdState = state;

    if (state.status !== 'LOBBY' && state.roundNumber > lastXdRound) {
      lastXdRound = state.roundNumber;
      Hub.sfx.deal();
    }

    const isMyTurn =
      (state.status === 'PLAYERS_TURN' || state.status === 'DEALER_TURN') &&
      state.game?.turnPlayerId === state.viewerId;
    if (isMyTurn && !wasXdMyTurn) {
      Hub.sfx.myTurn();
    }
    wasXdMyTurn = isMyTurn;

    if (state.status === 'ROUND_OVER' && prevStatus !== 'ROUND_OVER') {
      const me = state.players.find((p) => p.id === state.viewerId);
      if (me?.result?.delta > 0) Hub.sfx.win();
      else if (me?.result?.delta < 0) Hub.sfx.lose();
    }

    renderXd();
  });

  function renderXd() {
    cancelAnimationFrame(xdTimerRaf);
    if (!xdState) return;

    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    viewXdEntry.classList.add('hidden');
    xdTopBar.classList.remove('hidden');

    $('xdHeaderCode').textContent = xdState.code;
    $('xdHeaderBet').textContent = `Cược: ${xdState.bet.toLocaleString()}`;

    if (xdState.status === 'LOBBY') {
      document.body.classList.remove('in-xidach-mode');
      viewXdLobby.classList.remove('hidden');
      viewXdGame.classList.add('hidden');
      renderXdLobby();
    } else {
      document.body.classList.add('in-xidach-mode');
      viewXdLobby.classList.add('hidden');
      viewXdGame.classList.remove('hidden');
      renderXdTable();
    }
  }

  function renderXdLobby() {
    const isHost = xdState.hostId === xdState.viewerId;
    $('xdLobbyCode').textContent = xdState.code;
    $('xdLobbyBet').value = String(xdState.bet);

    const grid = $('xdLobbySeats');
    grid.innerHTML = '';
    const slots = Math.max(4, xdState.players.length);
    for (let i = 0; i < Math.min(6, slots); i++) {
      const p = xdState.players[i];
      const div = document.createElement('div');
      if (!p) {
        div.className = 'seat-card empty';
        div.textContent = `Ghế ${i + 1} — Đang trống`;
      } else {
        div.className = 'seat-card';
        div.innerHTML = `
          <div class="seat-left-info">
            <div class="avatar ${p.isBot ? 'bot' : ''}">${p.isBot ? '🤖' : escapeHtml(p.name[0].toUpperCase())}</div>
            <div>
              <div>
                <strong>${escapeHtml(p.name)}</strong>
                ${p.isDealer ? '<span class="tag tag-host">👑 Nhà Cái</span>' : ''}
                ${p.isBot ? '<span class="tag tag-bot">AI</span>' : ''}
              </div>
              <div class="muted">💰 ${p.chips.toLocaleString()} chip</div>
            </div>
          </div>
        `;
        if (isHost && p.id !== xdState.viewerId) {
          const btn = document.createElement('button');
          btn.className = 'btn-icon btn-danger-outline';
          btn.textContent = p.isBot ? 'Xóa Bot' : 'Mời ra';
          btn.onclick = () => socket.emit('xd_remove_player', { targetId: p.id });
          div.appendChild(btn);
        }
      }
      grid.appendChild(div);
    }

    $('xdHostControls').classList.toggle('hidden', !isHost);
    $('xdGuestWait').classList.toggle('hidden', isHost);
    $('btnXdAddBot').disabled = xdState.players.length >= 6;
    $('btnXdStart').disabled = xdState.players.length < 2;
  }

  function renderXdTable() {
    const isHost = xdState.hostId === xdState.viewerId;
    const me = xdState.players.find((p) => p.id === xdState.viewerId);
    const dealer = xdState.players.find((p) => p.isDealer);
    const isMeDealer = me && me.isDealer;
    const canDealerReveal =
      xdState.status === 'DEALER_TURN' &&
      isMeDealer &&
      dealer?.eval &&
      (dealer.eval.isBust || dealer.eval.score >= 15 || dealer.cardCount >= 5);

    $('xdBanner').textContent = xdState.game?.banner || `Ván ${xdState.roundNumber}`;

    // Put Dealer (if not viewer) first + all other Nhà Con in ONE clean horizontal row!
    const grid = $('xdPlayersGrid');
    grid.innerHTML = '';
    const others = [
      ...(dealer && !isMeDealer ? [dealer] : []),
      ...xdState.players.filter((p) => p.id !== xdState.viewerId && !p.isDealer),
    ];
    for (const p of others) {
      const showRevealBtn = canDealerReveal && !p.isDealer && p.status !== 'REVEALED';
      grid.appendChild(buildSeatCard(p, false, showRevealBtn));
    }

    // Self zone at bottom dock
    const selfZone = $('xdSelfZone');
    selfZone.innerHTML = '';
    if (me) {
      selfZone.appendChild(buildSeatCard(me, true, false));
    }

    // Action buttons
    const isMyTurn =
      (xdState.status === 'PLAYERS_TURN' || xdState.status === 'DEALER_TURN') &&
      xdState.game?.turnPlayerId === xdState.viewerId;

    const myEval = me?.eval;
    const canHit = isMyTurn && me && me.cardCount < 5 && myEval && !myEval.isBust;
    const minStand = isMeDealer ? 15 : 16;
    const canStand =
      isMyTurn &&
      !isMeDealer &&
      me &&
      myEval &&
      (myEval.isBust || myEval.score >= minStand || me.cardCount >= 5);

    $('btnXdHit').classList.toggle('hidden', !isMyTurn);
    $('btnXdHit').disabled = !canHit;
    $('btnXdStand').classList.toggle('hidden', !isMyTurn || isMeDealer);
    $('btnXdStand').disabled = !canStand;
    $('btnXdRevealAll').classList.toggle('hidden', !isMyTurn || !isMeDealer);
    $('btnXdRevealAll').disabled = !canDealerReveal;

    const isOver = xdState.status === 'ROUND_OVER';
    $('btnXdNextRound').classList.toggle('hidden', !isOver || !isHost);
    $('btnXdSwitchDealer').classList.toggle('hidden', !isOver || !isHost);
    $('btnXdBackLobby').classList.toggle('hidden', !isOver || !isHost);

    startXdTimerLoop();
  }

  function buildSeatCard(p, isSelf, showRevealBtn) {
    const card = document.createElement('div');
    card.className = `xd-seat-card ${p.isTurn ? 'is-turn' : ''} ${p.isDealer ? 'is-dealer' : ''} ${isSelf ? 'self-card' : ''}`;

    const roleTag = p.isDealer ? '👑 Cái' : '';
    let statusBadge = '';
    if (p.result) {
      const sign = p.result.delta >= 0 ? '+' : '';
      const cls = p.result.delta > 0 ? 'win' : p.result.delta < 0 ? 'lose' : '';
      statusBadge = `<span class="xd-eval-pill ${cls}">${sign}${p.result.delta.toLocaleString()} • ${escapeHtml(p.result.reason)}</span>`;
    } else if (p.eval) {
      const cls = p.eval.isBust ? 'bust' : p.eval.priority >= 3 ? 'special' : '';
      statusBadge = `<span class="xd-eval-pill ${cls}">${escapeHtml(p.eval.label)}</span>`;
    } else if (p.status === 'STOOD') {
      statusBadge = '<span class="xd-eval-pill">✋ Đã Dằn</span>';
    } else if (p.status === 'SPECIAL') {
      statusBadge = '<span class="xd-eval-pill special">✨ Bài đặc biệt</span>';
    } else if (p.isTurn) {
      statusBadge = '<span class="xd-eval-pill special">Đang rút...</span>';
    }

    const cardsHtml = p.cards
      ? p.cards
          .map(
            (c) => `
          <div class="xd-card ${c.isRed ? 'red' : ''} ${isSelf ? 'big' : ''}">
            <span class="xd-card-rank">${c.rankLabel}</span>
            <span class="xd-card-suit">${c.symbol}</span>
          </div>`
          )
          .join('')
      : Array.from({ length: p.cardCount }, () => `<div class="xd-card back ${isSelf ? 'big' : ''}"></div>`).join('');

    card.innerHTML = `
      <div class="xd-seat-head">
        <span>${escapeHtml(p.name)} ${roleTag}${isSelf ? ' (Bạn)' : ''}</span>
        <span class="gold-text">💰 ${p.chips.toLocaleString()}</span>
        ${p.isTurn ? '<span class="timer-text" data-xd-timer-text="1">⏱ 25s</span>' : ''}
      </div>
      <div class="xd-cards-row">${cardsHtml}</div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;">
        ${statusBadge}
      </div>
      ${p.isTurn ? '<div class="timer-bar-wrap" style="width:100%"><div class="timer-bar-fill" data-xd-timer-bar="1"></div></div>' : ''}
    `;

    if (showRevealBtn) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-gold xd-reveal-btn';
      btn.textContent = `👁️ Xét ${p.name}`;
      btn.onclick = () => {
        socket.emit('xd_reveal_player', { targetId: p.id }, (res) => {
          if (res && !res.ok) Hub.showToast(res.error);
          else Hub.sfx.play(2);
        });
      };
      card.appendChild(btn);
    }

    return card;
  }

  function startXdTimerLoop() {
    function tick() {
      if (!xdState || !xdState.game) return;
      if (xdState.status === 'ROUND_OVER') {
        if (xdState.game.autoNextDeadline) {
          const secs = Math.max(0, Math.ceil((xdState.game.autoNextDeadline - Date.now()) / 1000));
          $('btnXdNextRound').textContent = `▶ Chia ván mới (${secs}s)`;
          $('xdBanner').textContent = `${xdState.game.banner} • Tự chia ván mới sau ${secs}s`;
          if (secs > 0) xdTimerRaf = requestAnimationFrame(tick);
        }
        return;
      }
      if (!xdState.game.turnDeadline) return;
      const remaining = Math.max(0, xdState.game.turnDeadline - Date.now());
      const pct = Math.min(100, (remaining / xdState.game.turnTimeoutMs) * 100);
      const secs = Math.ceil(remaining / 1000);
      document.querySelectorAll('[data-xd-timer-bar="1"]').forEach((b) => (b.style.width = `${pct}%`));
      document.querySelectorAll('[data-xd-timer-text="1"]').forEach((t) => {
        t.textContent = `⏱ ${secs}s`;
        t.classList.toggle('urgent', secs <= 5);
      });
      xdTimerRaf = requestAnimationFrame(tick);
    }
    xdTimerRaf = requestAnimationFrame(tick);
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

  window.XiDachApp = { openEntry };

  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'xidach') {
    const r = params.get('room');
    if (r) xdInputCode.value = r.replace(/\D/g, '').slice(0, 6);
    openEntry();
  }
})();
