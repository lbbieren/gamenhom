const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomManager } = require('../server/roomManager');
const E = require('../engine/tienLenEngine');

function createMockIo() {
  const sockets = new Map();
  return {
    sockets: { sockets },
    to() {
      return { emit() {} };
    },
  };
}

function createMockSocket(id, io) {
  const sock = {
    id,
    emitted: [],
    join() {},
    leave() {},
    emit(event, data) {
      this.emitted.push({ event, data });
    },
  };
  io.sockets.sockets.set(id, sock);
  return sock;
}

test('RoomManager full 4-player game simulation reaches ROUND_OVER cleanly with chip conservation', () => {
  const io = createMockIo();
  const rm = new RoomManager(io);
  const hostSocket = createMockSocket('sock_host', io);

  const created = rm.createRoom(hostSocket, { name: 'Chủ Bàn', bet: 1000 });
  assert.equal(created.ok, true);
  assert.equal(rm.addBot(hostSocket).ok, true);
  assert.equal(rm.addBot(hostSocket).ok, true);
  assert.equal(rm.addBot(hostSocket).ok, true);

  const room = rm.rooms.get(created.roomCode);
  assert.equal(room.players.length, 4);

  const started = rm.startGame(hostSocket);
  assert.equal(started.ok, true);
  rm._clearTimers(room); // drive turns synchronously in test

  // Drive turns until round ends (max 300 moves safety cap)
  let steps = 0;
  while (room.status === 'PLAYING' && steps < 300) {
    steps++;
    const g = room.game;
    const pid = g.turnPlayerId;
    assert.ok(pid, 'turnPlayerId must be set while PLAYING');

    const move = E.chooseBotMove(g.hands[pid], g.tableCombo, {
      isPassedInRound: g.passedIds.includes(pid),
      mustContainCardId: g.mustContainCardId,
    });
    if (move && move.length > 0) {
      const res = rm._executePlay(room, pid, move);
      assert.equal(res.ok, true, `Valid bot move failed: ${res.error}`);
    } else {
      const res = rm._executePass(room, pid);
      assert.equal(res.ok, true, `Valid pass failed: ${res.error}`);
    }
    rm._clearTimers(room);
  }

  assert.equal(room.status, 'ROUND_OVER', 'Game should finish within 300 moves');
  assert.ok(room.game.summary, 'Summary should be populated');
  assert.equal(room.game.summary.results.length, 4);

  // Zero-sum chip conservation check: 4 players * 10,000 = 40,000 total chips
  const totalChips = room.players.reduce((s, p) => s + p.chips, 0);
  assert.equal(totalChips, 40000, 'Total chips across all players must stay conserved (zero-sum)');
});

test('RoomManager auto-closes room when last human explicitly leaves mid-game', () => {
  const io = createMockIo();
  const rm = new RoomManager(io);
  const hostSocket = createMockSocket('sock_host_2', io);

  const created = rm.createRoom(hostSocket, { name: 'Host', bet: 1000 });
  rm.addBot(hostSocket);
  rm.startGame(hostSocket);
  assert.equal(rm.rooms.has(created.roomCode), true);

  rm.leaveRoom(hostSocket, true);
  assert.equal(rm.rooms.has(created.roomCode), false, 'Empty room must be cleaned up immediately');
});

test('RoomManager Theo nước (BAC) + Nhất ăn tất (WINNER_TAKES_ALL) simulation finishes cleanly with chip conservation', () => {
  const io = createMockIo();
  const rm = new RoomManager(io);
  const hostSocket = createMockSocket('sock_host_bac', io);

  const created = rm.createRoom(hostSocket, {
    name: 'Host BAC',
    bet: 500,
    settings: {
      mode: 'BAC',
      endMode: 'WINNER_TAKES_ALL',
      turnSeconds: 15,
      enableInstantWin: false,
      enableCong: true,
      enableThoi: true,
    },
  });
  assert.equal(created.ok, true);
  rm.addBot(hostSocket);
  rm.addBot(hostSocket);
  rm.addBot(hostSocket);

  const room = rm.rooms.get(created.roomCode);
  assert.equal(room.settings.mode, 'BAC');
  assert.equal(room.settings.endMode, 'WINNER_TAKES_ALL');
  rm.startGame(hostSocket);
  rm._clearTimers(room);

  let steps = 0;
  while (room.status === 'PLAYING' && steps < 400) {
    steps++;
    const g = room.game;
    const pid = g.turnPlayerId;
    const move = E.chooseBotMove(g.hands[pid], g.tableCombo, {
      isPassedInRound: g.passedIds.includes(pid),
      mustContainCardId: g.mustContainCardId,
      mode: 'BAC',
    });
    if (move && move.length > 0) {
      const res = rm._executePlay(room, pid, move);
      assert.equal(res.ok, true, `BAC move failed: ${res.error}`);
    } else if (g.tableCombo) {
      assert.equal(rm._executePass(room, pid).ok, true);
    } else {
      rm._endTrick(room);
    }
    rm._clearTimers(room);
  }

  assert.equal(room.status, 'ROUND_OVER');
  const totalChips = room.players.reduce((s, p) => s + p.chips, 0);
  assert.equal(totalChips, 40000, 'Total chips must remain zero-sum in BAC + WINNER_TAKES_ALL');
});
