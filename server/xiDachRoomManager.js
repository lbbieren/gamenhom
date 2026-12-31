const crypto = require('node:crypto');
const X = require('../engine/xiDachEngine');

const BOT_NAMES = ['Bot Hùng', 'Bot Lan', 'Bot Minh', 'Bot Thảo', 'Bot Nam'];
const TURN_TIMEOUT_MS = 25000;
const AUTO_NEXT_ROUND_MS = 5000;

function generateRoomCode(existing) {
  for (let i = 0; i < 100; i++) {
    const code = String(crypto.randomInt(10000, 100000));
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

class XiDachRoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map(); // socketId -> { roomCode, playerId }
  }

  createRoom(socket, { name, playerId, bet = 1000 }) {
    const cleanName = (name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';
    const code = generateRoomCode(this.rooms);
    const pid = playerId || `xd_${Math.random().toString(36).slice(2, 10)}`;

    const room = {
      code,
      hostId: pid,
      dealerId: pid,
      bet: Number(bet) || 1000,
      status: 'LOBBY', // LOBBY | PLAYERS_TURN | DEALER_TURN | ROUND_OVER
      roundNumber: 0,
      players: [
        { id: pid, socketId: socket.id, name: cleanName, isBot: false, connected: true, chips: 10000 },
      ],
      game: null,
      turnTimer: null,
      botTimer: null,
      autoNextTimer: null,
      emptyCleanupTimer: null,
    };

    this.rooms.set(code, room);
    this._bind(socket, code, pid);
    this._broadcast(room);
    return { ok: true, roomCode: code, playerId: pid };
  }

  joinRoom(socket, { roomCode, name, playerId }) {
    const code = String(roomCode || '').trim();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Không tìm thấy phòng Xì Dách với mã này.' };

    const cleanName = (name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';

    if (playerId) {
      const existing = room.players.find((p) => p.id === playerId && !p.isBot);
      if (existing) {
        existing.socketId = socket.id;
        existing.connected = true;
        if (cleanName) existing.name = cleanName;
        if (room.emptyCleanupTimer) {
          clearTimeout(room.emptyCleanupTimer);
          room.emptyCleanupTimer = null;
        }
        this._bind(socket, code, existing.id);
        this._broadcast(room);
        return { ok: true, roomCode: code, playerId: existing.id, reconnected: true };
      }
    }

    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Phòng đang trong ván bài, vui lòng đợi ván sau.' };
    }
    if (room.players.length >= 6) {
      return { ok: false, error: 'Phòng Xì Dách đã đủ 6 người.' };
    }

    const pid = playerId || `xd_${Math.random().toString(36).slice(2, 10)}`;
    room.players.push({
      id: pid,
      socketId: socket.id,
      name: cleanName,
      isBot: false,
      connected: true,
      chips: 10000,
    });
    this._bind(socket, code, pid);
    this._broadcast(room);
    return { ok: true, roomCode: code, playerId: pid };
  }

  leaveRoom(socket, explicit = false) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return;
    const { roomCode, playerId } = mapping;
    this.socketToRoom.delete(socket.id);
    socket.leave(`xd:${roomCode}`);

    const room = this.rooms.get(roomCode);
    if (!room) return;

    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;
    const player = room.players[idx];

    if (room.status === 'LOBBY') {
      room.players.splice(idx, 1);
      const firstHuman = room.players.find((p) => !p.isBot);
      if (!firstHuman) {
        this._cleanupRoom(room);
        return;
      }
      if (room.hostId === playerId) room.hostId = firstHuman.id;
      if (room.dealerId === playerId) room.dealerId = firstHuman.id;
      this._broadcast(room);
    } else {
      player.connected = false;
      player.socketId = null;
      const anyHuman = room.players.some((p) => !p.isBot && p.connected);
      if (!anyHuman) {
        this._clearTimers(room);
        if (explicit) {
          this._cleanupRoom(room);
          return;
        }
        room.emptyCleanupTimer = setTimeout(() => {
          if (!room.players.some((p) => !p.isBot && p.connected)) this._cleanupRoom(room);
        }, 60000);
      }
      this._broadcast(room);
    }
  }

  addBot(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ thêm Bot khi ở phòng chờ.' };
    if (room.players.length >= 6) return { ok: false, error: 'Phòng đã đủ 6 người.' };

    const used = new Set(room.players.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !used.has(n)) || `Bot ${room.players.length + 1}`;
    room.players.push({
      id: `xd_bot_${Math.random().toString(36).slice(2, 7)}`,
      socketId: null,
      name: botName,
      isBot: true,
      connected: true,
      chips: 10000,
    });
    this._broadcast(room);
    return { ok: true };
  }

  removePlayer(socket, { targetId }) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room, playerId } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ mời ra khi ở phòng chờ.' };
    if (targetId === playerId) return { ok: false, error: 'Không thể tự mời mình ra.' };
    const idx = room.players.findIndex((p) => p.id === targetId);
    if (idx === -1) return { ok: false, error: 'Không tìm thấy người chơi.' };
    const [removed] = room.players.splice(idx, 1);
    if (room.dealerId === removed.id) room.dealerId = room.hostId;
    if (removed.socketId) {
      const sock = this.io.sockets.sockets.get(removed.socketId);
      if (sock) {
        sock.emit('xd_kicked', { message: 'Bạn đã được chủ phòng mời ra khỏi bàn.' });
        sock.leave(`xd:${room.code}`);
      }
      this.socketToRoom.delete(removed.socketId);
    }
    this._broadcast(room);
    return { ok: true };
  }

  updateSettings(socket, { bet }) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ đổi mức cược ở phòng chờ.' };
    const parsed = Number(bet);
    if (![100, 500, 1000, 2000, 5000, 10000].includes(parsed)) {
      return { ok: false, error: 'Mức cược không hợp lệ.' };
    }
    room.bet = parsed;
    this._broadcast(room);
    return { ok: true };
  }

  rotateDealer(socket, { targetId } = {}) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY' && room.status !== 'ROUND_OVER') {
      return { ok: false, error: 'Chỉ đổi Nhà Cái khi ở phòng chờ hoặc hết ván.' };
    }
    if (targetId && room.players.some((p) => p.id === targetId)) {
      room.dealerId = targetId;
    } else {
      const curIdx = room.players.findIndex((p) => p.id === room.dealerId);
      room.dealerId = room.players[(curIdx + 1) % room.players.length].id;
    }
    // If rotating dealer during ROUND_OVER, refresh the 5s auto-next countdown
    if (room.status === 'ROUND_OVER' && room.game) {
      this._scheduleAutoNextRound(room);
    }
    this._broadcast(room);
    return { ok: true };
  }

  returnToLobby(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    this._clearTimers(room);
    room.status = 'LOBBY';
    room.game = null;
    this._broadcast(room);
    return { ok: true };
  }

  startGame(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 2) {
      return { ok: false, error: 'Cần ít nhất 2 người (hoặc bấm + Thêm Bot AI) để chia bài.' };
    }
    this._startRound(room);
    return { ok: true };
  }

  _startRound(room) {
    this._clearTimers(room);
    room.roundNumber += 1;

    if (!room.players.some((p) => p.id === room.dealerId)) {
      room.dealerId = room.players[0].id;
    }

    const deck = X.shuffleDeck(X.createDeck());
    const hands = {};
    const playerStatus = {}; // WAITING | DRAWING | STOOD | SPECIAL | REVEALED
    const results = {}; // playerId -> { outcome, delta, reason }

    for (const p of room.players) {
      hands[p.id] = [];
      playerStatus[p.id] = 'WAITING';
    }

    // Deal 2 cards round-robin to each player
    for (let c = 0; c < 2; c++) {
      for (const p of room.players) {
        hands[p.id].push(deck.pop());
      }
    }

    const nonDealers = room.players.filter((p) => p.id !== room.dealerId);
    const dealerEval = X.evaluateHand(hands[room.dealerId]);

    room.game = {
      deck,
      hands,
      playerStatus,
      results,
      dealerRevealed: false,
      turnPlayerId: null,
      turnDeadline: Date.now() + TURN_TIMEOUT_MS,
      autoNextDeadline: null,
      banner: `Ván ${room.roundNumber} bắt đầu! Nhà Cái: ${this._name(room, room.dealerId)}`,
    };

    // 1. If Dealer immediately has Xì Bàng or Xì Dách -> reveal & settle everyone right away!
    if (dealerEval.type === 'XI_BANG' || dealerEval.type === 'XI_DACH') {
      room.game.dealerRevealed = true;
      room.game.banner = `👑 Nhà Cái ${this._name(room, room.dealerId)} khui ${dealerEval.label}! Xét cả bàn ngay!`;
      this._settleAllAndFinish(room);
      return;
    }

    // 2. Any Nhà Con with Xì Bàng or Xì Dách -> immediately flip open & win 2x right away!
    const instantWinners = [];
    for (const p of nonDealers) {
      const ev = X.evaluateHand(hands[p.id]);
      if (ev.type === 'XI_BANG' || ev.type === 'XI_DACH') {
        this._settleSinglePlayer(room, p.id);
        instantWinners.push(`${p.name} (${ev.label})`);
      }
    }
    if (instantWinners.length > 0) {
      room.game.banner = `🎉 Khui bài thắng ngay: ${instantWinners.join(', ')}!`;
    }

    // 3. Start first waiting non-dealer turn (if any remain)
    const firstWaiting = nonDealers.find((p) => playerStatus[p.id] === 'WAITING');
    if (firstWaiting) {
      room.status = 'PLAYERS_TURN';
      room.game.turnPlayerId = firstWaiting.id;
      room.game.playerStatus[firstWaiting.id] = 'DRAWING';
      room.game.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
      this._broadcast(room);
      this._scheduleTurn(room);
    } else {
      // Every Nhà Con already won with Xì Dách / Xì Bàng -> finish round immediately!
      this._settleAllAndFinish(room);
    }
  }

  hit(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || !room.game) return { ok: false, error: 'Ván bài chưa diễn ra.' };
    return this._executeHit(room, mapping.playerId);
  }

  stand(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || !room.game) return { ok: false, error: 'Ván bài chưa diễn ra.' };
    return this._executeStand(room, mapping.playerId);
  }

  revealPlayer(socket, { targetId }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'DEALER_TURN' || !room.game) {
      return { ok: false, error: 'Chưa tới lượt Nhà Cái xét bài.' };
    }
    if (mapping.playerId !== room.dealerId) {
      return { ok: false, error: 'Chỉ Nhà Cái mới được xét bài.' };
    }
    return this._executeRevealOne(room, targetId);
  }

  revealAll(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'DEALER_TURN' || !room.game) {
      return { ok: false, error: 'Chưa tới lượt Nhà Cái xét bài.' };
    }
    if (mapping.playerId !== room.dealerId) {
      return { ok: false, error: 'Chỉ Nhà Cái mới được xét bài.' };
    }
    const dealerEv = X.evaluateHand(room.game.hands[room.dealerId]);
    if (!dealerEv.isBust && dealerEv.score < 15 && room.game.hands[room.dealerId].length < 5) {
      return { ok: false, error: 'Nhà Cái cần tối thiểu 15 điểm mới được xét cả bàn!' };
    }
    this._settleAllAndFinish(room);
    return { ok: true };
  }

  _executeHit(room, playerId) {
    const g = room.game;
    if (g.turnPlayerId !== playerId) return { ok: false, error: 'Chưa tới lượt của bạn.' };
    const hand = g.hands[playerId];
    if (hand.length >= 5) return { ok: false, error: 'Đã rút tối đa 5 lá bài.' };
    const curEv = X.evaluateHand(hand);
    if (curEv.isBust) return { ok: false, error: 'Bài đã Quắc, không thể rút thêm.' };
    if (g.deck.length === 0) return { ok: false, error: 'Hết bài trong nọc.' };

    this._clearTimers(room);
    hand.push(g.deck.pop());
    const nextEv = X.evaluateHand(hand);

    if (room.status === 'PLAYERS_TURN') {
      g.banner = `${this._name(room, playerId)} vừa rút thêm 1 lá (${hand.length} lá).`;
      if (nextEv.isBust || hand.length >= 5) {
        g.playerStatus[playerId] = 'STOOD';
        this._advancePlayerTurn(room);
        return { ok: true };
      }
      g.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
      this._broadcast(room);
      this._scheduleTurn(room);
      return { ok: true };
    }

    if (room.status === 'DEALER_TURN') {
      g.banner = `Nhà Cái ${this._name(room, playerId)} rút thêm 1 lá (${nextEv.label}).`;
      if (nextEv.isBust || hand.length >= 5) {
        // Dealer busted or hit Ngũ Linh -> settle remaining players automatically!
        this._settleAllAndFinish(room);
        return { ok: true };
      }
      g.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
      this._broadcast(room);
      this._scheduleTurn(room);
      return { ok: true };
    }

    return { ok: false, error: 'Trạng thái không hợp lệ.' };
  }

  _executeStand(room, playerId) {
    const g = room.game;
    if (g.turnPlayerId !== playerId) return { ok: false, error: 'Chưa tới lượt của bạn.' };
    const hand = g.hands[playerId];
    const ev = X.evaluateHand(hand);

    if (room.status === 'PLAYERS_TURN') {
      if (!ev.isBust && ev.score < 16 && hand.length < 5) {
        return { ok: false, error: 'Nhà Con cần ít nhất 16 điểm mới được Dằn bài!' };
      }
      this._clearTimers(room);
      g.playerStatus[playerId] = 'STOOD';
      g.banner = `${this._name(room, playerId)} đã Dằn bài.`;
      this._advancePlayerTurn(room);
      return { ok: true };
    }

    if (room.status === 'DEALER_TURN') {
      if (!ev.isBust && ev.score < 15 && hand.length < 5) {
        return { ok: false, error: 'Nhà Cái cần ít nhất 15 điểm mới được xét bài!' };
      }
      this._settleAllAndFinish(room);
      return { ok: true };
    }

    return { ok: false, error: 'Trạng thái không hợp lệ.' };
  }

  _executeRevealOne(room, targetId) {
    const g = room.game;
    if (targetId === room.dealerId) return { ok: false, error: 'Không thể tự xét chính mình.' };
    if (!g.hands[targetId] || g.playerStatus[targetId] === 'REVEALED') {
      return { ok: false, error: 'Nhà này đã được xét rồi.' };
    }
    const dealerEv = X.evaluateHand(g.hands[room.dealerId]);
    if (!dealerEv.isBust && dealerEv.score < 15 && g.hands[room.dealerId].length < 5) {
      return { ok: false, error: 'Nhà Cái cần ít nhất 15 điểm mới được xét bài!' };
    }

    this._settleSinglePlayer(room, targetId);

    const stillUnrevealed = room.players.filter(
      (p) => p.id !== room.dealerId && g.playerStatus[p.id] !== 'REVEALED'
    );
    if (stillUnrevealed.length === 0) {
      this._settleAllAndFinish(room);
      return { ok: true };
    } else {
      g.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
    }

    this._broadcast(room);
    if (room.status === 'DEALER_TURN') this._scheduleTurn(room);
    return { ok: true };
  }

  _advancePlayerTurn(room) {
    const g = room.game;
    const next = room.players.find(
      (p) => p.id !== room.dealerId && g.playerStatus[p.id] === 'WAITING'
    );
    if (next) {
      g.turnPlayerId = next.id;
      g.playerStatus[next.id] = 'DRAWING';
      g.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
      this._broadcast(room);
      this._scheduleTurn(room);
    } else {
      this._enterDealerTurn(room);
    }
  }

  _enterDealerTurn(room) {
    const g = room.game;
    room.status = 'DEALER_TURN';
    g.dealerRevealed = true;
    g.turnPlayerId = room.dealerId;
    g.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
    g.banner = `👑 Lượt Nhà Cái ${this._name(room, room.dealerId)} rút bài & xét bàn!`;
    this._broadcast(room);
    this._scheduleTurn(room);
  }

  _settleSinglePlayer(room, playerId) {
    const g = room.game;
    if (g.playerStatus[playerId] === 'REVEALED') return;
    const dealer = room.players.find((p) => p.id === room.dealerId);
    const player = room.players.find((p) => p.id === playerId);
    if (!dealer || !player) return;

    const cmp = X.compareHands(g.hands[playerId], g.hands[room.dealerId]);
    const amt = cmp.multiplier * room.bet;
    let delta = 0;
    if (cmp.outcome === 'WIN') {
      delta = amt;
      player.chips += amt;
      dealer.chips -= amt;
    } else if (cmp.outcome === 'LOSE') {
      delta = -amt;
      player.chips -= amt;
      dealer.chips += amt;
    }

    g.playerStatus[playerId] = 'REVEALED';
    g.results[playerId] = {
      outcome: cmp.outcome,
      delta,
      reason: cmp.reason,
    };
    g.banner = `👁️ Xét ${player.name}: ${cmp.reason} (${delta >= 0 ? '+' : ''}${delta.toLocaleString()})`;
  }

  _settleAllAndFinish(room) {
    this._clearTimers(room);
    const g = room.game;
    g.dealerRevealed = true;

    for (const p of room.players) {
      if (p.id !== room.dealerId && g.playerStatus[p.id] !== 'REVEALED') {
        this._settleSinglePlayer(room, p.id);
      }
    }

    // Compute dealer total delta for display
    let dealerDelta = 0;
    for (const p of room.players) {
      if (p.id !== room.dealerId && g.results[p.id]) {
        dealerDelta -= g.results[p.id].delta;
      }
    }
    const dealerEval = X.evaluateHand(g.hands[room.dealerId]);
    g.results[room.dealerId] = {
      outcome: dealerDelta > 0 ? 'WIN' : dealerDelta < 0 ? 'LOSE' : 'DRAW',
      delta: dealerDelta,
      reason: `Nhà Cái: ${dealerEval.label}`,
    };

    room.status = 'ROUND_OVER';
    g.turnPlayerId = null;
    g.banner = `🏁 Kết thúc Ván ${room.roundNumber}! Nhà Cái ${dealerDelta >= 0 ? '+' : ''}${dealerDelta.toLocaleString()} chip`;
    this._scheduleAutoNextRound(room);
    this._broadcast(room);
  }

  _scheduleAutoNextRound(room) {
    if (room.autoNextTimer) {
      clearTimeout(room.autoNextTimer);
      room.autoNextTimer = null;
    }
    if (!room.game) return;
    room.game.autoNextDeadline = Date.now() + AUTO_NEXT_ROUND_MS;
    room.autoNextTimer = setTimeout(() => {
      room.autoNextTimer = null;
      const hasHuman = room.players.some((p) => !p.isBot && p.connected);
      if (room.status === 'ROUND_OVER' && room.players.length >= 2 && hasHuman) {
        this._startRound(room);
      }
    }, AUTO_NEXT_ROUND_MS);
  }

  _scheduleTurn(room) {
    this._clearTimers(room);
    if (!room.game || !room.game.turnPlayerId) return;
    if (room.status !== 'PLAYERS_TURN' && room.status !== 'DEALER_TURN') return;

    const g = room.game;
    const current = room.players.find((p) => p.id === g.turnPlayerId);
    if (!current) return;

    if (current.isBot) {
      room.botTimer = setTimeout(() => {
        if (!room.game || room.game.turnPlayerId !== current.id) return;
        const isDealer = current.id === room.dealerId;
        const action = X.chooseBotAction(g.hands[current.id], isDealer);
        if (action === 'HIT') this._executeHit(room, current.id);
        else this._executeStand(room, current.id);
      }, 850);
    } else {
      room.turnTimer = setTimeout(() => {
        if (!room.game || room.game.turnPlayerId !== current.id) return;
        const ev = X.evaluateHand(g.hands[current.id]);
        const minStand = current.id === room.dealerId ? 15 : 16;
        if (!ev.isBust && ev.score < minStand && g.hands[current.id].length < 5) {
          this._executeHit(room, current.id);
        } else {
          this._executeStand(room, current.id);
        }
      }, TURN_TIMEOUT_MS + 400);
    }
  }

  _broadcast(room) {
    for (const viewer of room.players) {
      if (viewer.isBot || !viewer.socketId) continue;
      const sock = this.io.sockets.sockets.get(viewer.socketId);
      if (!sock) continue;
      sock.emit('xd_state', this._serializeFor(room, viewer.id));
    }
  }

  _serializeFor(room, viewerId) {
    const g = room.game;
    return {
      code: room.code,
      hostId: room.hostId,
      dealerId: room.dealerId,
      bet: room.bet,
      status: room.status,
      roundNumber: room.roundNumber,
      viewerId,
      players: room.players.map((p) => {
        const isDealer = p.id === room.dealerId;
        const hand = g ? g.hands[p.id] || [] : [];
        const pStatus = g ? g.playerStatus[p.id] : 'WAITING';
        const showCards =
          !g ||
          room.status === 'ROUND_OVER' ||
          p.id === viewerId ||
          pStatus === 'REVEALED' ||
          (isDealer && g.dealerRevealed);
        const evalInfo = showCards && hand.length > 0 ? X.evaluateHand(hand) : null;

        return {
          id: p.id,
          name: p.name,
          isBot: p.isBot,
          connected: p.connected,
          chips: p.chips,
          isDealer,
          isTurn: g ? g.turnPlayerId === p.id : false,
          status: pStatus,
          cardCount: hand.length,
          cards: showCards ? hand : null,
          eval: evalInfo,
          result: g ? g.results[p.id] || null : null,
        };
      }),
      game: g
        ? {
            turnPlayerId: g.turnPlayerId,
            turnDeadline: g.turnDeadline,
            turnTimeoutMs: TURN_TIMEOUT_MS,
            autoNextDeadline: g.autoNextDeadline || null,
            banner: g.banner,
          }
        : null,
    };
  }

  _name(room, pid) {
    const p = room.players.find((x) => x.id === pid);
    return p ? p.name : 'Người chơi';
  }

  _bind(socket, roomCode, playerId) {
    socket.join(`xd:${roomCode}`);
    this.socketToRoom.set(socket.id, { roomCode, playerId });
  }

  _getHostCtx(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== mapping.playerId) return { ok: false, error: 'Chỉ chủ phòng mới có quyền này.' };
    return { ok: true, room, playerId: mapping.playerId };
  }

  _clearTimers(room) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.autoNextTimer) {
      clearTimeout(room.autoNextTimer);
      room.autoNextTimer = null;
    }
    if (room.emptyCleanupTimer) {
      clearTimeout(room.emptyCleanupTimer);
      room.emptyCleanupTimer = null;
    }
  }

  _cleanupRoom(room) {
    this._clearTimers(room);
    this.rooms.delete(room.code);
  }
}

module.exports = { XiDachRoomManager };
