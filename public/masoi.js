(() => {
  const Hub = window.GameHub;
  const MS = window.MaSoiEngine;
  if (!Hub || !MS) return;

  const { socket } = Hub;
  const $ = (id) => document.getElementById(id);

  const msTopBar = $('msTopBar');
  const viewMsEntry = $('viewMsEntry');
  const viewMsLobby = $('viewMsLobby');
  const viewMsGame = $('viewMsGame');
  const msInputName = $('msInputName');
  const msInputRoomCode = $('msInputRoomCode');
  const msEntryError = $('msEntryError');

  let msPlayerId = localStorage.getItem('ms_player_id') || '';
  let msState = null;
  let msTimerRaf = null;
  let roleHidden = false;

  msInputName.value = localStorage.getItem('tl_player_name') || '';

  msInputRoomCode.addEventListener('input', () => {
    msInputRoomCode.value = msInputRoomCode.value.replace(/\D/g, '').slice(0, 6);
  });

  function showMsError(msg) {
    msEntryError.textContent = msg;
    msEntryError.classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function hideAllMsViews() {
    document.body.classList.remove('in-masoi-mode', 'ms-night', 'ms-day');
    Hub.hideMobileFullscreenPrompt();
    msTopBar.classList.add('hidden');
    viewMsEntry.classList.add('hidden');
    viewMsLobby.classList.add('hidden');
    viewMsGame.classList.add('hidden');
    msEntryError.classList.add('hidden');
    cancelAnimationFrame(msTimerRaf);
  }

  function openEntry(prefillRoom = '') {
    hideAllMsViews();
    msInputName.value = localStorage.getItem('tl_player_name') || msInputName.value;
    if (prefillRoom) msInputRoomCode.value = prefillRoom.replace(/\D/g, '').slice(0, 6);
    viewMsEntry.classList.remove('hidden');
    msInputName.focus();
  }

  window.MaSoiApp = { openEntry, hideAll: hideAllMsViews };

  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'masoi') {
    openEntry(params.get('room') || '');
  }

  $('btnMsBackHub').addEventListener('click', () => {
    hideAllMsViews();
    Hub.returnToHub();
  });

  $('btnMsCreate').addEventListener('click', () => {
    const name = msInputName.value.trim();
    if (!name) return showMsError('Vui lòng nhập tên hiển thị của bạn.');
    localStorage.setItem('tl_player_name', name);
    msEntryError.classList.add('hidden');

    const settings = {
      nightSeconds: Number($('msCreateNightSec').value),
      discussSeconds: Number($('msCreateDiscussSec').value),
    };

    socket.emit('ms_create_room', { name, playerId: msPlayerId || undefined, settings }, (res) => {
      if (!res || !res.ok) return showMsError(res?.error || 'Không thể tạo phòng Ma Sói.');
      msPlayerId = res.playerId;
      localStorage.setItem('ms_player_id', msPlayerId);
      history.replaceState(null, '', `/?game=masoi&room=${res.roomCode}`);
    });
  });

  $('btnMsJoin').addEventListener('click', () => {
    const name = msInputName.value.trim();
    const roomCode = msInputRoomCode.value.trim();
    if (!name) return showMsError('Vui lòng nhập tên hiển thị của bạn.');
    if (!roomCode) return showMsError('Vui lòng nhập mã phòng 5 số.');
    localStorage.setItem('tl_player_name', name);
    msEntryError.classList.add('hidden');

    socket.emit('ms_join_room', { roomCode, name, playerId: msPlayerId || undefined }, (res) => {
      if (!res || !res.ok) return showMsError(res?.error || 'Không thể vào phòng Ma Sói.');
      msPlayerId = res.playerId;
      localStorage.setItem('ms_player_id', msPlayerId);
      history.replaceState(null, '', `/?game=masoi&room=${res.roomCode}`);
    });
  });

  $('btnMsCopyCode').addEventListener('click', () => {
    if (!msState) return;
    navigator.clipboard.writeText(msState.code).then(
      () => Hub.showToast(`Đã copy mã phòng Ma Sói: ${msState.code}`),
      () => Hub.showToast(`Mã phòng: ${msState.code}`)
    );
  });

  $('btnMsCopyLink').addEventListener('click', () => {
    if (!msState) return;
    const url = `${window.location.origin}/?game=masoi&room=${msState.code}`;
    navigator.clipboard.writeText(url).then(
      () => Hub.showToast('Đã copy link mời bạn bè vào phòng Ma Sói!'),
      () => Hub.showToast(url)
    );
  });

  $('btnMsSound').addEventListener('click', () => {
    const on = Hub.toggleSound();
    Hub.showToast(on ? 'Đã bật âm thanh' : 'Đã tắt âm thanh');
  });

  $('btnMsFullscreen').addEventListener('click', () => Hub.toggleFullscreen(false));

  $('btnMsLeave').addEventListener('click', () => {
    socket.emit('ms_leave_room');
    msState = null;
    hideAllMsViews();
    Hub.returnToHub();
  });

  $('btnMsAddBot').addEventListener('click', () => {
    socket.emit('ms_add_bot', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });

  $('btnMsStart').addEventListener('click', () => {
    socket.emit('ms_start_game', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });

  $('btnMsSkipVote').addEventListener('click', () => {
    socket.emit('ms_skip_vote', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });

  $('btnMsVoteSkip').addEventListener('click', () => {
    socket.emit('ms_day_vote', { targetId: 'SKIP' }, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
      else Hub.showToast('Bạn đã chọn Bỏ qua không treo cổ.');
    });
  });

  $('btnMsWitchHeal').addEventListener('click', () => {
    socket.emit('ms_night_action', { action: 'WITCH_HEAL' }, (res) => {
      if (res && !res.ok) Hub.showToast(res.error);
    });
  });

  $('btnMsBackLobby').addEventListener('click', () => {
    socket.emit('ms_return_lobby', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });

  $('btnMsPlayAgain').addEventListener('click', () => {
    socket.emit('ms_start_game', {}, (res) => { if (res && !res.ok) Hub.showToast(res.error); });
  });

  $('msRoleCard').addEventListener('click', () => {
    roleHidden = !roleHidden;
    renderMsRoleCard();
  });

  socket.on('connect', () => {
    if (msState && msState.code && msPlayerId) {
      const name = localStorage.getItem('tl_player_name') || msInputName.value.trim() || 'Người chơi';
      socket.emit('ms_join_room', { roomCode: msState.code, name, playerId: msPlayerId });
    }
  });

  socket.on('ms_kicked', ({ message }) => {
    msState = null;
    Hub.showToast(message || 'Bạn đã bị mời khỏi phòng.');
    hideAllMsViews();
    Hub.returnToHub();
  });

  socket.on('ms_state', (state) => {
    const prevStatus = msState?.status;
    msState = state;
    if (state.status !== prevStatus) {
      if (state.status === 'NIGHT') Hub.sfx.pass();
      else if (state.status === 'DAY_DISCUSS') Hub.sfx.myTurn();
      else if (state.status === 'DAY_VOTE') Hub.sfx.huongSai();
      else if (state.status === 'FINISHED') Hub.sfx.win();
    }
    renderMs();
  });

  function renderMs() {
    cancelAnimationFrame(msTimerRaf);
    if (!msState) return;

    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    viewMsEntry.classList.add('hidden');
    msTopBar.classList.remove('hidden');

    $('msHeaderCode').textContent = msState.code;
    $('msHeaderCount').textContent = `${msState.players.length}/12 người`;

    if (msState.status === 'LOBBY') {
      document.body.classList.remove('in-masoi-mode', 'ms-night', 'ms-day');
      Hub.hideMobileFullscreenPrompt();
      viewMsLobby.classList.remove('hidden');
      viewMsGame.classList.add('hidden');
      renderMsLobby();
    } else {
      document.body.classList.add('in-masoi-mode');
      const isNight = msState.status === 'NIGHT' || msState.status === 'ROLE_REVEAL';
      document.body.classList.toggle('ms-night', isNight);
      document.body.classList.toggle('ms-day', !isNight);
      viewMsLobby.classList.add('hidden');
      viewMsGame.classList.remove('hidden');
      renderMsGame();
    }
  }

  function renderMsLobby() {
    const isHost = msState.hostId === msState.viewerId;
    const n = msState.players.length;
    $('msLobbyCode').textContent = msState.code;
    const wolves = n >= 10 ? 3 : n >= 6 ? 2 : 1;
    const rolesDesc = [
      `🐺 ${wolves} Ma Sói`,
      '🔮 1 Tiên Tri',
      '🛡️ 1 Bảo Vệ',
      n >= 7 ? '🧪 1 Phù Thủy' : null,
      n >= 8 ? '🏹 1 Thợ Săn' : null,
      `👨‍🌾 ${Math.max(0, n - wolves - 2 - (n >= 7 ? 1 : 0) - (n >= 8 ? 1 : 0))} Dân Làng`,
    ].filter(Boolean).join(' • ');

    $('msLobbySummary').textContent = `Hiện có ${n}/12 người (tối thiểu 5)  |  Cơ cấu vai: ${rolesDesc}`;

    const grid = $('msLobbySeats');
    grid.innerHTML = '';
    msState.players.forEach((p) => {
      const div = document.createElement('div');
      div.className = 'seat-card';
      div.innerHTML = `
        <div class="seat-left-info">
          <div class="avatar ${p.isBot ? 'bot' : ''}">${p.isBot ? '🤖' : escapeHtml(p.name[0].toUpperCase())}</div>
          <div>
            <div><strong>${escapeHtml(p.name)}</strong>${p.id === msState.hostId ? '<span class="tag tag-host">Chủ phòng</span>' : ''}${p.isBot ? '<span class="tag tag-bot">AI</span>' : ''}</div>
            <div class="muted">${p.connected ? 'Sẵn sàng' : 'Mất kết nối'}</div>
          </div>
        </div>
      `;
      if (isHost && p.id !== msState.viewerId) {
        const btn = document.createElement('button');
        btn.className = 'btn-icon btn-danger-outline';
        btn.textContent = p.isBot ? 'Xóa Bot' : 'Mời ra';
        btn.onclick = () => socket.emit('ms_remove_player', { targetId: p.id });
        div.appendChild(btn);
      }
      grid.appendChild(div);
    });

    $('msHostControls').classList.toggle('hidden', !isHost);
    $('msGuestWait').classList.toggle('hidden', isHost);
    $('btnMsAddBot').disabled = n >= 12;
    $('btnMsStart').disabled = n < 5;
  }

  function renderMsRoleCard() {
    const roleEl = $('msRoleCard');
    const roleInfo = MS.ROLES[msState.myRole];
    if (!roleInfo) {
      roleEl.innerHTML = '<div class="muted">Đang phân vai...</div>';
      return;
    }
    if (roleHidden) {
      roleEl.innerHTML = `
        <div class="ms-role-hidden">👁️ Chạm để xem vai trò bí mật của bạn</div>
      `;
      return;
    }
    const statusTxt = msState.myAlive ? '' : ' <span class="tag tag-dead">ĐÃ BỊ LOẠI</span>';
    roleEl.innerHTML = `
      <div class="ms-role-head">
        <span class="ms-role-title">${roleInfo.icon} Vai của bạn: <strong>${roleInfo.name}</strong>${statusTxt}</span>
        <span class="ms-role-toggle">🙈 Chạm để ẩn</span>
      </div>
      <div class="ms-role-desc">${roleInfo.desc}</div>
    `;
  }

  function renderMsGame() {
    const g = msState.game;
    const isHost = msState.hostId === msState.viewerId;
    const statusMap = {
      ROLE_REVEAL: '🎴 Phát bài bí mật — Xem vai của bạn!',
      NIGHT: `🌙 Đêm ${msState.dayNumber} — Phe đêm hành động`,
      DAY_DISCUSS: `☀️ Ngày ${msState.dayNumber} — Thảo luận tìm Ma Sói`,
      DAY_VOTE: `⚖️ Ngày ${msState.dayNumber} — Bỏ phiếu treo cổ`,
      FINISHED: g.winReason || '🏆 Kết thúc ván chơi!',
    };
    $('msPhaseTitle').textContent = statusMap[msState.status] || '';
    renderMsRoleCard();

    // Private Seer history or Witch controls
    const privateBox = $('msPrivateBox');
    let privHtml = '';
    if (msState.myRole === 'SEER' && g.seerHistory && g.seerHistory.length > 0) {
      privHtml = g.seerHistory
        .map((h) => `🔮 Đêm ${h.day}: <strong>${escapeHtml(h.targetName)}</strong> là ${h.isWolf ? '<span style="color:#f87171;font-weight:800">🐺 MA SÓI!</span>' : '<span style="color:#6ee7b7;font-weight:800">✅ PHE DÂN</span>'}`)
        .join('<br/>');
    } else if (msState.status === 'NIGHT' && msState.myAlive) {
      const hintMap = {
        WOLF: '🐺 Chọn 1 người chơi bên dưới để cắn đêm nay.',
        SEER: g.seerTarget ? '🔮 Đêm nay bạn đã soi xong.' : '🔮 Chọn 1 người chơi bên dưới để soi thân phận.',
        GUARD: '🛡️ Chọn 1 người chơi để bảo vệ đêm nay (không chọn trùng đêm trước).',
        WITCH: `🧪 Bình Cứu: ${g.witchHealUsed ? 'Đã dùng' : (g.witchHealChoice ? 'ĐANG BẬT CỨU ĐÊM NAY' : 'Còn 1')} • Bình Độc: ${g.witchPoisonUsed ? 'Đã dùng' : 'Còn 1 (chạm vào người để đầu độc)'}`,
        HUNTER: '🏹 Chạm vào 1 người để ghim mục tiêu kéo theo nếu bạn bị loại.',
        VILLAGER: '😴 Bạn là Dân Làng — hãy ngủ ngon chờ trời sáng...',
      };
      privHtml = hintMap[msState.myRole] || '';
    }
    privateBox.innerHTML = privHtml;
    privateBox.classList.toggle('hidden', !privHtml);

    // Witch Heal toggle button
    const showWitchHeal = msState.status === 'NIGHT' && msState.myAlive && msState.myRole === 'WITCH' && !g.witchHealUsed;
    const btnHeal = $('btnMsWitchHeal');
    btnHeal.classList.toggle('hidden', !showWitchHeal);
    btnHeal.textContent = g.witchHealChoice ? '🧪 Đã bật Bình Cứu (Hủy)' : '🧪 Dùng Bình Cứu đêm nay';

    // Players grid
    const grid = $('msPlayersGrid');
    grid.innerHTML = '';
    const myRole = msState.myRole;
    const canNightTap = msState.status === 'NIGHT' && msState.myAlive && myRole !== 'VILLAGER';
    const canVoteTap = msState.status === 'DAY_VOTE' && msState.myAlive;

    msState.players.forEach((p) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `ms-player-card ${p.alive ? '' : 'dead'}`;

      const isSelf = p.id === msState.viewerId;
      let isSelected = false;
      if (msState.status === 'NIGHT') {
        if (myRole === 'WOLF' && g.wolfTarget === p.id) isSelected = true;
        if (myRole === 'GUARD' && g.guardTarget === p.id) isSelected = true;
        if (myRole === 'SEER' && g.seerTarget === p.id) isSelected = true;
        if (myRole === 'WITCH' && g.witchPoisonTarget === p.id) isSelected = true;
        if (myRole === 'HUNTER' && g.hunterMark === p.id) isSelected = true;
      } else if (msState.status === 'DAY_VOTE' && g.myVote === p.id) {
        isSelected = true;
      }
      if (isSelected) card.classList.add('selected');

      const roleBadge = p.role && MS.ROLES[p.role]
        ? `<span class="ms-p-role">${MS.ROLES[p.role].icon} ${MS.ROLES[p.role].name}</span>`
        : '';
      const voteBadge = msState.status === 'DAY_VOTE' && p.votesReceived > 0
        ? `<span class="ms-p-votes">⚖️ ${p.votesReceived} phiếu</span>`
        : '';

      card.innerHTML = `
        <div class="ms-p-name">${p.alive ? '🟢' : '💀'} ${escapeHtml(p.name)}${isSelf ? ' (Bạn)' : ''}</div>
        <div class="ms-p-meta">${roleBadge}${voteBadge}${!p.alive ? '<span class="muted">Đã loại</span>' : ''}</div>
      `;

      const disabled = !p.alive || (!canNightTap && !canVoteTap);
      card.disabled = disabled;
      if (!disabled) {
        card.addEventListener('click', () => {
          if (msState.status === 'NIGHT') {
            const actionByRole = {
              WOLF: 'WOLF_BITE',
              SEER: 'SEER_CHECK',
              GUARD: 'GUARD_PROTECT',
              WITCH: 'WITCH_POISON',
              HUNTER: 'HUNTER_MARK',
            };
            const act = actionByRole[myRole];
            if (!act) return;
            socket.emit('ms_night_action', { action: act, targetId: p.id }, (res) => {
              if (res && !res.ok) Hub.showToast(res.error);
              else Hub.sfx.select();
            });
          } else if (msState.status === 'DAY_VOTE') {
            socket.emit('ms_day_vote', { targetId: p.id }, (res) => {
              if (res && !res.ok) Hub.showToast(res.error);
              else Hub.sfx.select();
            });
          }
        });
      }

      grid.appendChild(card);
    });

    // Logs
    const logsEl = $('msLogsBox');
    logsEl.innerHTML = (g.logs || [])
      .slice(0, 6)
      .map((line) => `<div class="ms-log-line">${escapeHtml(line)}</div>`)
      .join('');

    // Action buttons
    $('btnMsSkipVote').classList.toggle('hidden', !(msState.status === 'DAY_DISCUSS' && isHost));
    $('btnMsVoteSkip').classList.toggle('hidden', !(msState.status === 'DAY_VOTE' && msState.myAlive));
    $('btnMsPlayAgain').classList.toggle('hidden', !(msState.status === 'FINISHED' && isHost));
    $('btnMsBackLobby').classList.toggle('hidden', !(msState.status === 'FINISHED' && isHost));

    if (g.phaseDeadline) startMsTimerLoop();
    else $('msPhaseTimer').textContent = '';
  }

  function startMsTimerLoop() {
    let prevSec = -1;
    function tick() {
      if (!msState || !msState.game?.phaseDeadline) return;
      const rem = Math.max(0, msState.game.phaseDeadline - Date.now());
      const secs = Math.ceil(rem / 1000);
      if (secs !== prevSec) {
        prevSec = secs;
        $('msPhaseTimer').textContent = `⏱ ${secs}s`;
      }
      if (rem > 0) msTimerRaf = requestAnimationFrame(tick);
    }
    tick();
  }
})();
