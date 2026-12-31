const crypto = require('node:crypto');
const E = require('../engine/tienLenEngine');

const TURN_TIMEOUT_MS = 25000;
const BOT_NAMES = ['Bot Hùng', 'Bot Lan', 'Bot Minh', 'Bot Thảo'];

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const code = String(crypto.randomInt(10000, 100000)); // 5-digit numeric code (10000..99999)
    if (!existingRooms.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

const ALLOWED_THROW_ITEMS = new Set(['bomb', 'egg', 'tomato', 'slipper', 'rose', 'beer']);

const DEFAULT_SETTINGS = {
  mode: 'NAM', // 'NAM' (Miền Nam) | 'BAC' (Theo nước / Miền Bắc)
  endMode: 'RANKING', // 'RANKING' (Nhất-Nhì-Ba-Bét) | 'WINNER_TAKES_ALL' (Nhất ăn tất - Đếm lá)
  turnSeconds: 25, // 15 | 25 | 40
  enableInstantWin: true,
  enableCong: true,
  enableThoi: false,
};

function sanitizeSettings(input = {}, base = DEFAULT_SETTINGS) {
  const mode = input.mode === 'BAC' ? 'BAC' : input.mode === 'NAM' ? 'NAM' : base.mode;
  const endMode =
    input.endMode === 'WINNER_TAKES_ALL'
      ? 'WINNER_TAKES_ALL'
      : input.endMode === 'RANKING'
        ? 'RANKING'
        : base.endMode;
  const ts = Number(input.turnSeconds);
  const turnSeconds = [15, 25, 40].includes(ts) ? ts : base.turnSeconds;
  const enableInstantWin =
    typeof input.enableInstantWin === 'boolean' ? input.enableInstantWin : base.enableInstantWin;
  const enableCong =
    typeof input.enableCong === 'boolean' ? input.enableCong : base.enableCong;
  const enableThoi =
    typeof input.enableThoi === 'boolean' ? input.enableThoi : base.enableThoi;
  return { mode, endMode, turnSeconds, enableInstantWin, enableCong, enableThoi };
}

class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map(); // socketId -> { roomCode, playerId }
    this.lastThrowAt = new Map(); // playerId -> timestamp
  }

  createRoom(socket, { name, playerId, bet = 1000, settings = {} }) {
    const cleanName = (name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';
    const code = generateRoomCode(this.rooms);
    const pid = playerId || `p_${Math.random().toString(36).slice(2, 10)}`;

    const room = {
      code,
      hostId: pid,
      bet: Number(bet) || 1000,
      settings: sanitizeSettings(settings, DEFAULT_SETTINGS),
      status: 'LOBBY', // LOBBY | PLAYING | ROUND_OVER
      roundNumber: 0,
      lastWinnerId: null,
      players: [
        this._makePlayer({ id: pid, socketId: socket.id, name: cleanName, isBot: false }),
      ],
      game: null,
      chat: [],
      turnTimer: null,
      botTimer: null,
      emptyCleanupTimer: null,
    };

    this.rooms.set(code, room);
    this._bindSocket(socket, code, pid);
    this._broadcastRoom(room);
    return { ok: true, roomCode: code, playerId: pid };
  }

  joinRoom(socket, { roomCode, name, playerId }) {
    const code = (roomCode || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Không tìm thấy phòng với mã này.' };

    const cleanName = (name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';

    // Check reconnect by playerId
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
        this._bindSocket(socket, code, existing.id);
        this._broadcastRoom(room);
        if (room.status === 'PLAYING' && !room.turnTimer && !room.botTimer) {
          this._scheduleTurn(room);
        }
        return { ok: true, roomCode: code, playerId: existing.id, reconnected: true };
      }
    }

    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Phòng đang trong ván bài, vui lòng đợi ván sau.' };
    }
    if (room.players.length >= 4) {
      return { ok: false, error: 'Phòng đã đủ 4 người chơi.' };
    }

    const pid = playerId || `p_${Math.random().toString(36).slice(2, 10)}`;
    room.players.push(
      this._makePlayer({ id: pid, socketId: socket.id, name: cleanName, isBot: false })
    );
    this._bindSocket(socket, code, pid);
    this._addSystemChat(room, `${cleanName} đã vào phòng.`);
    this._broadcastRoom(room);
    return { ok: true, roomCode: code, playerId: pid };
  }

  leaveRoom(socket, explicit = false) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return;
    const { roomCode, playerId } = mapping;
    this.socketToRoom.delete(socket.id);
    socket.leave(roomCode);

    const room = this.rooms.get(roomCode);
    if (!room) return;

    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;
    const player = room.players[idx];

    if (room.status === 'LOBBY') {
      room.players.splice(idx, 1);
      this._addSystemChat(room, `${player.name} đã rời phòng.`);
      const firstHuman = room.players.find((p) => !p.isBot);
      if (!firstHuman) {
        this._cleanupRoom(room);
        return;
      }
      if (room.hostId === playerId) {
        room.hostId = firstHuman.id;
      }
      this._broadcastRoom(room);
    } else {
      player.connected = false;
      player.socketId = null;
      this._addSystemChat(
        room,
        explicit
          ? `${player.name} đã rời bàn.`
          : `${player.name} tạm mất kết nối (có thể vào lại trong 60s).`
      );
      const anyConnectedHuman = room.players.some((p) => !p.isBot && p.connected);
      if (!anyConnectedHuman) {
        this._clearTimers(room);
        if (explicit) {
          // Last human explicitly clicked "Thoát" -> close room immediately
          this._cleanupRoom(room);
          return;
        }
        // Grace period 60s for accidental refresh/network drop, then auto-close room
        room.emptyCleanupTimer = setTimeout(() => {
          const stillEmpty = !room.players.some((p) => !p.isBot && p.connected);
          if (stillEmpty) this._cleanupRoom(room);
        }, 60000);
      }
      this._broadcastRoom(room);
    }
  }

  addBot(socket) {
    const ctx = this._getHostContext(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ thêm Bot khi đang ở phòng chờ.' };
    if (room.players.length >= 4) return { ok: false, error: 'Phòng đã đủ 4 người.' };

    const usedNames = new Set(room.players.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot ${room.players.length + 1}`;
    const botId = `bot_${Math.random().toString(36).slice(2, 8)}`;
    room.players.push(this._makePlayer({ id: botId, socketId: null, name: botName, isBot: true }));
    this._addSystemChat(room, `Đã thêm ${botName} vào bàn.`);
    this._broadcastRoom(room);
    return { ok: true };
  }

  removePlayer(socket, { targetId }) {
    const ctx = this._getHostContext(socket);
    if (!ctx.ok) return ctx;
    const { room, playerId } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Không thể đuổi người khi đang chơi.' };
    if (targetId === playerId) return { ok: false, error: 'Không thể tự đuổi chính mình.' };

    const idx = room.players.findIndex((p) => p.id === targetId);
    if (idx === -1) return { ok: false, error: 'Không tìm thấy người chơi.' };
    const [removed] = room.players.splice(idx, 1);

    if (removed.socketId) {
      const targetSocket = this.io.sockets.sockets.get(removed.socketId);
      if (targetSocket) {
        targetSocket.emit('kicked', { message: 'Bạn đã được chủ phòng mời ra khỏi bàn.' });
        targetSocket.leave(room.code);
      }
      this.socketToRoom.delete(removed.socketId);
    }
    this._addSystemChat(room, `${removed.name} đã rời khỏi bàn.`);
    this._broadcastRoom(room);
    return { ok: true };
  }

  updateSettings(socket, payload = {}) {
    const ctx = this._getHostContext(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.status !== 'LOBBY') return { ok: false, error: 'Chỉ đổi cài đặt khi ở phòng chờ.' };
    if (payload.bet !== undefined) {
      const parsedBet = Number(payload.bet);
      if (![100, 500, 1000, 2000, 5000, 10000].includes(parsedBet)) {
        return { ok: false, error: 'Mức cược không hợp lệ.' };
      }
      room.bet = parsedBet;
    }
    room.settings = sanitizeSettings(payload.settings || payload, room.settings);
    this._broadcastRoom(room);
    return { ok: true };
  }

  sendChat(socket, { text, emote }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false };
    const room = this.rooms.get(mapping.roomCode);
    if (!room) return { ok: false };
    const player = room.players.find((p) => p.id === mapping.playerId);
    if (!player) return { ok: false };

    if (emote) {
      this.io.to(room.code).emit('player_emote', {
        playerId: player.id,
        name: player.name,
        emote: String(emote).slice(0, 8),
      });
      return { ok: true };
    }

    const clean = String(text || '').trim().slice(0, 140);
    if (!clean) return { ok: false };
    const msg = {
      id: Date.now() + Math.random(),
      playerId: player.id,
      name: player.name,
      text: clean,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };
    room.chat.push(msg);
    if (room.chat.length > 40) room.chat.shift();
    this.io.to(room.code).emit('chat_message', msg);
    return { ok: true };
  }

  throwItem(socket, { targetId, item }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (!ALLOWED_THROW_ITEMS.has(item)) return { ok: false, error: 'Vật phẩm không hợp lệ.' };

    const sender = room.players.find((p) => p.id === mapping.playerId);
    const target = room.players.find((p) => p.id === targetId);
    if (!sender || !target || sender.id === target.id) {
      return { ok: false, error: 'Người nhận không hợp lệ.' };
    }

    const now = Date.now();
    const prev = this.lastThrowAt.get(sender.id) || 0;
    if (now - prev < 1100) {
      return { ok: false, error: 'Ném từ từ thôi bạn ơi!' };
    }
    this.lastThrowAt.set(sender.id, now);

    this.io.to(room.code).emit('item_thrown', {
      fromId: sender.id,
      fromName: sender.name,
      targetId: target.id,
      targetName: target.name,
      item,
    });
    return { ok: true };
  }

  startGame(socket) {
    const ctx = this._getHostContext(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    if (room.players.length < 2) {
      return { ok: false, error: 'Cần ít nhất 2 người chơi (hoặc thêm Bot) để bắt đầu.' };
    }
    this._startNewRound(room);
    return { ok: true };
  }

  returnToLobby(socket) {
    const ctx = this._getHostContext(socket);
    if (!ctx.ok) return ctx;
    const { room } = ctx;
    this._clearTimers(room);
    room.status = 'LOBBY';
    room.game = null;
    this._broadcastRoom(room);
    return { ok: true };
  }

  _startNewRound(room) {
    this._clearTimers(room);
    room.roundNumber += 1;
    room.status = 'PLAYING';

    const deck = E.shuffleDeck(E.createDeck());
    const dealt = E.dealHands(deck, room.players.length, 13);
    const hands = {};
    const cardsPlayedCount = {};
    for (let i = 0; i < room.players.length; i++) {
      const p = room.players[i];
      hands[p.id] = dealt[i];
      cardsPlayedCount[p.id] = 0;
    }

    const isFirstGame = room.roundNumber === 1;
    const turnMs = room.settings.turnSeconds * 1000;

    // 1. Check Tới Trắng across all players (if enabled in room settings)
    if (room.settings.enableInstantWin) {
      let bestInstant = null;
      for (const p of room.players) {
        const iw = E.checkInstantWin(hands[p.id], isFirstGame);
        if (iw) {
          if (!bestInstant || iw.priority > bestInstant.iw.priority) {
            bestInstant = { player: p, iw };
          }
        }
      }
      if (bestInstant) {
        this._finishByInstantWin(room, hands, bestInstant.player, bestInstant.iw);
        return;
      }
    }

    // 2. Determine who goes first
    let firstPlayerId = null;
    let mustContainCardId = null;

    if (isFirstGame || !room.lastWinnerId || !room.players.some((p) => p.id === room.lastWinnerId)) {
      // Find lowest card across all hands (3♠ in 4-player game)
      let lowestPower = Infinity;
      let lowestCardId = null;
      for (const p of room.players) {
        const c = hands[p.id][0];
        if (c.power < lowestPower) {
          lowestPower = c.power;
          firstPlayerId = p.id;
          lowestCardId = c.id;
        }
      }
      if (isFirstGame) {
        mustContainCardId = lowestCardId;
      }
    } else {
      firstPlayerId = room.lastWinnerId;
    }

    room.game = {
      hands,
      cardsPlayedCount,
      turnPlayerId: firstPlayerId,
      mustContainCardId, // enforced only on the very first play of game 1
      tableCombo: null,
      tablePlayerId: null,
      tableHistory: [], // recent plays in current trick for visual stack
      passedIds: [],
      finishOrder: [], // ordered playerIds who emptied their hand
      congIds: [], // playerIds knocked out by Cóng
      thoiTwoIds: [], // in BAC mode: players trapped with only 2(s) left
      huongSaiNextId: null, // if tablePlayerId just finished, who gets lead if everyone passes
      pendingChop: null, // { victimId, chopperId, totalUnits, labels: [] }
      chopLedger: [], // settled chops during the round: { fromId, toId, amount, label }
      turnDeadline: Date.now() + turnMs,
      lastEvent: {
        type: 'ROUND_START',
        text: mustContainCardId
          ? `Ván ${room.roundNumber} bắt đầu! Ai có ${this._cardText(mustContainCardId)} đánh trước.`
          : `Ván ${room.roundNumber} bắt đầu! ${this._playerName(room, firstPlayerId)} đi trước.`,
      },
      summary: null,
    };

    this._broadcastRoom(room);
    this._scheduleTurn(room);
  }

  playCards(socket, { cardIds }) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván bài chưa diễn ra.' };
    }
    return this._executePlay(room, mapping.playerId, cardIds);
  }

  passTurn(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room || room.status !== 'PLAYING' || !room.game) {
      return { ok: false, error: 'Ván bài chưa diễn ra.' };
    }
    return this._executePass(room, mapping.playerId);
  }

  _executePlay(room, playerId, cardIds) {
    const g = room.game;
    if (!Array.isArray(cardIds) || cardIds.length === 0) {
      return { ok: false, error: 'Hãy chọn ít nhất 1 lá bài.' };
    }
    if (!this._isActivePlayer(g, playerId)) {
      return { ok: false, error: 'Bạn đã hết bài hoặc đã bị Cóng.' };
    }

    const hand = g.hands[playerId];
    const selectedCards = [];
    const seen = new Set();
    for (const id of cardIds) {
      if (seen.has(id)) return { ok: false, error: 'Lá bài bị trùng.' };
      const found = hand.find((c) => c.id === id);
      if (!found) return { ok: false, error: 'Bạn không có lá bài này trên tay.' };
      seen.add(id);
      selectedCards.push(found);
    }

    const mode = room.settings.mode;
    const combo = E.detectCombo(selectedCards, { mode });
    if (!combo) {
      return {
        ok: false,
        error:
          mode === 'BAC'
            ? 'Theo nước: Đôi phải cùng màu, Sảnh phải đồng chất!'
            : 'Tổ hợp bài không hợp lệ.',
      };
    }

    // In Theo nước (BAC), playing 2 as your final card(s) emptying the hand is forbidden
    if (mode === 'BAC' && hand.length === selectedCards.length && selectedCards.some((c) => c.rank === 12)) {
      return { ok: false, error: 'Luật Theo nước: Không được đánh lá 2 cuối cùng!' };
    }

    const isPlayersTurn = g.turnPlayerId === playerId;
    const isPassed = g.passedIds.includes(playerId);

    // Check out-of-turn 4 đôi thông jump-in
    const isJumpInFourPairs =
      !isPlayersTurn &&
      g.tableCombo !== null &&
      g.tablePlayerId !== playerId &&
      E.isFourPairSeq(combo);

    if (!isPlayersTurn && !isJumpInFourPairs) {
      return { ok: false, error: 'Chưa tới lượt của bạn.' };
    }

    // Enforce mustContainCardId (e.g. 3♠ on first play of game 1)
    if (g.mustContainCardId && !selectedCards.some((c) => c.id === g.mustContainCardId)) {
      return {
        ok: false,
        error: `Lượt đầu tiên phải đánh bộ có chứa ${this._cardText(g.mustContainCardId)}.`,
      };
    }

    const beatCheck = E.canBeat(combo, g.tableCombo, {
      isPassedInRound: isPassed || isJumpInFourPairs,
      mode,
    });
    if (!beatCheck.valid) {
      return { ok: false, error: beatCheck.reason || 'Không thể chặt bài trên bàn.' };
    }

    // --- Commit the play ---
    this._clearTimers(room);
    const prevTablePlayerId = g.tablePlayerId;
    const prevTableCombo = g.tableCombo;

    // Remove played cards from hand
    g.hands[playerId] = hand.filter((c) => !seen.has(c.id));
    g.cardsPlayedCount[playerId] += selectedCards.length;
    g.mustContainCardId = null;

    // If player jumped in with 4 đôi thông, remove them from passedIds so trick continues normally from them
    if (isPassed) {
      g.passedIds = g.passedIds.filter((id) => id !== playerId);
    }

    // Handle Chặt / Chặt chồng tracking
    let eventBanner = null;
    if (beatCheck.isChop && prevTablePlayerId && prevTablePlayerId !== playerId) {
      if (g.pendingChop && g.pendingChop.chopperId === prevTablePlayerId) {
        // Chặt chồng! Previous chopper becomes the victim and absorbs accumulated penalty
        g.pendingChop = {
          victimId: prevTablePlayerId,
          chopperId: playerId,
          totalUnits: g.pendingChop.totalUnits + beatCheck.chopValue,
          label: `Chặt chồng (${combo.label} đè ${prevTableCombo.label})`,
        };
        eventBanner = {
          type: 'CHOP',
          text: `🔥 CHẶT CHỒNG! ${this._playerName(room, playerId)} dùng ${combo.label} đè ${this._playerName(room, prevTablePlayerId)} (${g.pendingChop.totalUnits}x)!`,
        };
      } else {
        // Fresh chop
        g.pendingChop = {
          victimId: prevTablePlayerId,
          chopperId: playerId,
          totalUnits: beatCheck.chopValue,
          label: `${combo.label} chặt ${prevTableCombo.label}`,
        };
        eventBanner = {
          type: 'CHOP',
          text: `⚡ CHẶT! ${this._playerName(room, playerId)} dùng ${combo.label} chặt ${prevTableCombo.label} của ${this._playerName(room, prevTablePlayerId)} (${beatCheck.chopValue}x)!`,
        };
      }
    }

    g.tableCombo = combo;
    g.tablePlayerId = playerId;
    g.tableHistory.push({
      playerId,
      playerName: this._playerName(room, playerId),
      combo,
    });
    if (g.tableHistory.length > 6) g.tableHistory.shift();

    // Check if player just emptied their hand!
    const playerFinished = g.hands[playerId].length === 0;
    if (playerFinished) {
      g.finishOrder.push(playerId);
      const rankPos = g.finishOrder.length;
      const rankNames = ['NHẤT', 'NHÌ', 'BA'];
      if (!eventBanner) {
        eventBanner = {
          type: 'FINISH',
          text: `🏆 ${this._playerName(room, playerId)} đã về ${rankNames[rankPos - 1] || rankPos}!`,
        };
      }

      // If this is the 1st finisher (NHẤT), check for Cóng (if enableCong)
      if (rankPos === 1 && room.settings.enableCong) {
        const congList = [];
        for (const p of room.players) {
          if (p.id !== playerId && g.cardsPlayedCount[p.id] === 0 && g.hands[p.id].length > 0) {
            g.congIds.push(p.id);
            congList.push(this._playerName(room, p.id));
          }
        }
        if (congList.length > 0) {
          eventBanner = {
            type: 'CONG',
            text: `💀 ${this._playerName(room, playerId)} về NHẤT! ${congList.join(', ')} bị CÓNG (cháy bài)!`,
          };
        }
      }

      // WINNER_TAKES_ALL (Nhất ăn tất - Đếm lá): end immediately when 1st player finishes!
      if (room.settings.endMode === 'WINNER_TAKES_ALL' && rankPos === 1) {
        g.lastEvent = eventBanner;
        this._settlePendingChop(room);
        this._finishRoundWinnerTakesAll(room);
        return { ok: true };
      }

      // Check if <= 1 active players remain -> end round!
      const remainingActive = this._getActivePlayerIds(room);
      if (remainingActive.length <= 1) {
        this._settlePendingChop(room);
        this._finishRound(room);
        return { ok: true };
      }

      // Otherwise, mark who gets Hưởng sái if everyone else passes on this finishing play
      g.huongSaiNextId = this._findNextActivePlayer(room, playerId, false);
    } else {
      g.huongSaiNextId = null;
    }

    g.lastEvent = eventBanner || {
      type: 'PLAY',
      text: `${this._playerName(room, playerId)} đánh ${combo.label}`,
    };

    // Determine next turn player
    const nextTurnId = this._findNextActivePlayer(room, playerId, true);
    if (!nextTurnId || nextTurnId === playerId) {
      // No other unpassed active player can respond -> trick immediately ends!
      this._endTrick(room);
      return { ok: true };
    }

    g.turnPlayerId = nextTurnId;
    g.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;
    this._broadcastRoom(room);
    this._scheduleTurn(room);
    return { ok: true };
  }

  _executePass(room, playerId) {
    const g = room.game;
    if (g.turnPlayerId !== playerId) {
      return { ok: false, error: 'Chưa tới lượt của bạn.' };
    }
    if (!g.tableCombo) {
      return { ok: false, error: 'Bạn đang cầm cái, không thể bỏ lượt.' };
    }

    this._clearTimers(room);
    if (!g.passedIds.includes(playerId)) {
      g.passedIds.push(playerId);
    }

    g.lastEvent = {
      type: 'PASS',
      text: `${this._playerName(room, playerId)} bỏ lượt.`,
    };

    // Check who is still unpassed and active
    const unpassedActive = this._getActivePlayerIds(room).filter((id) => !g.passedIds.includes(id));

    // Case A: Table owner is still active, and they are the only unpassed active player left -> they win the trick
    if (
      this._isActivePlayer(g, g.tablePlayerId) &&
      unpassedActive.length === 1 &&
      unpassedActive[0] === g.tablePlayerId
    ) {
      this._endTrick(room);
      return { ok: true };
    }

    // Case B: Table owner already finished their hand, and all remaining active players passed -> Hưởng sái!
    if (!this._isActivePlayer(g, g.tablePlayerId) && unpassedActive.length === 0) {
      this._endTrick(room);
      return { ok: true };
    }

    // Otherwise advance to next unpassed active player
    const nextTurnId = this._findNextActivePlayer(room, playerId, true);
    if (!nextTurnId) {
      this._endTrick(room);
      return { ok: true };
    }

    g.turnPlayerId = nextTurnId;
    g.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;
    this._broadcastRoom(room);
    this._scheduleTurn(room);
    return { ok: true };
  }

  _endTrick(room) {
    const g = room.game;
    this._settlePendingChop(room);

    let nextLeadId = null;
    let isHuongSai = false;

    if (this._isActivePlayer(g, g.tablePlayerId)) {
      nextLeadId = g.tablePlayerId;
    } else if (g.huongSaiNextId && this._isActivePlayer(g, g.huongSaiNextId)) {
      nextLeadId = g.huongSaiNextId;
      isHuongSai = true;
    } else {
      const active = this._getActivePlayerIds(room);
      nextLeadId = active[0] || null;
      isHuongSai = true;
    }

    // BAC mode deadlock prevention: if nextLeadId ONLY has 2(s) remaining, they are trapped with Thối 2!
    if (
      room.settings.mode === 'BAC' &&
      nextLeadId &&
      g.hands[nextLeadId] &&
      g.hands[nextLeadId].length > 0 &&
      g.hands[nextLeadId].every((c) => c.rank === 12)
    ) {
      g.thoiTwoIds.push(nextLeadId);
      const remaining = this._getActivePlayerIds(room);
      if (remaining.length <= 1) {
        if (remaining.length === 1 && !g.finishOrder.includes(remaining[0])) {
          // If nobody finished yet (e.g. 2-player game where opponent trapped with 2), remaining active wins!
          if (g.finishOrder.length === 0) g.finishOrder.push(remaining[0]);
        }
        this._finishRound(room);
        return;
      }
      const trappedName = this._playerName(room, nextLeadId);
      nextLeadId = this._findNextActivePlayer(room, nextLeadId, false);
      g.lastEvent = {
        type: 'CONG',
        text: `💀 ${trappedName} chỉ còn lá 2 (Thối 2)! ${this._playerName(room, nextLeadId)} mở vòng mới.`,
      };
    }

    g.tableCombo = null;
    g.tablePlayerId = null;
    g.tableHistory = [];
    g.passedIds = [];
    g.huongSaiNextId = null;
    g.turnPlayerId = nextLeadId;
    g.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;

    if (isHuongSai && nextLeadId) {
      g.lastEvent = {
        type: 'HUONG_SAI',
        text: `✨ HƯỞNG SÁI! ${this._playerName(room, nextLeadId)} được mở vòng mới.`,
      };
    } else if (nextLeadId) {
      g.lastEvent = {
        type: 'NEW_ROUND',
        text: `${this._playerName(room, nextLeadId)} giành cái, mở vòng mới.`,
      };
    }

    this._broadcastRoom(room);
    this._scheduleTurn(room);
  }

  _settlePendingChop(room) {
    const g = room.game;
    if (!g.pendingChop) return;
    const { victimId, chopperId, totalUnits, label } = g.pendingChop;
    const amount = totalUnits * room.bet;
    const victim = room.players.find((p) => p.id === victimId);
    const chopper = room.players.find((p) => p.id === chopperId);
    if (victim && chopper) {
      victim.chips -= amount;
      chopper.chips += amount;
      g.chopLedger.push({
        fromId: victimId,
        fromName: victim.name,
        toId: chopperId,
        toName: chopper.name,
        units: totalUnits,
        amount,
        label,
      });
    }
    g.pendingChop = null;
  }

  _finishByInstantWin(room, hands, winner, iw) {
    const perLoser = 3 * room.bet;
    const results = [];
    let totalWin = 0;

    for (const p of room.players) {
      if (p.id === winner.id) continue;
      p.chips -= perLoser;
      totalWin += perLoser;
      results.push({
        playerId: p.id,
        name: p.name,
        rankLabel: 'Thua trắng',
        delta: -perLoser,
        notes: [`Bị ${winner.name} Tới Trắng (-3x)`],
        remainingCards: hands[p.id],
      });
    }

    winner.chips += totalWin;
    results.unshift({
      playerId: winner.id,
      name: winner.name,
      rankLabel: `TỚI TRẮNG — ${iw.label}`,
      delta: totalWin,
      notes: [`Thắng Tới Trắng (+${3 * (room.players.length - 1)}x)`],
      remainingCards: hands[winner.id],
    });

    room.lastWinnerId = winner.id;
    room.status = 'ROUND_OVER';
    room.game = {
      hands,
      tableCombo: null,
      tableHistory: [],
      passedIds: [],
      finishOrder: [winner.id],
      congIds: [],
      turnPlayerId: null,
      lastEvent: {
        type: 'INSTANT_WIN',
        text: `👑 TỚI TRẮNG! ${winner.name} thắng ngay với ${iw.label}!`,
      },
      summary: {
        isInstantWin: true,
        instantWinLabel: iw.label,
        winnerName: winner.name,
        results,
        chopLedger: [],
      },
    };

    this._broadcastRoom(room);
  }

  _finishRound(room) {
    this._clearTimers(room);
    const g = room.game;
    const remainingActive = this._getActivePlayerIds(room);
    const betPlayerId = remainingActive[0] || null; // last player standing = Bét

    const winnerId = g.finishOrder[0];
    room.lastWinnerId = winnerId;

    const deltas = {};
    const notes = {};
    const rankLabels = {};
    for (const p of room.players) {
      deltas[p.id] = 0;
      notes[p.id] = [];
      rankLabels[p.id] = '';
    }

    // Track chops already paid during the round for display
    const chopDelta = {};
    for (const p of room.players) chopDelta[p.id] = 0;
    for (const ch of g.chopLedger) {
      chopDelta[ch.fromId] -= ch.amount;
      chopDelta[ch.toId] += ch.amount;
      notes[ch.toId].push(`+${ch.amount.toLocaleString()} (${ch.label})`);
      notes[ch.fromId].push(`-${ch.amount.toLocaleString()} (Bị ${ch.label})`);
    }

    // Non-Cóng rank ordering: finishOrder + [betPlayerId]
    const nonCongOrder = [...g.finishOrder];
    if (betPlayerId) nonCongOrder.push(betPlayerId);

    const nNonCong = nonCongOrder.length;
    if (nNonCong === 4) {
      const payouts = [2, 1, -1, -2];
      const labels = ['Nhất', 'Nhì', 'Ba', 'Bét'];
      nonCongOrder.forEach((pid, i) => {
        const amt = payouts[i] * room.bet;
        deltas[pid] += amt;
        rankLabels[pid] = labels[i];
        notes[pid].unshift(`${labels[i]} (${payouts[i] > 0 ? '+' : ''}${payouts[i]}x)`);
      });
    } else if (nNonCong === 3) {
      const payouts = [2, 0, -2];
      const labels = ['Nhất', 'Nhì', 'Bét'];
      nonCongOrder.forEach((pid, i) => {
        const amt = payouts[i] * room.bet;
        deltas[pid] += amt;
        rankLabels[pid] = labels[i];
        notes[pid].unshift(`${labels[i]} (${payouts[i] > 0 ? '+' : ''}${payouts[i]}x)`);
      });
    } else if (nNonCong === 2) {
      const payouts = [2, -2];
      const labels = ['Nhất', 'Bét'];
      nonCongOrder.forEach((pid, i) => {
        const amt = payouts[i] * room.bet;
        deltas[pid] += amt;
        rankLabels[pid] = labels[i];
        notes[pid].unshift(`${labels[i]} (${payouts[i] > 0 ? '+' : ''}${payouts[i]}x)`);
      });
    } else if (nNonCong === 1) {
      rankLabels[nonCongOrder[0]] = 'Nhất';
      notes[nonCongOrder[0]].unshift('Nhất (các đối thủ bị Cóng)');
    }

    // Apply Cóng penalties (-4x to Nhất; plus Thối to Nhất if enableThoi is also on)
    for (const cid of g.congIds) {
      rankLabels[cid] = 'Cóng (Cháy)';
      const congAmt = 4 * room.bet;
      deltas[cid] -= congAmt;
      deltas[winnerId] += congAmt;
      notes[cid].unshift(`Bị Cóng (-4x)`);
      notes[winnerId].push(`Ăn Cóng ${this._playerName(room, cid)} (+4x)`);

      if (room.settings.enableThoi) {
        const thoi = E.calculateThoi(g.hands[cid]);
        if (thoi.totalUnits > 0) {
          const thoiAmt = thoi.totalUnits * room.bet;
          deltas[cid] -= thoiAmt;
          deltas[winnerId] += thoiAmt;
          for (const it of thoi.items) {
            notes[cid].push(`${it.label} (-${it.units}x)`);
          }
          notes[winnerId].push(`Ăn thối của ${this._playerName(room, cid)} (+${thoi.totalUnits}x)`);
        }
      }
    }

    // Apply Thối on the Bét player & any trapped Thối-2 players -> paid to PENULTIMATE finisher (người về áp chót)!
    if (room.settings.enableThoi) {
      const thoiRecipientId =
        g.finishOrder.length > 0 ? g.finishOrder[g.finishOrder.length - 1] : winnerId;
      const thoiTargets = [];
      if (betPlayerId) thoiTargets.push(betPlayerId);
      for (const tid of g.thoiTwoIds || []) {
        if (!thoiTargets.includes(tid)) thoiTargets.push(tid);
      }
      for (const tid of thoiTargets) {
        if (tid === thoiRecipientId) continue;
        const thoi = E.calculateThoi(g.hands[tid]);
        if (thoi.totalUnits > 0) {
          const thoiAmt = thoi.totalUnits * room.bet;
          deltas[tid] -= thoiAmt;
          deltas[thoiRecipientId] += thoiAmt;
          for (const it of thoi.items) {
            notes[tid].push(`${it.label} (-${it.units}x)`);
          }
          notes[thoiRecipientId].push(
            `Ăn thối của ${this._playerName(room, tid)} (+${thoi.totalUnits}x)`
          );
        }
      }
    }

    // Apply end-of-round deltas to player chips
    for (const p of room.players) {
      p.chips += deltas[p.id];
    }

    const displayOrder = [...nonCongOrder, ...(g.thoiTwoIds || []), ...g.congIds].filter(
      (v, i, arr) => arr.indexOf(v) === i
    );
    const results = displayOrder.map((pid) => {
      const p = room.players.find((x) => x.id === pid);
      const label =
        rankLabels[pid] || ((g.thoiTwoIds || []).includes(pid) ? 'Thối 2 (Bét)' : 'Bét');
      return {
        playerId: pid,
        name: p ? p.name : pid,
        rankLabel: label,
        delta: deltas[pid] + chopDelta[pid],
        notes: notes[pid],
        remainingCards: g.hands[pid] || [],
      };
    });

    room.status = 'ROUND_OVER';
    g.turnPlayerId = null;
    g.summary = {
      isInstantWin: false,
      winnerName: this._playerName(room, winnerId),
      results,
      chopLedger: g.chopLedger,
    };

    this._broadcastRoom(room);
  }

  _finishRoundWinnerTakesAll(room) {
    this._clearTimers(room);
    const g = room.game;
    const winnerId = g.finishOrder[0];
    room.lastWinnerId = winnerId;

    const deltas = {};
    const notes = {};
    const chopDelta = {};
    for (const p of room.players) {
      deltas[p.id] = 0;
      notes[p.id] = [];
      chopDelta[p.id] = 0;
    }

    for (const ch of g.chopLedger) {
      chopDelta[ch.fromId] -= ch.amount;
      chopDelta[ch.toId] += ch.amount;
      notes[ch.toId].push(`+${ch.amount.toLocaleString()} (${ch.label})`);
      notes[ch.fromId].push(`-${ch.amount.toLocaleString()} (Bị ${ch.label})`);
    }

    notes[winnerId].unshift('Nhất ăn tất (Đếm lá)');
    for (const p of room.players) {
      if (p.id === winnerId) continue;
      const rem = g.hands[p.id] || [];
      const isCong = room.settings.enableCong && g.congIds.includes(p.id);
      const cardUnits = rem.length;
      const congUnits = isCong ? 4 : 0;
      const totalCardPenalty = (cardUnits + congUnits) * room.bet;
      deltas[p.id] -= totalCardPenalty;
      deltas[winnerId] += totalCardPenalty;
      notes[p.id].unshift(
        isCong ? `Cóng (${cardUnits} lá + phạt 4x)` : `Còn ${cardUnits} lá (-${cardUnits}x)`
      );

      if (room.settings.enableThoi) {
        const thoi = E.calculateThoi(rem);
        if (thoi.totalUnits > 0) {
          const thoiAmt = thoi.totalUnits * room.bet;
          deltas[p.id] -= thoiAmt;
          deltas[winnerId] += thoiAmt;
          for (const it of thoi.items) notes[p.id].push(`${it.label} (-${it.units}x)`);
          notes[winnerId].push(`Ăn thối của ${p.name} (+${thoi.totalUnits}x)`);
        }
      }
    }

    for (const p of room.players) {
      p.chips += deltas[p.id];
    }

    const ordered = [
      room.players.find((p) => p.id === winnerId),
      ...room.players.filter((p) => p.id !== winnerId).sort((a, b) => (g.hands[a.id]?.length || 0) - (g.hands[b.id]?.length || 0)),
    ].filter(Boolean);

    const results = ordered.map((p) => ({
      playerId: p.id,
      name: p.name,
      rankLabel:
        p.id === winnerId
          ? 'NHẤT ĂN TẤT'
          : g.congIds.includes(p.id)
            ? 'Cóng'
            : `Thua (${(g.hands[p.id] || []).length} lá)`,
      delta: deltas[p.id] + chopDelta[p.id],
      notes: notes[p.id],
      remainingCards: g.hands[p.id] || [],
    }));

    room.status = 'ROUND_OVER';
    g.turnPlayerId = null;
    g.summary = {
      isInstantWin: false,
      winnerName: this._playerName(room, winnerId),
      results,
      chopLedger: g.chopLedger,
    };

    this._broadcastRoom(room);
  }

  _scheduleTurn(room) {
    this._clearTimers(room);
    if (room.status !== 'PLAYING' || !room.game || !room.game.turnPlayerId) return;

    const g = room.game;
    const currentPlayer = room.players.find((p) => p.id === g.turnPlayerId);
    if (!currentPlayer) return;
    const mode = room.settings.mode;
    const turnMs = room.settings.turnSeconds * 1000;

    if (currentPlayer.isBot) {
      room.botTimer = setTimeout(() => {
        if (room.status !== 'PLAYING' || !room.game || room.game.turnPlayerId !== currentPlayer.id) {
          return;
        }
        const move = E.chooseBotMove(g.hands[currentPlayer.id], g.tableCombo, {
          isPassedInRound: g.passedIds.includes(currentPlayer.id),
          mustContainCardId: g.mustContainCardId,
          mode,
        });
        if (move && move.length > 0) {
          this._executePlay(room, currentPlayer.id, move);
        } else if (g.tableCombo) {
          this._executePass(room, currentPlayer.id);
        } else {
          // Bot trapped with only 2s in BAC mode
          this._endTrick(room);
        }
      }, 950);
    } else {
      room.turnTimer = setTimeout(() => {
        if (room.status !== 'PLAYING' || !room.game || room.game.turnPlayerId !== currentPlayer.id) {
          return;
        }
        if (g.tableCombo) {
          this._executePass(room, currentPlayer.id);
        } else {
          const hand = g.hands[currentPlayer.id];
          const nonTwo = hand.find((c) => c.rank < 12);
          const autoCard = g.mustContainCardId
            ? hand.find((c) => c.id === g.mustContainCardId) || nonTwo || hand[0]
            : nonTwo || hand[0];
          if (autoCard) {
            const res = this._executePlay(room, currentPlayer.id, [autoCard.id]);
            if (!res.ok) this._endTrick(room);
          }
        }
      }, turnMs + 400);
    }
  }

  _isActivePlayer(g, playerId) {
    if (!playerId) return false;
    return (
      !g.finishOrder.includes(playerId) &&
      !g.congIds.includes(playerId) &&
      !(g.thoiTwoIds || []).includes(playerId)
    );
  }

  _getActivePlayerIds(room) {
    const g = room.game;
    return room.players.map((p) => p.id).filter((id) => this._isActivePlayer(g, id));
  }

  _findNextActivePlayer(room, fromPlayerId, skipPassed) {
    const g = room.game;
    const n = room.players.length;
    const startIdx = room.players.findIndex((p) => p.id === fromPlayerId);
    if (startIdx === -1) return null;

    for (let step = 1; step <= n; step++) {
      const candidate = room.players[(startIdx + step) % n];
      if (!this._isActivePlayer(g, candidate.id)) continue;
      if (skipPassed && g.passedIds.includes(candidate.id)) continue;
      return candidate.id;
    }
    return null;
  }

  _broadcastRoom(room) {
    // Send personalized view to each connected human player (so hands stay secret!)
    for (const viewer of room.players) {
      if (viewer.isBot || !viewer.socketId) continue;
      const targetSocket = this.io.sockets.sockets.get(viewer.socketId);
      if (!targetSocket) continue;
      targetSocket.emit('room_state', this._serializeForPlayer(room, viewer.id));
    }
  }

  _serializeForPlayer(room, viewerId) {
    const g = room.game;
    const myHand = g && g.hands[viewerId] ? g.hands[viewerId] : [];

    // Check if viewer can jump in with 4 đôi thông even out of turn
    let canJumpInFourPairs = false;
    if (
      room.status === 'PLAYING' &&
      g &&
      g.tableCombo &&
      g.tablePlayerId !== viewerId &&
      g.turnPlayerId !== viewerId &&
      this._isActivePlayer(g, viewerId)
    ) {
      const jumpCombos = E.findPlayableCombos(myHand, g.tableCombo, {
        isPassedInRound: true,
        mode: room.settings.mode,
      });
      canJumpInFourPairs = jumpCombos.length > 0;
    }

    return {
      code: room.code,
      hostId: room.hostId,
      bet: room.bet,
      settings: room.settings,
      status: room.status,
      roundNumber: room.roundNumber,
      viewerId,
      players: room.players.map((p, seatIndex) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        connected: p.connected,
        chips: p.chips,
        seatIndex,
        cardCount: g && g.hands[p.id] ? g.hands[p.id].length : 0,
        passed: g ? g.passedIds.includes(p.id) : false,
        finishRank: g ? g.finishOrder.indexOf(p.id) + 1 : 0,
        isCong: g ? g.congIds.includes(p.id) : false,
        isTurn: g ? g.turnPlayerId === p.id : false,
      })),
      game: g
        ? {
            myHand,
            turnPlayerId: g.turnPlayerId,
            mustContainCardId: g.mustContainCardId,
            tableCombo: g.tableCombo,
            tablePlayerId: g.tablePlayerId,
            tableHistory: g.tableHistory,
            pendingChop: g.pendingChop,
            turnDeadline: g.turnDeadline,
            turnTimeoutMs: room.settings.turnSeconds * 1000,
            canJumpInFourPairs,
            lastEvent: g.lastEvent,
            summary: g.summary,
          }
        : null,
      chat: room.chat,
    };
  }

  _makePlayer({ id, socketId, name, isBot }) {
    return {
      id,
      socketId,
      name,
      isBot,
      connected: true,
      chips: 10000,
    };
  }

  _bindSocket(socket, roomCode, playerId) {
    socket.join(roomCode);
    this.socketToRoom.set(socket.id, { roomCode, playerId });
  }

  _getHostContext(socket) {
    const mapping = this.socketToRoom.get(socket.id);
    if (!mapping) return { ok: false, error: 'Bạn chưa ở trong phòng.' };
    const room = this.rooms.get(mapping.roomCode);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== mapping.playerId) {
      return { ok: false, error: 'Chỉ chủ phòng mới có quyền này.' };
    }
    return { ok: true, room, playerId: mapping.playerId };
  }

  _addSystemChat(room, text) {
    const msg = {
      id: Date.now() + Math.random(),
      system: true,
      text,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };
    room.chat.push(msg);
    if (room.chat.length > 40) room.chat.shift();
    this.io.to(room.code).emit('chat_message', msg);
  }

  _playerName(room, playerId) {
    const p = room.players.find((x) => x.id === playerId);
    return p ? p.name : 'Người chơi';
  }

  _cardText(cardId) {
    try {
      const c = E.parseCard(cardId);
      return `${c.rankLabel}${c.symbol}`;
    } catch {
      return cardId;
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

module.exports = { RoomManager };
