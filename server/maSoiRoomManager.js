const MS = require('../engine/maSoiEngine');
const { generateRoomCode, sanitizeName } = require('./utils');

const BOT_NAMES = [
  'Bot Minh', 'Bot Lan', 'Bot Hùng', 'Bot Thảo', 'Bot Nam',
  'Bot Linh', 'Bot Quân', 'Bot Trang', 'Bot Khoa', 'Bot Nhi', 'Bot Bảo',
];

const DEFAULT_MS_SETTINGS = {
  nightSeconds: 25,
  discussSeconds: 45,
  voteSeconds: 25,
};

function sanitizeMsSettings(input = {}, base = DEFAULT_MS_SETTINGS) {
  const ns = Number(input.nightSeconds);
  const ds = Number(input.discussSeconds);
  const vs = Number(input.voteSeconds);
  return {
    nightSeconds: [20, 25, 35].includes(ns) ? ns : base.nightSeconds,
    discussSeconds: [30, 45, 60, 90].includes(ds) ? ds : base.discussSeconds,
    voteSeconds: [20, 25, 35].includes(vs) ? vs : base.voteSeconds,
  };
}

class MaSoiRoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map();
  }

  createRoom(socket, { name, playerId, settings = {} }) {
    const cleanName = sanitizeName(name);
    const code = generateRoomCode(this.rooms);
    const pid = playerId || `ms_${Math.random().toString(36).slice(2, 10)}`;

    const room = {
      code,
      hostId: pid,
      settings: sanitizeMsSettings(settings, DEFAULT_MS_SETTINGS),
      status: 'LOBBY', // LOBBY | ROLE_REVEAL | NIGHT | DAY_DISCUSS | DAY_VOTE | FINISHED
      dayNumber: 0,
      players: [
        {
          id: pid,
          socketId: socket.id,
          name: cleanName,
          isBot: false,
          connected: true,
          role: null,
          alive: true,
        },
      ],
      game: null,
      phaseTimer: null,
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
    if (!room) return { ok: false, error: 'Không tìm thấy phòng Ma Sói với mã này.' };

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

    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Ván Ma Sói đang diễn ra — hãy đợi ván mới nhé!' };
    }
    if (room.players.length >= 12) {
      return { ok: false, error: 'Phòng Ma Sói đã đủ tối đa 12 người.' };
    }

    const pid = playerId || `ms_${Math.random().toString(36).slice(2, 10)}`;
    room.players.push({
      id: pid,
      socketId: socket.id,
      name: cleanName,
      isBot: false,
      connected: true,
      role: null,
      alive: true,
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
    socket.leave(`ms:${roomCode}`);

    const room = this.rooms.get(roomCode);
    if (!room) return;

    const pIdx = room.players.findIndex((p) => p.id === playerId);
    if (pIdx === -1) return;
    const player = room.players[pIdx];

    if (room.status === 'LOBBY') {
      room.players.splice(pIdx, 1);
    } else {
      player.connected = false;
      player.socketId = null;
    }

    const firstHuman = room.players.find((p) => !p.isBot && p.connected);
    if (!firstHuman) {
      if (room.status === 'LOBBY' || explicit) {
        this._cleanupRoom(room);
        return;
      }
      this._clearTimers(room);
      room.emptyCleanupTimer = setTimeout(() => {
        if (!room.players.some((p) => !p.isBot && p.connected)) {
          this._cleanupRoom(room);
        }
      }, 60000);
    } else if (room.hostId === playerId) {
      room.hostId = firstHuman.id;
    }

    this._broadcast(room);
  }

  addBot(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ thêm Bot khi ở phòng chờ.' };
    if (room.players.length >= 12) return { ok: false, error: 'Phòng đã đủ 12 người.' };

    const usedNames = new Set(room.players.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot ${room.players.length + 1}`;
    room.players.push({
      id: `ms_bot_${Math.random().toString(36).slice(2, 7)}`,
      socketId: null,
      name: botName,
      isBot: true,
      connected: true,
      role: null,
      alive: true,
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
        sock.emit('ms_kicked', { message: 'Bạn đã được chủ phòng mời ra khỏi phòng.' });
        sock.leave(`ms:${room.code}`);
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
    room.settings = sanitizeMsSettings(payload.settings || payload, room.settings);
    this._broadcast(room);
    return { ok: true };
  }

  startGame(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 5) {
      return { ok: false, error: 'Ma Sói cần tối thiểu 5 người chơi (có thể bấm + Thêm Bot AI để đủ 5).' };
    }

    this._clearTimers(room);
    const pool = MS.getRolePool(room.players.length);
    room.players.forEach((p, idx) => {
      p.role = pool[idx];
      p.alive = true;
    });

    room.dayNumber = 0;
    room.status = 'ROLE_REVEAL';
    room.game = {
      phaseDeadline: Date.now() + 6000,
      phaseDurationMs: 6000,
      logs: ['🌙 Quản trò đã phát bài bí mật! Hãy xem vai trò của bạn trong 6 giây...'],
      // Night state
      wolfVotes: {},
      guardTarget: null,
      lastGuardTarget: null,
      seerTarget: null,
      seerHistory: [], // [{ day, targetId, targetName, isWolf }]
      witchHealUsed: false,
      witchPoisonUsed: false,
      witchHealChoice: false,
      witchPoisonTarget: null,
      hunterMark: null,
      // Day vote state
      dayVotes: {},
      // Result
      winnerTeam: null,
      winReason: '',
    };

    this._broadcast(room);
    room.phaseTimer = setTimeout(() => {
      if (room.status === 'ROLE_REVEAL') this._startNight(room);
    }, 6000);

    return { ok: true };
  }

  returnToLobby(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    this._clearTimers(room);
    room.status = 'LOBBY';
    room.game = null;
    room.players.forEach((p) => { p.role = null; p.alive = true; });
    this._broadcast(room);
    return { ok: true };
  }

  _startNight(room) {
    this._clearTimers(room);
    room.dayNumber += 1;
    room.status = 'NIGHT';
    const g = room.game;
    const ms = room.settings.nightSeconds * 1000;
    g.phaseDurationMs = ms;
    g.phaseDeadline = Date.now() + ms;
    g.wolfVotes = {};
    g.guardTarget = null;
    g.seerTarget = null;
    g.witchHealChoice = false;
    g.witchPoisonTarget = null;
    g.dayVotes = {};
    g.logs.unshift(`🌙 Đêm ${room.dayNumber} buông xuống... Cả làng đi ngủ!`);
    if (g.logs.length > 20) g.logs.length = 20;

    this._broadcast(room);

    // Schedule AI bots' night actions
    room.botTimer = setTimeout(() => {
      if (room.status !== 'NIGHT') return;
      this._runBotNightActions(room);
      this._broadcast(room);
      this._checkEarlyNightEnd(room);
    }, 2200);

    room.phaseTimer = setTimeout(() => {
      if (room.status === 'NIGHT') this._resolveNight(room);
    }, ms);
  }

  _runBotNightActions(room) {
    const g = room.game;
    const alive = room.players.filter((p) => p.alive);
    const nonWolves = alive.filter((p) => p.role !== 'WOLF');

    for (const p of alive) {
      if (!p.isBot) continue;
      if (p.role === 'WOLF' && nonWolves.length > 0) {
        const pick = nonWolves[MS.randInt(nonWolves.length)];
        g.wolfVotes[p.id] = pick.id;
      } else if (p.role === 'GUARD') {
        const opts = alive.filter((t) => t.id !== g.lastGuardTarget);
        if (opts.length > 0) g.guardTarget = opts[MS.randInt(opts.length)].id;
      } else if (p.role === 'SEER') {
        const opts = alive.filter((t) => t.id !== p.id);
        if (opts.length > 0) {
          const target = opts[MS.randInt(opts.length)];
          g.seerTarget = target.id;
          g.seerHistory.push({
            day: room.dayNumber,
            targetId: target.id,
            targetName: target.name,
            isWolf: target.role === 'WOLF',
          });
        }
      } else if (p.role === 'HUNTER') {
        const opts = alive.filter((t) => t.id !== p.id);
        if (opts.length > 0) g.hunterMark = opts[MS.randInt(opts.length)].id;
      } else if (p.role === 'WITCH') {
        if (!g.witchHealUsed && Math.random() < 0.55) {
          g.witchHealChoice = true;
        }
      }
    }
  }

  nightAction(socket, { action, targetId }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn không ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'NIGHT' || !room.game) {
      return { ok: false, error: 'Hiện không phải ban đêm.' };
    }
    const actor = room.players.find((p) => p.id === mapping.playerId);
    if (!actor || !actor.alive) return { ok: false, error: 'Bạn đã bị loại và không thể hành động.' };

    const g = room.game;
    const target = targetId ? room.players.find((p) => p.id === targetId && p.alive) : null;

    if (actor.role === 'WOLF' && action === 'WOLF_BITE') {
      if (!target) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
      if (target.role === 'WOLF') return { ok: false, error: 'Không thể cắn đồng đội Ma Sói!' };
      g.wolfVotes[actor.id] = target.id;
    } else if (actor.role === 'GUARD' && action === 'GUARD_PROTECT') {
      if (!target) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
      if (target.id === g.lastGuardTarget) {
        return { ok: false, error: 'Không thể bảo vệ cùng 1 người 2 đêm liên tiếp!' };
      }
      g.guardTarget = target.id;
    } else if (actor.role === 'SEER' && action === 'SEER_CHECK') {
      if (!target || target.id === actor.id) return { ok: false, error: 'Hãy chọn người khác để soi.' };
      if (g.seerTarget) return { ok: false, error: 'Đêm nay bạn đã soi rồi.' };
      g.seerTarget = target.id;
      g.seerHistory.unshift({
        day: room.dayNumber,
        targetId: target.id,
        targetName: target.name,
        isWolf: target.role === 'WOLF',
      });
    } else if (actor.role === 'WITCH' && action === 'WITCH_HEAL') {
      if (g.witchHealUsed) return { ok: false, error: 'Bạn đã dùng hết Bình Cứu.' };
      g.witchHealChoice = !g.witchHealChoice;
    } else if (actor.role === 'WITCH' && action === 'WITCH_POISON') {
      if (g.witchPoisonUsed) return { ok: false, error: 'Bạn đã dùng hết Bình Độc.' };
      if (!target || target.id === actor.id) return { ok: false, error: 'Chọn mục tiêu hợp lệ để đầu độc.' };
      g.witchPoisonTarget = g.witchPoisonTarget === target.id ? null : target.id;
    } else if (actor.role === 'HUNTER' && action === 'HUNTER_MARK') {
      if (!target || target.id === actor.id) return { ok: false, error: 'Chọn mục tiêu khác để ghim.' };
      g.hunterMark = target.id;
    } else {
      return { ok: false, error: 'Hành động không hợp lệ với vai trò của bạn.' };
    }

    this._broadcast(room);
    this._checkEarlyNightEnd(room);
    return { ok: true };
  }

  _checkEarlyNightEnd(room) {
    if (room.status !== 'NIGHT') return;
    const g = room.game;
    const alive = room.players.filter((p) => p.alive);
    const wolves = alive.filter((p) => p.role === 'WOLF');
    const guard = alive.find((p) => p.role === 'GUARD');
    const seer = alive.find((p) => p.role === 'SEER');
    const witch = alive.find((p) => p.role === 'WITCH');

    const wolvesDone = wolves.every((w) => Boolean(g.wolfVotes[w.id]));
    const guardDone = !guard || Boolean(g.guardTarget);
    const seerDone = !seer || Boolean(g.seerTarget);
    const witchDone = !witch || witch.isBot || (g.witchHealUsed && g.witchPoisonUsed);

    if (wolvesDone && guardDone && seerDone && witchDone) {
      this._clearTimers(room);
      room.phaseTimer = setTimeout(() => {
        if (room.status === 'NIGHT') this._resolveNight(room);
      }, 1500);
    }
  }

  _resolveNight(room) {
    this._clearTimers(room);
    const g = room.game;
    const deaths = new Set();

    // 1. Wolf bite target (majority among wolves)
    const { eliminatedId: bittenId } = MS.tallyVotes(g.wolfVotes);
    const savedByGuard = bittenId && bittenId === g.guardTarget;
    let savedByWitch = false;
    if (bittenId && !savedByGuard && g.witchHealChoice && !g.witchHealUsed) {
      savedByWitch = true;
      g.witchHealUsed = true;
    }
    if (bittenId && !savedByGuard && !savedByWitch) {
      deaths.add(bittenId);
    }

    // 2. Witch poison
    if (g.witchPoisonTarget && !g.witchPoisonUsed) {
      deaths.add(g.witchPoisonTarget);
      g.witchPoisonUsed = true;
    }

    g.lastGuardTarget = g.guardTarget || null;

    // 3. Apply deaths + Hunter chain shot
    const deadNames = [];
    for (const did of Array.from(deaths)) {
      const p = room.players.find((pl) => pl.id === did && pl.alive);
      if (p) {
        p.alive = false;
        deadNames.push(p.name);
        if (p.role === 'HUNTER' && g.hunterMark) {
          const mark = room.players.find((pl) => pl.id === g.hunterMark && pl.alive);
          if (mark) {
            mark.alive = false;
            deadNames.push(`${mark.name} (bị Thợ Săn bắn kéo theo 🏹)`);
          }
        }
      }
    }

    if (deadNames.length === 0) {
      g.logs.unshift(`☀️ Sáng ngày ${room.dayNumber}: Đêm qua bình yên, không ai bị loại!`);
    } else {
      g.logs.unshift(`☀️ Sáng ngày ${room.dayNumber}: ${deadNames.join(', ')} đã bị loại trong đêm!`);
    }

    const win = MS.checkWin(room.players);
    if (win.over) {
      this._finishGame(room, win);
      return;
    }

    this._startDayDiscuss(room);
  }

  _startDayDiscuss(room) {
    this._clearTimers(room);
    room.status = 'DAY_DISCUSS';
    const g = room.game;
    const ms = room.settings.discussSeconds * 1000;
    g.phaseDurationMs = ms;
    g.phaseDeadline = Date.now() + ms;
    this._broadcast(room);

    room.phaseTimer = setTimeout(() => {
      if (room.status === 'DAY_DISCUSS') this._startDayVote(room);
    }, ms);
  }

  skipToVote(socket) {
    const ctx = this._getHostCtx(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'DAY_DISCUSS') return { ok: false, error: 'Chỉ chuyển sang bỏ phiếu khi đang thảo luận.' };
    this._startDayVote(room);
    return { ok: true };
  }

  _startDayVote(room) {
    this._clearTimers(room);
    room.status = 'DAY_VOTE';
    const g = room.game;
    g.dayVotes = {};
    const ms = room.settings.voteSeconds * 1000;
    g.phaseDurationMs = ms;
    g.phaseDeadline = Date.now() + ms;
    g.logs.unshift(`⚖️ Bắt đầu bỏ phiếu treo cổ Ngày ${room.dayNumber}!`);
    this._broadcast(room);

    // Bots cast day votes
    room.botTimer = setTimeout(() => {
      if (room.status !== 'DAY_VOTE') return;
      const alive = room.players.filter((p) => p.alive);
      for (const p of alive) {
        if (!p.isBot) continue;
        const candidates = p.role === 'WOLF'
          ? alive.filter((t) => t.role !== 'WOLF')
          : alive.filter((t) => t.id !== p.id);
        if (candidates.length > 0) {
          g.dayVotes[p.id] = candidates[MS.randInt(candidates.length)].id;
        }
      }
      this._broadcast(room);
      this._checkEarlyVoteEnd(room);
    }, 1800);

    room.phaseTimer = setTimeout(() => {
      if (room.status === 'DAY_VOTE') this._resolveDayVote(room);
    }, ms);
  }

  dayVote(socket, { targetId }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn không ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'DAY_VOTE' || !room.game) {
      return { ok: false, error: 'Hiện không trong giờ bỏ phiếu.' };
    }
    const voter = room.players.find((p) => p.id === mapping.playerId);
    if (!voter || !voter.alive) return { ok: false, error: 'Người đã bị loại không thể bỏ phiếu.' };

    if (targetId === 'SKIP') {
      room.game.dayVotes[voter.id] = 'SKIP';
    } else {
      const target = room.players.find((p) => p.id === targetId && p.alive);
      if (!target) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
      room.game.dayVotes[voter.id] = target.id;
    }

    this._broadcast(room);
    this._checkEarlyVoteEnd(room);
    return { ok: true };
  }

  _checkEarlyVoteEnd(room) {
    if (room.status !== 'DAY_VOTE') return;
    const alive = room.players.filter((p) => p.alive);
    const allVoted = alive.every((p) => Boolean(room.game.dayVotes[p.id]));
    if (allVoted) {
      this._clearTimers(room);
      room.phaseTimer = setTimeout(() => {
        if (room.status === 'DAY_VOTE') this._resolveDayVote(room);
      }, 1200);
    }
  }

  _resolveDayVote(room) {
    this._clearTimers(room);
    const g = room.game;
    const { eliminatedId, isTie } = MS.tallyVotes(g.dayVotes);

    if (!eliminatedId) {
      g.logs.unshift(isTie
        ? `⚖️ Phiếu bầu hòa nhau — Không ai bị treo cổ ngày ${room.dayNumber}!`
        : `⚖️ Không ai bị treo cổ ngày ${room.dayNumber}.`
      );
    } else {
      const victim = room.players.find((p) => p.id === eliminatedId && p.alive);
      if (victim) {
        victim.alive = false;
        g.logs.unshift(`⚖️ Dân làng đã treo cổ ${victim.name}!`);
        if (victim.role === 'HUNTER' && g.hunterMark) {
          const mark = room.players.find((p) => p.id === g.hunterMark && p.alive);
          if (mark) {
            mark.alive = false;
            g.logs.unshift(`🏹 Thợ Săn ${victim.name} nổ súng kéo theo ${mark.name}!`);
          }
        }
      }
    }

    const win = MS.checkWin(room.players);
    if (win.over) {
      this._finishGame(room, win);
      return;
    }

    this._startNight(room);
  }

  _finishGame(room, win) {
    this._clearTimers(room);
    room.status = 'FINISHED';
    room.game.winnerTeam = win.winnerTeam;
    room.game.winReason = win.reason;
    room.game.phaseDeadline = null;
    room.game.logs.unshift(win.reason);
    this._broadcast(room);
  }

  _clearTimers(room) {
    if (room.phaseTimer) { clearTimeout(room.phaseTimer); room.phaseTimer = null; }
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
  }

  _cleanupRoom(room) {
    this._clearTimers(room);
    if (room.emptyCleanupTimer) { clearTimeout(room.emptyCleanupTimer); room.emptyCleanupTimer = null; }
    this.rooms.delete(room.code);
  }

  _bind(socket, roomCode, playerId) {
    const prev = this.socketToRoom.get(socket.id);
    if (prev && prev.roomCode !== roomCode) this.leaveRoom(socket, true);
    this.socketToRoom.set(socket.id, { roomCode, playerId });
    socket.join(`ms:${roomCode}`);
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
    const viewer = room.players.find((p) => p.id === viewerId);
    const g = room.game;
    const revealAll = room.status === 'FINISHED';
    const isViewerWolf = viewer && viewer.role === 'WOLF';

    const voteCounts = g && room.status === 'DAY_VOTE' ? MS.tallyVotes(g.dayVotes).counts : {};

    return {
      code: room.code,
      hostId: room.hostId,
      viewerId,
      status: room.status,
      dayNumber: room.dayNumber,
      settings: room.settings,
      myRole: viewer?.role || null,
      myAlive: Boolean(viewer?.alive),
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        connected: p.connected,
        alive: p.alive,
        // Reveal role ONLY to self, fellow wolves (if wolf), or when game is FINISHED
        role: revealAll || p.id === viewerId || (isViewerWolf && p.role === 'WOLF') ? p.role : null,
        votesReceived: voteCounts[p.id] || 0,
      })),
      game: g
        ? {
            phaseDeadline: g.phaseDeadline,
            phaseDurationMs: g.phaseDurationMs,
            logs: g.logs,
            myVote: g.dayVotes[viewerId] || null,
            // Private night info per role
            wolfTarget: isViewerWolf ? g.wolfVotes[viewerId] || null : null,
            wolfVotes: isViewerWolf ? g.wolfVotes : null,
            guardTarget: viewer?.role === 'GUARD' ? g.guardTarget : null,
            lastGuardTarget: viewer?.role === 'GUARD' ? g.lastGuardTarget : null,
            seerTarget: viewer?.role === 'SEER' ? g.seerTarget : null,
            seerHistory: viewer?.role === 'SEER' ? g.seerHistory : [],
            witchHealUsed: viewer?.role === 'WITCH' ? g.witchHealUsed : null,
            witchPoisonUsed: viewer?.role === 'WITCH' ? g.witchPoisonUsed : null,
            witchHealChoice: viewer?.role === 'WITCH' ? g.witchHealChoice : false,
            witchPoisonTarget: viewer?.role === 'WITCH' ? g.witchPoisonTarget : null,
            hunterMark: viewer?.role === 'HUNTER' ? g.hunterMark : null,
            winnerTeam: g.winnerTeam,
            winReason: g.winReason,
          }
        : null,
    };
  }

  _broadcast(room) {
    for (const p of room.players) {
      if (p.socketId) {
        const sock = this.io.sockets.sockets.get(p.socketId);
        if (sock) sock.emit('ms_state', this._buildStateFor(room, p.id));
      }
    }
  }
}

module.exports = { MaSoiRoomManager };
