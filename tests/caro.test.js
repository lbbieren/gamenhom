const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../engine/caroEngine');

test('CaroEngine checkWin detects 5-in-a-row and enforces Vietnamese blockTwoEnds rule', () => {
  const size = 15;
  const b = C.createBoard(size);

  // Place 5 X's horizontally at row 7, cols 5..9
  for (let c = 5; c <= 9; c++) b[7 * size + c] = 1;

  // Unblocked -> wins under both rules
  assert.equal(C.checkWin(b, size, 7, 7, 1, { blockTwoEnds: true }).won, true);
  assert.equal(C.checkWin(b, size, 7, 7, 1, { blockTwoEnds: false }).won, true);

  // Block ONE end -> still wins under both rules
  b[7 * size + 4] = 2;
  assert.equal(C.checkWin(b, size, 7, 7, 1, { blockTwoEnds: true }).won, true);

  // Block BOTH ends -> does NOT win under blockTwoEnds: true, DOES win under free-style
  b[7 * size + 10] = 2;
  assert.equal(C.checkWin(b, size, 7, 7, 1, { blockTwoEnds: true }).won, false);
  assert.equal(C.checkWin(b, size, 7, 7, 1, { blockTwoEnds: false }).won, true);
});

test('CaroEngine AI bot blocks opponent 4-in-a-row and takes immediate winning move', () => {
  const size = 15;
  const b = C.createBoard(size);

  // Opponent (X=1) has open 4 at row 7, cols 4..7
  for (let c = 4; c <= 7; c++) b[7 * size + c] = 1;
  const blockMove = C.chooseBotMove(b, size, 2, { blockTwoEnds: true });
  assert.equal(blockMove.row, 7);
  assert.ok(blockMove.col === 3 || blockMove.col === 8, 'Bot must block open 4');

  // Bot (O=2) has 4 in a row at row 5, cols 5..8 -> must win immediately
  for (let c = 5; c <= 8; c++) b[5 * size + c] = 2;
  const winMove = C.chooseBotMove(b, size, 2, { blockTwoEnds: true });
  assert.equal(winMove.row, 5);
  assert.ok(winMove.col === 4 || winMove.col === 9, 'Bot must take winning 5th stone');
});
