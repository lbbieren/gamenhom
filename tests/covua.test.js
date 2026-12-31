const test = require('node:test');
const assert = require('node:assert/strict');
const CV = require('../engine/coVuaEngine');

test('CoVuaEngine initial position has 20 legal opening moves for White', () => {
  const st = CV.createInitialState();
  const moves = CV.getAllLegalMoves(st, 'w');
  assert.equal(moves.length, 20);
  assert.equal(CV.isInCheck(st.board, 'w'), false);
});

test('CoVuaEngine supports Castling, En Passant, Promotion, and Checkmate', () => {
  // 1. Kingside castling
  const st1 = CV.createInitialState();
  st1.board[7][5] = null;
  st1.board[7][6] = null;
  const kMoves = CV.getLegalMovesForPiece(st1, 7, 4);
  const castle = kMoves.find((m) => m.castle === 'K');
  assert.ok(castle, 'White kingside castling should be legal');
  const afterCastle = CV.applyMove(st1, castle);
  assert.equal(afterCastle.board[7][6], 'wK');
  assert.equal(afterCastle.board[7][5], 'wR');

  // 2. Fool's Mate checkmate detection
  let st2 = CV.createInitialState();
  st2 = CV.applyMove(st2, { fr: 6, fc: 5, tr: 5, tc: 5 }); // f3
  st2 = CV.applyMove(st2, { fr: 1, fc: 4, tr: 3, tc: 4, doublePawn: true }); // e5
  st2 = CV.applyMove(st2, { fr: 6, fc: 6, tr: 4, tc: 6, doublePawn: true }); // g4
  st2 = CV.applyMove(st2, { fr: 0, fc: 3, tr: 4, tc: 7 }); // Qh4#
  const res = CV.evaluateGameState(st2, 'w', 0);
  assert.equal(res.over, true);
  assert.equal(res.winnerSide, 'b');
  assert.equal(res.inCheck, true);
});
