const crypto = require('node:crypto');
const C = require('../engine/caroEngine');

const DEFAULT_CARO_SETTINGS = {
  boardSize: 15, // 15 | 19
  blockTwoEnds: true, // true = VN rule (chặn 2 đầu không thắng), false = free-style
  turnSeconds: 30, // 15 | 30 | 60
};

function sanitizeCaroSettings(input = {}, base = DEFAULT_CARO_SETTINGS) {
  const bs = Number(input.boardSize);
  const boardSize = [15, 19].includes(bs) ? bs : base.boardSize;
  const blockTwoEnds =
    typeof input.blockTwoEnds === 'boolean' ? input.blockTwoEnds : base.blockTwoEnds;
  const ts = Number(input.turnSeconds);
  const turnSeconds = [15, 30, 60].includes(ts) ? ts : base.turnSeconds;
  return { boardSize, blockTwoEnds, turnSeconds };
}

function generateRoomCode(existing) {
  for (let i = 0; i < 100; i++) {
    const code = String(crypto.randomInt(10000, 100000));
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

class CaroRoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map(); // socketId -> { roomCode, playerId }
  }

  createRoom(socket, { name, playerId, settings = {} }) {
    const cleanName = (name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';
    const code = generateRoomCode(this.rooms);
    const pid = playerId || `c_${Math.random().toString(36).slice(2, 10)}`;

    const room = {
      code,
      hostId: pid,
      settings: sanitizeCaroSettings(settings, DEFAULT_CARO_SETTINGS),
      status: 'LOBBY', // LOBBY | PLAYING | FINISHED
      roundNumber: 0,
      players: [
        { id: pid, socketId: socket.id, name: cleanName, isBot: false, connected: true, symbol: 1, wins: 0 },
      ],
      spectators: [],
      game: null,
      turnTimer: null,
      botTimer: null,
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
    if (!room) return { ok: false, error: 'Không tìm thấy phòng Caro với mã này.' };

    const cleanName = (name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';

    // Reconnect check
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

    const pid = playerId || `c_${Math.random().toString(36).slice(2, 10)}`;

    // If < 2 players and in LOBBY (or replacing disconnected? keep simple: join as player 2 in LOBBY)
    if (room.players.length < 2 && room.status === 'LOBBY') {
      const takenSymbol = room.players[0]?.symbol || 1;
      room.players.push({
        id: pid,
        socketId: socket.id,
        name: cleanName,
        isBot: false,
        connected: true,
        symbol: takenSymbol === 1 ? 2 : 1,
        wins: 0,
      });
    } else {
      // Join as Spectator so friends can watch live!
      if (!room.spectators.some((s) => s.id === pid)) {
        room.spectators.push({ id: pid, socketId: socket.id, name: cleanName });
      }
    }

    this._bind(socket, code, pid);
    this._broadcast(room);
    return { ok: true, roomCode: code, playerId: pid };
  }

  leaveRoom(socket, explicit = false) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return;
    const { roomCode, playerId } = mapping;
    this.socketToRoom.delete(socket.id);
    socket.leave(`caro:${roomCode}`);

    const room = this.rooms.get(roomCode);
    if (!room) return;

    // Check if spectator
    const specIdx = room.spectators.findIndex((s) => s.id === playerId);
    if (specIdx !== -1) {
      room.spectators.splice(specIdx, 1);
      this._broadcast(room);
      return;
    }

    const pIdx = room.players.findIndex((p) => p.id === playerId);
    if (pIdx === -1) return;
    const player = room.players[pIdx];

    if (room.status === 'LOBBY' || explicit) {
      if (room.status === 'LOBBY') {
        room.players.splice(pIdx, 1);
      } else {
        player.connected = false;
        player.socketId = null;
      }
      const firstHuman = room.players.find((p) => !p.isBot && p.connected);
      if (!firstHuman && room.spectators.length === 0) {
        this._cleanupRoom(room);
        return;
      }
      if (firstHuman && room.hostId === playerId) {
        room.hostId = firstHuman.id;
      }
      this._broadcast(room);
    } else {
      player.connected = false;
      player.socketId = null;
      const anyHuman = room.players.some((p) => !p.isBot && p.connected) || room.spectators.length > 0;
      if (!anyHuman) {
        this._clearTimers(room);
        room.emptyCleanupTimer = setTimeout(() => {
          const stillEmpty =
            !room.players.some((p) => !p.isBot && p.connected) && room.spectators.length === 0;
          if (stillEmpty) this._cleanupRoom(room);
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
    if (room.players.length >= 2) return { ok: false, error: 'Phòng đã đủ 2 người chơi.' };

    const takenSymbol = room.players[0]?.symbol || 1;
    room.players.push({
      id: `caro_bot_${Math.random().toString(36).slice(2, 7)}`,
      socketId: null,
      name: 'Bot Caro AI',
      isBot: true,
      connected: true,
      symbol: takenSymbol === 1 ? 2 : 1,
      wins: 0,
    });
    this._broadcast(room);
    return { ok: true };
  }

  removePlayer(socket, { targetId }) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room, playerId } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ xóa khi ở phòng chờ.' };
    if (targetId === playerId) return { ok: false, error: 'Không thể tự xóa mình.' };
    const idx = room.players.findIndex((p) => p.id === targetId);
    if (idx === -1) return { ok: false, error: 'Không tìm thấy người chơi.' };
    const [removed] = room.players.splice(idx, 1);
    if (removed.socketId) {
      const sock = this.io.sockets.sockets.get(removed.socketId);
      if (sock) {
        sock.emit('caro_kicked', { message: 'Bạn đã được chủ phòng mời ra khỏi bàn.' });
        sock.leave(`caro:${room.code}`);
      }
      this.socketToRoom.delete(removed.socketId);
    }
    this._broadcast(room);
    return { ok: true };
  }

  updateSettings(socket, payload = {}) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ đổi cài đặt ở phòng chờ.' };
    room.settings = sanitizeCaroSettings(payload.settings || payload, room.settings);
    this._broadcast(room);
    return { ok: true };
  }

  startGame(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 2) {
      return { ok: false, error: 'Cần đủ 2 người chơi (hoặc bấm + Thêm Bot AI) để bắt đầu.' };
    }
    this._startRound(room, false);
    return { ok: true };
  }

  rematch(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 2) return { ok: false, error: 'Không đủ 2 người chơi.' };
    this._startRound(room, true);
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

  _startRound(room, swapSides) {
    this._clearTimers(room);
    room.roundNumber += 1;
    room.status = 'PLAYING';

    if (swapSides && room.players.length === 2) {
      const tmp = room.players[0].symbol;
      room.players[0].symbol = room.players[1].symbol;
      room.players[1].symbol = tmp;
    }

    const xPlayer = room.players.find((p) => p.symbol === 1) || room.players[0];
    const size = room.settings.boardSize;

    room.game = {
      size,
      board: C.createBoard(size),
      turnPlayerId: xPlayer.id,
      lastMove: null, // { row, col, symbol }
      winLine: [],
      winnerId: null,
      winReason: '',
      isDraw: false,
      moveCount: 0,
      turnDeadline: Date.now() + room.settings.turnSeconds * 1000,
    };

    this._broadcast(room);
    this._scheduleTurn(room);
  }

  makeMove(socket, { row, col }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván cờ chưa diễn ra.' };
    }
    return this._executeMove(room, mapping.playerId, Number(row), Number(col));
  }

  surrender(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván cờ chưa diễn ra.' };
    }
    const loser = room.players.find((p) => p.id === mapping.playerId);
    const winner = room.players.find((p) => p.id !== mapping.playerId);
    if (!loser || !winner) return { ok: false, error: 'Khán giả không thể đầu hàng.' };

    this._finishGame(room, winner, `${loser.name} đã xin đầu hàng!`);
    return { ok: true };
  }

  _executeMove(room, playerId, row, col) {
    const g = room.game;
    if (g.turnPlayerId !== playerId) return { ok: false, error: 'Chưa tới lượt của bạn.' };
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= g.size || col < 0 || col >= g.size) {
      return { ok: false, error: 'Tọa độ không hợp lệ.' };
    }
    const idx = row * g.size + col;
    if (g.board[idx] !== 0) return { ok: false, error: 'Ô này đã có quân cờ.' };

    const player = room.players.find((p) => p.id === playerId);
    const opp = room.players.find((p) => p.id !== playerId);
    if (!player || !opp) return { ok: false, error: 'Người chơi không hợp lệ.' };

    this._clearTimers(room);
    g.board[idx] = player.symbol;
    g.lastMove = { row, col, symbol: player.symbol };
    g.moveCount += 1;

    const winCheck = C.checkWin(g.board, g.size, row, col, player.symbol, {
      blockTwoEnds: room.settings.blockTwoEnds,
    });

    if (winCheck.won) {
      g.winLine = winCheck.line;
      this._finishGame(room, player, `${player.name} đạt 5 quân liên tiếp!`);
      return { ok: true };
    }

    if (C.isBoardFull(g.board)) {
      g.isDraw = true;
      g.turnPlayerId = null;
      g.winReason = 'Hòa cờ — bàn cờ đã kín!';
      room.status = 'FINISHED';
      this._broadcast(room);
      return { ok: true };
    }

    g.turnPlayerId = opp.id;
    g.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;
    this._broadcast(room);
    this._scheduleTurn(room);
    return { ok: true };
  }

  _finishGame(room, winner, reason) {
    this._clearTimers(room);
    winner.wins += 1;
    room.status = 'FINISHED';
    room.game.winnerId = winner.id;
    room.game.winReason = reason;
    room.game.turnPlayerId = null;
    this._broadcast(room);
  }

  _scheduleTurn(room) {
    this._clearTimers(room);
    if (room.status !== 'PLAYING' || !room.game || !room.game.turnPlayerId) return;
    const g = room.game;
    const current = room.players.find((p) => p.id === g.turnPlayerId);
    if (!current) return;

    if (current.isBot) {
      room.botTimer = setTimeout(() => {
        if (room.status !== 'PLAYING' || !room.game || room.game.turnPlayerId !== current.id) return;
        const move = C.chooseBotMove(g.board, g.size, current.symbol, {
          blockTwoEnds: room.settings.blockTwoEnds,
        });
        if (move) {
          this._executeMove(room, current.id, move.row, move.col);
        }
      }, 520);
    } else {
      const turnMs = room.settings.turnSeconds * 1000;
      room.turnTimer = setTimeout(() => {
        if (room.status !== 'PLAYING' || !room.game || room.game.turnPlayerId !== current.id) return;
        const opp = room.players.find((p) => p.id !== current.id);
        if (opp) {
          this._finishGame(room, opp, `${current.name} hết giờ suy nghĩ!`);
        }
      }, turnMs + 400);
    }
  }

  _broadcast(room) {
    const recipients = [
      ...room.players.filter((p) => !p.isBot && p.socketId).map((p) => ({ id: p.id, socketId: p.socketId })),
      ...room.spectators.filter((s) => s.socketId),
    ];
    for (const r of recipients) {
      const sock = this.io.sockets.sockets.get(r.socketId);
      if (!sock) continue;
      sock.emit('caro_state', this._serialize(room, r.id));
    }
  }

  _serialize(room, viewerId) {
    const g = room.game;
    return {
      code: room.code,
      hostId: room.hostId,
      settings: room.settings,
      status: room.status,
      roundNumber: room.roundNumber,
      viewerId,
      isSpectator: room.spectators.some((s) => s.id === viewerId),
      spectatorCount: room.spectators.length,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        connected: p.connected,
        symbol: p.symbol, // 1 = X, 2 = O
        wins: p.wins,
        isTurn: g ? g.turnPlayerId === p.id : false,
      })),
      game: g
        ? {
            size: g.size,
            board: g.board,
            turnPlayerId: g.turnPlayerId,
            lastMove: g.lastMove,
            winLine: g.winLine,
            winnerId: g.winnerId,
            winReason: g.winReason,
            isDraw: g.isDraw,
            moveCount: g.moveCount,
            turnDeadline: g.turnDeadline,
            turnTimeoutMs: room.settings.turnSeconds * 1000,
          }
        : null,
    };
  }

  _bind(socket, roomCode, playerId) {
    socket.join(`caro:${roomCode}`);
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

module.exports = { CaroRoomManager };
