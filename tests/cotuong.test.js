const test = require('node:test');
const assert = require('node:assert/strict');
const CT = require('../engine/coTuongEngine');

test('CoTuongEngine initial board has 32 pieces and 44 legal opening moves for Red', () => {
  const board = CT.createInitialBoard();
  let count = 0;
  for (let r = 0; r < CT.ROWS; r++) {
    for (let c = 0; c < CT.COLS; c++) {
      if (board[r][c]) count++;
    }
  }
  assert.equal(count, 32);
  const redMoves = CT.getAllLegalMoves(board, 'r');
  assert.equal(redMoves.length, 44);
  assert.equal(CT.isInCheck(board, 'r'), false);
  assert.equal(CT.isInCheck(board, 'b'), false);
});

test('CoTuongEngine enforces Horse leg block, Cannon jump capture, Pawn river, and Flying General', () => {
  const empty = () => Array.from({ length: 10 }, () => Array(9).fill(null));

  // 1. Flying General rule: Red Rook on file 4 between Kings cannot leave file 4
  const b1 = empty();
  b1[0][4] = 'bK';
  b1[9][4] = 'rK';
  b1[5][4] = 'rR';
  const rookMoves = CT.getLegalMovesForPiece(b1, 5, 4);
  assert.ok(rookMoves.length > 0);
  assert.ok(rookMoves.every((m) => m.tc === 4), 'Rook cannot leave file 4 and expose Flying General');

  // 2. Horse leg blocking (cản mã)
  const b2 = empty();
  b2[0][3] = 'bK';
  b2[9][5] = 'rK';
  b2[5][4] = 'rH';
  b2[4][4] = 'rP'; // blocks upward moves (-2,-1) and (-2,+1)
  const horseMoves = CT.getLegalMovesForPiece(b2, 5, 4);
  assert.ok(!horseMoves.some((m) => m.tr === 3 && (m.tc === 3 || m.tc === 5)));
  assert.equal(horseMoves.length, 6);

  // 3. Cannon captures ONLY by jumping exactly 1 screen
  const b3 = empty();
  b3[0][3] = 'bK';
  b3[9][5] = 'rK';
  b3[7][1] = 'rC';
  b3[5][1] = 'rP'; // screen
  b3[2][1] = 'bR'; // valid jump capture
  const cannonMoves = CT.getLegalMovesForPiece(b3, 7, 1);
  assert.ok(cannonMoves.some((m) => m.tr === 2 && m.tc === 1 && m.captured === 'bR'));
  assert.ok(!cannonMoves.some((m) => m.tr === 5 && m.tc === 1));

  // 4. Pawn before vs after river
  const b4 = empty();
  b4[0][3] = 'bK';
  b4[9][5] = 'rK';
  b4[6][2] = 'rP'; // before river -> forward only
  b4[4][2] = 'rP'; // crossed river -> forward + left + right
  assert.equal(CT.getLegalMovesForPiece(b4, 6, 2).length, 1);
  assert.equal(CT.getLegalMovesForPiece(b4, 4, 2).length, 3);
});

test('CoTuongEngine detects checkmate and AI bot finds winning move', () => {
  const board = Array.from({ length: 10 }, () => Array(9).fill(null));
  // Classic double-rook checkmate setup (Kings on different files so initial position is legal)
  board[0][4] = 'bK';
  board[9][3] = 'rK';
  board[1][0] = 'rR'; // cuts off rank 1
  board[2][8] = 'rR'; // ready to deliver mate on (0,8)

  const botMove = CT.pickBotMove(board, 'r');
  assert.ok(botMove);
  const after = CT.applyMove(board, botMove);
  const res = CT.evaluateGameState(after, 'b', 1);
  assert.equal(res.over, true);
  assert.equal(res.winnerSide, 'r');
  assert.equal(res.inCheck, true);
});
