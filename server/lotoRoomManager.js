const L = require('../engine/lotoEngine');
const { generateRoomCode, sanitizeName } = require('./utils');

class LotoRoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map();
  }

  _createDeckPool() {
    // 16 authentic tickets = 8 color pairs (2 unique tickets per color)
    const pool = [];
    for (let i = 0; i < 16; i++) {
      const theme = L.TICKET_THEMES[Math.floor(i / 2) % L.TICKET_THEMES.length];
      pool.push(L.generateUniqueTicket(pool, theme.id, i + 1));
    }
    return pool;
  }

  createRoom(socket, { name, playerId }) {
    const cleanName = sanitizeName(name);
    const code = generateRoomCode(this.rooms);
    const pid = playerId || `lt_${Math.random().toString(36).slice(2, 10)}`;
    const ticketPool = this._createDeckPool();

    const room = {
      code,
      hostId: pid,
      status: 'LOBBY', // LOBBY | PLAYING | FINISHED
      roundNumber: 0,
      autoDrawIntervalSec: 0, // 0 = manual, 3 or 5 = auto draw
      ticketPool,
      players: [
        {
          id: pid,
          socketId: socket.id,
          name: cleanName,
          connected: true,
          wins: 0,
          isReady: false,
          isSpectator: false,
          ticketSerial: 1,
          ticket: ticketPool[0],
        },
      ],
      game: null,
      autoTimer: null,
      emptyCleanupTimer: null,
    };

    this.rooms.set(code, room);
    this._bind(socket, code, pid);
    this._broadcast(room);
    return { ok: true, roomCode: code, playerId: pid };
  }

  _firstFreeTicket(room, excludePlayerId = null) {
    const taken = new Set(
      room.players
        .filter((p) => p.id !== excludePlayerId && p.ticketSerial)
        .map((p) => p.ticketSerial)
    );
    return room.ticketPool.find((t) => !taken.has(t.serial)) || room.ticketPool[0];
  }

  joinRoom(socket, { roomCode, name, playerId }) {
    const code = String(roomCode || '').trim();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Không tìm thấy phòng Lô Tô với mã này.' };

    const cleanName = sanitizeName(name);

    if (playerId) {
      const existing = room.players.find((p) => p.id === playerId);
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

    if (room.players.length >= 16) {
      return { ok: false, error: 'Phòng Lô Tô đã đủ 16 người (hết 16 tờ vé).' };
    }

    const pid = playerId || `lt_${Math.random().toString(36).slice(2, 10)}`;
    const joinMidGame = room.status === 'PLAYING';
    const freeTicket = this._firstFreeTicket(room);
    room.players.push({
      id: pid,
      socketId: socket.id,
      name: cleanName,
      connected: true,
      wins: 0,
      isReady: false,
      isSpectator: joinMidGame,
      ticketSerial: freeTicket.serial,
      ticket: freeTicket,
    });
    this._bind(socket, code, pid);
    this._broadcast(room);
    return { ok: true, roomCode: code, playerId: pid, isSpectator: joinMidGame };
  }

  leaveRoom(socket, explicit = false) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return;
    const { roomCode, playerId } = mapping;
    this.socketToRoom.delete(socket.id);
    socket.leave(`lt:${roomCode}`);

    const room = this.rooms.get(roomCode);
    if (!room) return;

    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;
    const player = room.players[idx];

    if (room.status === 'LOBBY') {
      room.players.splice(idx, 1);
      if (room.players.length === 0) {
        this._cleanupRoom(room);
        return;
      }
      if (room.hostId === playerId) room.hostId = room.players[0].id;
      this._broadcast(room);
    } else {
      player.connected = false;
      player.socketId = null;
      const anyConnected = room.players.some((p) => p.connected);
      if (!anyConnected) {
        this._clearTimers(room);
        if (explicit) {
          this._cleanupRoom(room);
          return;
        }
        room.emptyCleanupTimer = setTimeout(() => {
          if (!room.players.some((p) => p.connected)) this._cleanupRoom(room);
        }, 60000);
      } else if (room.hostId === playerId) {
        const nextHost = room.players.find((p) => p.connected);
        if (nextHost) room.hostId = nextHost.id;
      }
      this._broadcast(room);
    }
  }

  pickTicket(socket, { serial }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status === 'PLAYING') {
      return { ok: false, error: 'Chỉ chọn vé khi đang ở phòng chờ.' };
    }
    const player = room.players.find((p) => p.id === mapping.playerId);
    if (!player) return { ok: false };

    const targetSerial = Number(serial);
    const ticket = room.ticketPool.find((t) => t.serial === targetSerial);
    if (!ticket) return { ok: false, error: 'Không tìm thấy tờ vé này.' };

    const takenBy = room.players.find((p) => p.id !== player.id && p.ticketSerial === targetSerial);
    if (takenBy) {
      return { ok: false, error: `Tờ #${String(targetSerial).padStart(2, '0')} đã có ${takenBy.name} chọn rồi!` };
    }

    player.ticketSerial = ticket.serial;
    player.ticket = ticket;
    player.isReady = false;
    this._broadcast(room);
    return { ok: true, serial: ticket.serial };
  }

  rerollTicket(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status === 'PLAYING') {
      return { ok: false, error: 'Chỉ đổi vé khi đang ở phòng chọn vé.' };
    }
    const player = room.players.find((p) => p.id === mapping.playerId);
    if (!player) return { ok: false };

    const taken = new Set(room.players.filter((p) => p.id !== player.id).map((p) => p.ticketSerial));
    const freeList = room.ticketPool.filter((t) => !taken.has(t.serial) && t.serial !== player.ticketSerial);
    if (freeList.length === 0) return { ok: false, error: 'Không còn tờ vé trống khác.' };

    const picked = freeList[Math.floor(Math.random() * freeList.length)];
    player.ticketSerial = picked.serial;
    player.ticket = picked;
    player.isReady = false;
    this._broadcast(room);
    return { ok: true, serial: picked.serial };
  }

  toggleReady(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status === 'PLAYING') {
      return { ok: false, error: 'Chỉ bấm sẵn sàng ở phòng chờ.' };
    }
    const player = room.players.find((p) => p.id === mapping.playerId);
    if (!player) return { ok: false };
    player.isReady = !player.isReady;
    this._broadcast(room);
    return { ok: true, isReady: player.isReady };
  }

  startGame(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    this._clearTimers(room);

    room.roundNumber += 1;
    room.status = 'PLAYING';

    // Promote all spectators into active players; anyone not Ready gets a random free ticket from the pool!
    const takenSerials = new Set(
      room.players.filter((p) => p.isReady && !p.isSpectator).map((p) => p.ticketSerial)
    );
    for (const p of room.players) {
      p.isSpectator = false;
      if (!p.isReady) {
        const free = room.ticketPool.filter((t) => !takenSerials.has(t.serial));
        const chosen = free[Math.floor(Math.random() * free.length)] || room.ticketPool[0];
        p.ticketSerial = chosen.serial;
        p.ticket = chosen;
        takenSerials.add(chosen.serial);
        p.isReady = true;
      }
    }

    room.game = {
      bag: L.createDrawBag(),
      calledNumbers: [],
      currentNumber: null,
      callout: 'Chủ phòng bấm "Rút số" hoặc bật Tự động kêu để bắt đầu!',
      winner: null,
    };

    this._broadcast(room);
    if (room.autoDrawIntervalSec > 0) {
      this._startAutoTimer(room);
    }
    return { ok: true };
  }

  returnToLobby(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    this._clearTimers(room);
    room.status = 'LOBBY';
    room.game = null;
    room.ticketPool = this._createDeckPool();
    for (let i = 0; i < room.players.length; i++) {
      const p = room.players[i];
      p.isSpectator = false;
      p.isReady = false;
      p.ticketSerial = room.ticketPool[i].serial;
      p.ticket = room.ticketPool[i];
    }
    this._broadcast(room);
    return { ok: true };
  }

  setAutoDraw(socket, { intervalSec }) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    const sec = Number(intervalSec);
    room.autoDrawIntervalSec = [0, 3, 5].includes(sec) ? sec : 0;
    this._clearAutoTimer(room);
    if (room.status === 'PLAYING' && room.autoDrawIntervalSec > 0) {
      this._startAutoTimer(room);
    }
    this._broadcast(room);
    return { ok: true };
  }

  drawNumber(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván Lô Tô chưa bắt đầu.' };
    }
    return this._executeDraw(room);
  }

  claimKinh(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván chơi chưa diễn ra.' };
    }
    const player = room.players.find((p) => p.id === mapping.playerId);
    if (!player || player.isSpectator) {
      return { ok: false, error: 'Bạn đang ngồi xem, đợi ván sau vào dò vé nhé!' };
    }

    const check = L.evaluateTicket(player.ticket.grid, room.game.calledNumbers);
    if (!check.hasKinh) {
      return { ok: false, error: 'Chưa đủ 5 số trên cùng 1 hàng ngang (Kinh hụt rồi)!' };
    }

    this._clearAutoTimer(room);
    player.wins += 1;
    room.status = 'FINISHED';
    room.game.winner = {
      id: player.id,
      name: player.name,
      ticket: player.ticket,
      winningRows: check.winningRows,
    };
    room.game.callout = `🎉 KINH RỒI!!! ${player.name} đã chiến thắng (Hàng ${check.winningRows.map((r) => r + 1).join(', ')})!`;
    this._broadcast(room);
    return { ok: true };
  }

  _executeDraw(room) {
    const g = room.game;
    if (g.bag.length === 0) {
      this._clearAutoTimer(room);
      room.status = 'FINISHED';
      g.callout = 'Đã rút hết cả 90 số!';
      this._broadcast(room);
      return { ok: false, error: 'Đã rút hết 90 số!' };
    }
    const num = g.bag.pop();
    g.calledNumbers.push(num);
    g.currentNumber = num;
    g.callout = L.getCalloutText(num);
    this._broadcast(room);
    return { ok: true, number: num };
  }

  _startAutoTimer(room) {
    this._clearAutoTimer(room);
    if (!room.autoDrawIntervalSec || room.status !== 'PLAYING') return;
    room.autoTimer = setInterval(() => {
      if (room.status !== 'PLAYING' || !room.game) {
        this._clearAutoTimer(room);
        return;
      }
      this._executeDraw(room);
    }, room.autoDrawIntervalSec * 1000);
  }

  _clearAutoTimer(room) {
    if (room.autoTimer) {
      clearInterval(room.autoTimer);
      room.autoTimer = null;
    }
  }

  _broadcast(room) {
    for (const viewer of room.players) {
      if (!viewer.socketId) continue;
      const sock = this.io.sockets.sockets.get(viewer.socketId);
      if (!sock) continue;
      sock.emit('lt_state', this._serializeFor(room, viewer.id));
    }
  }

  _serializeFor(room, viewerId) {
    const g = room.game;
    const me = room.players.find((p) => p.id === viewerId);
    const called = g ? g.calledNumbers : [];
    const myEval = me ? L.evaluateTicket(me.ticket.grid, called) : { hasKinh: false, winningRows: [], waitingRows: [] };

    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      roundNumber: room.roundNumber,
      autoDrawIntervalSec: room.autoDrawIntervalSec,
      viewerId,
      isSpectator: Boolean(me?.isSpectator),
      myReady: Boolean(me?.isReady),
      myTicket: me ? me.ticket : null,
      myEval: me && !me.isSpectator ? myEval : { hasKinh: false, winningRows: [], waitingRows: [] },
      ticketDeck: room.ticketPool.map((t) => {
        const owner = room.players.find((p) => p.ticketSerial === t.serial);
        return {
          serial: t.serial,
          themeBg: t.theme.cell,
          themeAccent: t.theme.text,
          themeName: t.theme.name,
          ownerId: owner ? owner.id : null,
          ownerName: owner ? owner.name : null,
        };
      }),
      players: room.players.map((p) => {
        const ev = p.isSpectator
          ? { hasKinh: false, winningRows: [], waitingRows: [] }
          : L.evaluateTicket(p.ticket.grid, called);
        return {
          id: p.id,
          name: p.name,
          connected: p.connected,
          wins: p.wins,
          isReady: p.isReady,
          isSpectator: p.isSpectator,
          theme: p.ticket.theme.id,
          isWaitingKinh: ev.waitingRows.length > 0 && !ev.hasKinh,
          hasKinh: ev.hasKinh,
        };
      }),
      game: g
        ? {
            calledNumbers: g.calledNumbers,
            currentNumber: g.currentNumber,
            remainingCount: g.bag.length,
            callout: g.callout,
            winner: g.winner,
          }
        : null,
    };
  }

  _bind(socket, roomCode, playerId) {
    socket.join(`lt:${roomCode}`);
    this.socketToRoom.set(socket.id, { roomCode, playerId });
  }

  _getHostCtx(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== mapping.playerId) return { ok: false, error: 'Chỉ chủ phòng (Người Kêu Số) mới có quyền này.' };
    return { ok: true, room, playerId: mapping.playerId };
  }

  _clearTimers(room) {
    this._clearAutoTimer(room);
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

module.exports = { LotoRoomManager };
