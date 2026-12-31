const CT = require('../engine/coTuongEngine');
const { generateRoomCode, sanitizeName } = require('./utils');

const DEFAULT_CT_SETTINGS = {
  turnSeconds: 60, // 30 | 60 | 120 | 0 (unlimited)
  allowUndo: false,
};

function sanitizeCtSettings(input = {}, base = DEFAULT_CT_SETTINGS) {
  const ts = Number(input.turnSeconds);
  const turnSeconds = [0, 30, 60, 120].includes(ts) ? ts : base.turnSeconds;
  const allowUndo = typeof input.allowUndo === 'boolean' ? input.allowUndo : base.allowUndo;
  return { turnSeconds, allowUndo };
}

class CoTuongRoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map();
  }

  createRoom(socket, { name, playerId, settings = {} }) {
    const cleanName = sanitizeName(name);
    const code = generateRoomCode(this.rooms);
    const pid = playerId || `ct_${Math.random().toString(36).slice(2, 10)}`;

    const room = {
      code,
      hostId: pid,
      settings: sanitizeCtSettings(settings, DEFAULT_CT_SETTINGS),
      status: 'LOBBY', // LOBBY | PLAYING | FINISHED
      roundNumber: 0,
      players: [
        { id: pid, socketId: socket.id, name: cleanName, isBot: false, connected: true, side: 'r', wins: 0 },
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
    if (!room) return { ok: false, error: 'Không tìm thấy phòng Cờ Tướng với mã này.' };

    const cleanName = sanitizeName(name);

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

    const pid = playerId || `ct_${Math.random().toString(36).slice(2, 10)}`;

    if (room.players.length < 2 && room.status === 'LOBBY') {
      const takenSide = room.players[0]?.side || 'r';
      room.players.push({
        id: pid,
        socketId: socket.id,
        name: cleanName,
        isBot: false,
        connected: true,
        side: takenSide === 'r' ? 'b' : 'r',
        wins: 0,
      });
    } else {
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
    socket.leave(`ct:${roomCode}`);

    const room = this.rooms.get(roomCode);
    if (!room) return;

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
    if (room.players.length >= 2) return { ok: false, error: 'Phòng đã đủ 2 kỳ thủ.' };

    const takenSide = room.players[0]?.side || 'r';
    room.players.push({
      id: `ct_bot_${Math.random().toString(36).slice(2, 7)}`,
      socketId: null,
      name: 'Bot Cờ Tướng AI',
      isBot: true,
      connected: true,
      side: takenSide === 'r' ? 'b' : 'r',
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
        sock.emit('ct_kicked', { message: 'Bạn đã được chủ phòng mời ra khỏi bàn.' });
        sock.leave(`ct:${room.code}`);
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
    room.settings = sanitizeCtSettings(payload.settings || payload, room.settings);
    this._broadcast(room);
    return { ok: true };
  }

  startGame(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 2) {
      return { ok: false, error: 'Cần đủ 2 kỳ thủ (hoặc bấm + Thêm Bot AI) để bắt đầu.' };
    }
    this._startRound(room, false);
    return { ok: true };
  }

  rematch(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 2) return { ok: false, error: 'Không đủ 2 kỳ thủ.' };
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
      const tmp = room.players[0].side;
      room.players[0].side = room.players[1].side;
      room.players[1].side = tmp;
    }

    const redPlayer = room.players.find((p) => p.side === 'r') || room.players[0];

    room.game = {
      board: CT.createInitialBoard(),
      turnSide: 'r', // Red always moves first in Xiangqi
      turnPlayerId: redPlayer.id,
      lastMove: null, // { fr, fc, tr, tc, piece, captured }
      moveCount: 0,
      noCapturePlies: 0,
      inCheckSide: null, // 'r' | 'b' | null
      capturedByRed: [],
      capturedByBlack: [],
      history: [], // snapshots for undo
      drawOfferBy: null, // playerId offering draw
      winnerId: null,
      winnerSide: null,
      isDraw: false,
      winReason: '',
      turnDeadline: null,
      turnTimeoutMs: room.settings.turnSeconds * 1000,
    };

    this._scheduleTurn(room);
    this._broadcast(room);
  }

  makeMove(socket, { fr, fc, tr, tc }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn không ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván cờ chưa bắt đầu hoặc đã kết thúc.' };
    }
    if (room.game.turnPlayerId !== mapping.playerId) {
      return { ok: false, error: 'Chưa đến lượt của bạn.' };
    }
    const res = this._executeMove(room, mapping.playerId, Number(fr), Number(fc), Number(tr), Number(tc));
    if (!res.ok) {
      // Always resync the caller's board state if a move was rejected so client never stays stale
      socket.emit('ct_state', this._buildStateFor(room, mapping.playerId));
    }
    return res;
  }

  _executeMove(room, playerId, fr, fc, tr, tc) {
    const g = room.game;
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return { ok: false, error: 'Người chơi không hợp lệ.' };
    if (!CT.inBounds(fr, fc) || !CT.inBounds(tr, tc)) {
      return { ok: false, error: 'Tọa độ không hợp lệ.' };
    }

    const piece = g.board[fr][fc];
    if (!piece || piece[0] !== player.side) {
      return { ok: false, error: 'Không phải quân cờ của bạn.' };
    }

    const legal = CT.getLegalMovesForPiece(g.board, fr, fc);
    const matched = legal.find((m) => m.tr === tr && m.tc === tc);
    if (!matched) {
      return { ok: false, error: 'Nước đi không hợp lệ theo luật Cờ Tướng.' };
    }

    // Save snapshot for Undo (keep up to 40 plies)
    g.history.push({
      board: CT.cloneBoard(g.board),
      turnSide: g.turnSide,
      turnPlayerId: g.turnPlayerId,
      lastMove: g.lastMove,
      moveCount: g.moveCount,
      noCapturePlies: g.noCapturePlies,
      inCheckSide: g.inCheckSide,
      capturedByRed: g.capturedByRed.slice(),
      capturedByBlack: g.capturedByBlack.slice(),
    });
    if (g.history.length > 40) g.history.shift();

    // Apply move
    const captured = g.board[tr][tc];
    g.board[tr][tc] = piece;
    g.board[fr][fc] = null;
    g.lastMove = { fr, fc, tr, tc, piece, captured: captured || null };
    g.moveCount += 1;
    g.drawOfferBy = null;

    if (captured) {
      g.noCapturePlies = 0;
      if (player.side === 'r') g.capturedByRed.push(captured);
      else g.capturedByBlack.push(captured);
    } else {
      g.noCapturePlies += 1;
    }

    const nextSide = CT.oppositeSide(player.side);
    const nextPlayer = room.players.find((p) => p.side === nextSide);
    const evalState = CT.evaluateGameState(g.board, nextSide, g.noCapturePlies);

    if (evalState.over) {
      this._clearTimers(room);
      room.status = 'FINISHED';
      g.inCheckSide = evalState.inCheck ? nextSide : null;
      g.isDraw = evalState.isDraw;
      if (!evalState.isDraw) {
        const winner = room.players.find((p) => p.side === evalState.winnerSide) || player;
        winner.wins += 1;
        g.winnerId = winner.id;
        g.winnerSide = winner.side;
        g.winReason = `${winner.name} thắng — ${evalState.reason}`;
      } else {
        g.winReason = evalState.reason;
      }
      this._broadcast(room);
      return { ok: true };
    }

    g.turnSide = nextSide;
    g.turnPlayerId = nextPlayer ? nextPlayer.id : player.id;
    g.inCheckSide = evalState.inCheck ? nextSide : null;

    this._scheduleTurn(room);
    this._broadcast(room);
    return { ok: true };
  }

  undoMove(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn không ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván cờ không đang diễn ra.' };
    }
    if (!room.settings.allowUndo) {
      return { ok: false, error: 'Phòng này đang tắt chế độ Đi lại.' };
    }
    const g = room.game;
    const hasBot = room.players.some((p) => p.isBot);
    const stepsBack = hasBot && g.turnPlayerId === mapping.playerId && g.history.length >= 2 ? 2 : 1;
    if (g.history.length < stepsBack) {
      return { ok: false, error: 'Chưa có nước đi nào để lùi.' };
    }

    let snap = null;
    for (let i = 0; i < stepsBack; i++) snap = g.history.pop();

    g.board = snap.board;
    g.turnSide = snap.turnSide;
    g.turnPlayerId = snap.turnPlayerId;
    g.lastMove = snap.lastMove;
    g.moveCount = snap.moveCount;
    g.noCapturePlies = snap.noCapturePlies;
    g.inCheckSide = snap.inCheckSide;
    g.capturedByRed = snap.capturedByRed;
    g.capturedByBlack = snap.capturedByBlack;
    g.drawOfferBy = null;

    this._scheduleTurn(room);
    this._broadcast(room);
    return { ok: true };
  }

  offerDraw(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn không ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván cờ không đang diễn ra.' };
    }
    const player = room.players.find((p) => p.id === mapping.playerId);
    if (!player) return { ok: false, error: 'Chỉ kỳ thủ mới có thể cầu hòa.' };

    const opponent = room.players.find((p) => p.id !== player.id);
    if (opponent && opponent.isBot) {
      return { ok: false, error: 'Bot AI không nhận cầu hòa — hãy đánh hết ván nhé!' };
    }

    const g = room.game;
    if (g.drawOfferBy && g.drawOfferBy !== player.id) {
      // Accept opponent's draw offer
      this._clearTimers(room);
      room.status = 'FINISHED';
      g.isDraw = true;
      g.drawOfferBy = null;
      g.winReason = 'Hòa cờ — Hai bên đã đồng ý hòa!';
      this._broadcast(room);
      return { ok: true };
    }

    g.drawOfferBy = player.id;
    this._broadcast(room);
    return { ok: true };
  }

  surrender(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn không ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván cờ không đang diễn ra.' };
    }
    const loser = room.players.find((p) => p.id === mapping.playerId);
    const winner = room.players.find((p) => p.id !== mapping.playerId);
    if (!loser || !winner) return { ok: false, error: 'Chỉ kỳ thủ mới có thể xin thua.' };

    this._clearTimers(room);
    room.status = 'FINISHED';
    winner.wins += 1;
    room.game.winnerId = winner.id;
    room.game.winnerSide = winner.side;
    room.game.isDraw = false;
    room.game.winReason = `${winner.name} thắng (${loser.name} đã xin thua).`;
    this._broadcast(room);
    return { ok: true };
  }

  _scheduleTurn(room) {
    this._clearTimers(room);
    if (room.status !== 'PLAYING' || !room.game) return;
    const g = room.game;
    const current = room.players.find((p) => p.id === g.turnPlayerId);
    if (!current) return;

    if (room.settings.turnSeconds > 0) {
      const ms = room.settings.turnSeconds * 1000;
      g.turnTimeoutMs = ms;
      g.turnDeadline = Date.now() + ms;
      room.turnTimer = setTimeout(() => {
        if (room.status !== 'PLAYING' || !room.game || room.game.turnPlayerId !== current.id) return;
        const winner = room.players.find((p) => p.id !== current.id);
        this._clearTimers(room);
        room.status = 'FINISHED';
        if (winner) {
          winner.wins += 1;
          room.game.winnerId = winner.id;
          room.game.winnerSide = winner.side;
          room.game.winReason = `${winner.name} thắng (${current.name} hết giờ suy nghĩ).`;
        }
        this._broadcast(room);
      }, ms);
    } else {
      g.turnTimeoutMs = 0;
      g.turnDeadline = null;
    }

    if (current.isBot) {
      room.botTimer = setTimeout(() => {
        if (room.status !== 'PLAYING' || !room.game || room.game.turnPlayerId !== current.id) return;
        const move = CT.pickBotMove(room.game.board, current.side);
        if (move) {
          this._executeMove(room, current.id, move.fr, move.fc, move.tr, move.tc);
        }
      }, 550);
    }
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
  }

  _cleanupRoom(room) {
    this._clearTimers(room);
    if (room.emptyCleanupTimer) {
      clearTimeout(room.emptyCleanupTimer);
      room.emptyCleanupTimer = null;
    }
    this.rooms.delete(room.code);
  }

  _bind(socket, roomCode, playerId) {
    const prev = this.socketToRoom.get(socket.id);
    if (prev && prev.roomCode !== roomCode) {
      this.leaveRoom(socket, true);
    }
    this.socketToRoom.set(socket.id, { roomCode, playerId });
    socket.join(`ct:${roomCode}`);
  }

  _getHostCtx(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa vào phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== mapping.playerId) return { ok: false, error: 'Chỉ chủ phòng mới có quyền này.' };
    return { ok: true, room, playerId: mapping.playerId };
  }

  _buildStateFor(room, viewerId) {
    const isSpectator = room.spectators.some((s) => s.id === viewerId);
    const viewerPlayer = room.players.find((p) => p.id === viewerId);
    const g = room.game;

    return {
      code: room.code,
      hostId: room.hostId,
      viewerId,
      viewerSide: viewerPlayer ? viewerPlayer.side : 'r',
      isSpectator,
      spectatorCount: room.spectators.length,
      status: room.status,
      roundNumber: room.roundNumber,
      settings: room.settings,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        connected: p.connected,
        side: p.side,
        wins: p.wins,
        isTurn: Boolean(g && room.status === 'PLAYING' && g.turnPlayerId === p.id),
      })),
      game: g
        ? {
            board: g.board,
            turnSide: g.turnSide,
            turnPlayerId: g.turnPlayerId,
            lastMove: g.lastMove,
            moveCount: g.moveCount,
            inCheckSide: g.inCheckSide,
            capturedByRed: g.capturedByRed,
            capturedByBlack: g.capturedByBlack,
            canUndo: room.settings.allowUndo && g.history.length > 0,
            drawOfferBy: g.drawOfferBy,
            winnerId: g.winnerId,
            winnerSide: g.winnerSide,
            isDraw: g.isDraw,
            winReason: g.winReason,
            turnDeadline: g.turnDeadline,
            turnTimeoutMs: g.turnTimeoutMs,
          }
        : null,
    };
  }

  _broadcast(room) {
    for (const p of room.players) {
      if (p.socketId) {
        const sock = this.io.sockets.sockets.get(p.socketId);
        if (sock) sock.emit('ct_state', this._buildStateFor(room, p.id));
      }
    }
    for (const s of room.spectators) {
      if (s.socketId) {
        const sock = this.io.sockets.sockets.get(s.socketId);
        if (sock) sock.emit('ct_state', this._buildStateFor(room, s.id));
      }
    }
  }
}

module.exports = { CoTuongRoomManager };
