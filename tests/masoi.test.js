const test = require('node:test');
const assert = require('node:assert/strict');
const MS = require('../engine/maSoiEngine');

test('MaSoiEngine balances role pools for 5..12 players and evaluates win conditions', () => {
  for (let n = 5; n <= 12; n++) {
    const pool = MS.getRolePool(n);
    assert.equal(pool.length, n);
    assert.ok(pool.includes('WOLF'));
    assert.ok(pool.includes('SEER'));
    assert.ok(pool.includes('GUARD'));
  }

  // Villagers win when 0 wolves alive
  const w1 = MS.checkWin([
    { id: '1', role: 'WOLF', alive: false },
    { id: '2', role: 'SEER', alive: true },
    { id: '3', role: 'VILLAGER', alive: true },
  ]);
  assert.equal(w1.over, true);
  assert.equal(w1.winnerTeam, 'VILLAGER');

  // Wolves win when wolves >= villagers
  const w2 = MS.checkWin([
    { id: '1', role: 'WOLF', alive: true },
    { id: '2', role: 'SEER', alive: true },
    { id: '3', role: 'VILLAGER', alive: false },
  ]);
  assert.equal(w2.over, true);
  assert.equal(w2.winnerTeam, 'WOLF');

  // Vote tally detects majority and tie
  assert.equal(MS.tallyVotes({ a: 'x', b: 'x', c: 'y' }).eliminatedId, 'x');
  assert.equal(MS.tallyVotes({ a: 'x', b: 'y' }).eliminatedId, null);
});
