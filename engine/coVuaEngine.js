/**
 * Cờ Vua (International Chess) — Pure FIDE Rules Engine + Alpha-Beta AI Bot (UMD)
 *
 * Board: 8x8 (row 0 = rank 8 Black back rank, row 7 = rank 1 White back rank)
 * Piece codes: side ('w' | 'b') + type ('K' | 'Q' | 'R' | 'B' | 'N' | 'P')
 * State includes castling rights ({ wK, wQ, bK, bQ }) and enPassant ({ r, c } | null).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CoVuaEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const SIZE = 8;

  const PIECE_GLYPHS = {
    wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
    bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
  };

  const PIECE_VALUES = {
    K: 20000,
    Q: 900,
    R: 500,
    B: 330,
    N: 320,
    P: 100,
  };

  const CENTER_BONUS = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 5, 5, 5, 5, 5, 5, 0],
    [0, 5, 12, 16, 16, 12, 5, 0],
    [0, 5, 16, 26, 26, 16, 5, 0],
    [0, 5, 16, 26, 26, 16, 5, 0],
    [0, 5, 12, 16, 16, 12, 5, 0],
    [0, 5, 5, 5, 5, 5, 5, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ];

  function inBounds(r, c) {
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
  }

  function oppositeSide(side) {
    return side === 'w' ? 'b' : 'w';
  }

  function createInitialState() {
    const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    board[0] = ['bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR'];
    board[1] = Array(8).fill('bP');
    board[6] = Array(8).fill('wP');
    board[7] = ['wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR'];
    return {
      board,
      castling: { wK: true, wQ: true, bK: true, bQ: true },
      enPassant: null, // { r, c } target square if last move was 2-square pawn push
    };
  }

  function cloneState(st) {
    return {
      board: st.board.map((row) => row.slice()),
      castling: { ...st.castling },
      enPassant: st.enPassant ? { ...st.enPassant } : null,
    };
  }

  function findKing(board, side) {
    const target = side + 'K';
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (board[r][c] === target) return { r, c };
      }
    }
    return null;
  }

  function isSquareAttacked(board, r, c, bySide) {
    // 1. Pawns
    const pawnRow = bySide === 'w' ? r + 1 : r - 1;
    if (inBounds(pawnRow, c - 1) && board[pawnRow][c - 1] === bySide + 'P') return true;
    if (inBounds(pawnRow, c + 1) && board[pawnRow][c + 1] === bySide + 'P') return true;

    // 2. Knights
    const knightDirs = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
    for (const [dr, dc] of knightDirs) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc] === bySide + 'N') return true;
    }

    // 3. King (adjacent)
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc) && board[nr][nc] === bySide + 'K') return true;
      }
    }

    // 4. Orthogonal (Rook / Queen)
    const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of ortho) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (p === bySide + 'R' || p === bySide + 'Q') return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // 5. Diagonal (Bishop / Queen)
    const diag = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [dr, dc] of diag) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (p === bySide + 'B' || p === bySide + 'Q') return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  function isInCheck(board, side) {
    const k = findKing(board, side);
    if (!k) return true;
    return isSquareAttacked(board, k.r, k.c, oppositeSide(side));
  }

  function getPseudoMovesForPiece(st, r, c) {
    const board = st.board;
    const piece = board[r][c];
    if (!piece) return [];
    const side = piece[0];
    const type = piece[1];
    const enemy = oppositeSide(side);
    const moves = [];

    if (type === 'P') {
      const dir = side === 'w' ? -1 : 1;
      const startRow = side === 'w' ? 6 : 1;
      const promoRow = side === 'w' ? 0 : 7;

      const pushPawn = (tr, tc, captured = null, isEnPassant = false) => {
        if (tr === promoRow) {
          moves.push({ fr: r, fc: c, tr, tc, captured, promotion: 'Q', isPromotion: true });
        } else {
          moves.push({ fr: r, fc: c, tr, tc, captured, isEnPassant });
        }
      };

      // Forward 1
      if (inBounds(r + dir, c) && !board[r + dir][c]) {
        pushPawn(r + dir, c);
        // Forward 2 from start
        if (r === startRow && !board[r + dir * 2][c]) {
          moves.push({ fr: r, fc: c, tr: r + dir * 2, tc: c, captured: null, doublePawn: true });
        }
      }

      // Captures & En Passant
      for (const dc of [-1, 1]) {
        const nr = r + dir;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = board[nr][nc];
        if (target && target[0] === enemy) {
          pushPawn(nr, nc, target);
        } else if (st.enPassant && st.enPassant.r === nr && st.enPassant.c === nc) {
          pushPawn(nr, nc, enemy + 'P', true);
        }
      }
    } else if (type === 'N') {
      const dirs = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
      for (const [dr, dc] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const t = board[nr][nc];
        if (!t || t[0] === enemy) moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: t || null });
      }
    } else if (type === 'B' || type === 'R' || type === 'Q') {
      const dirs = [];
      if (type === 'R' || type === 'Q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
      if (type === 'B' || type === 'Q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (inBounds(nr, nc)) {
          const t = board[nr][nc];
          if (!t) {
            moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: null });
          } else {
            if (t[0] === enemy) moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: t });
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (type === 'K') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const t = board[nr][nc];
          if (!t || t[0] === enemy) moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: t || null });
        }
      }

      // Castling
      const homeRow = side === 'w' ? 7 : 0;
      if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, enemy)) {
        // Kingside O-O
        if (
          st.castling[side + 'K'] &&
          board[homeRow][7] === side + 'R' &&
          !board[homeRow][5] &&
          !board[homeRow][6] &&
          !isSquareAttacked(board, homeRow, 5, enemy) &&
          !isSquareAttacked(board, homeRow, 6, enemy)
        ) {
          moves.push({ fr: r, fc: c, tr: homeRow, tc: 6, captured: null, castle: 'K' });
        }
        // Queenside O-O-O
        if (
          st.castling[side + 'Q'] &&
          board[homeRow][0] === side + 'R' &&
          !board[homeRow][1] &&
          !board[homeRow][2] &&
          !board[homeRow][3] &&
          !isSquareAttacked(board, homeRow, 3, enemy) &&
          !isSquareAttacked(board, homeRow, 2, enemy)
        ) {
          moves.push({ fr: r, fc: c, tr: homeRow, tc: 2, captured: null, castle: 'Q' });
        }
      }
    }

    return moves;
  }

  function applyMove(st, move, promotionChoice = 'Q') {
    const next = cloneState(st);
    const b = next.board;
    const piece = b[move.fr][move.fc];
    const side = piece[0];
    const type = piece[1];

    b[move.fr][move.fc] = null;

    // En Passant capture
    if (move.isEnPassant) {
      b[move.fr][move.tc] = null;
    }

    // Castling rook shift
    if (move.castle === 'K') {
      b[move.fr][5] = b[move.fr][7];
      b[move.fr][7] = null;
    } else if (move.castle === 'Q') {
      b[move.fr][3] = b[move.fr][0];
      b[move.fr][0] = null;
    }

    // Promotion
    const validPromos = ['Q', 'R', 'B', 'N'];
    const promoType = validPromos.includes(promotionChoice) ? promotionChoice : 'Q';
    b[move.tr][move.tc] = move.isPromotion ? side + promoType : piece;

    // Update castling rights
    if (type === 'K') {
      next.castling[side + 'K'] = false;
      next.castling[side + 'Q'] = false;
    }
    if (move.fr === 7 && move.fc === 0) next.castling.wQ = false;
    if (move.fr === 7 && move.fc === 7) next.castling.wK = false;
    if (move.fr === 0 && move.fc === 0) next.castling.bQ = false;
    if (move.fr === 0 && move.fc === 7) next.castling.bK = false;
    if (move.tr === 7 && move.tc === 0) next.castling.wQ = false;
    if (move.tr === 7 && move.tc === 7) next.castling.wK = false;
    if (move.tr === 0 && move.tc === 0) next.castling.bQ = false;
    if (move.tr === 0 && move.tc === 7) next.castling.bK = false;

    // Update en passant square
    if (move.doublePawn) {
      next.enPassant = { r: (move.fr + move.tr) / 2, c: move.fc };
    } else {
      next.enPassant = null;
    }

    return next;
  }

  function getLegalMovesForPiece(st, r, c) {
    const piece = st.board[r][c];
    if (!piece) return [];
    const side = piece[0];
    const pseudo = getPseudoMovesForPiece(st, r, c);
    const legal = [];
    for (const m of pseudo) {
      const next = applyMove(st, m, m.promotion || 'Q');
      if (!isInCheck(next.board, side)) {
        legal.push(m);
      }
    }
    return legal;
  }

  function getAllLegalMoves(st, side) {
    const all = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const p = st.board[r][c];
        if (p && p[0] === side) {
          const ms = getLegalMovesForPiece(st, r, c);
          for (let i = 0; i < ms.length; i++) all.push(ms[i]);
        }
      }
    }
    return all;
  }

  function isInsufficientMaterial(board) {
    const minors = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const p = board[r][c];
        if (!p || p[1] === 'K') continue;
        if (p[1] === 'Q' || p[1] === 'R' || p[1] === 'P') return false;
        minors.push(p);
      }
    }
    return minors.length <= 1; // K vs K, K+B vs K, K+N vs K
  }

  function evaluateGameState(st, sideToMove, halfMoveClock = 0) {
    const moves = getAllLegalMoves(st, sideToMove);
    const checked = isInCheck(st.board, sideToMove);
    if (moves.length === 0) {
      if (checked) {
        return {
          over: true,
          winnerSide: oppositeSide(sideToMove),
          isDraw: false,
          inCheck: true,
          reason: 'Chiếu hết (Checkmate)!',
        };
      }
      return {
        over: true,
        winnerSide: null,
        isDraw: true,
        inCheck: false,
        reason: 'Hòa cờ — Hết nước đi (Stalemate)!',
      };
    }
    if (isInsufficientMaterial(st.board)) {
      return {
        over: true,
        winnerSide: null,
        isDraw: true,
        inCheck: false,
        reason: 'Hòa cờ — Không đủ lực lượng chiếu hết.',
      };
    }
    if (halfMoveClock >= 100) {
      return {
        over: true,
        winnerSide: null,
        isDraw: true,
        inCheck: checked,
        reason: 'Hòa cờ — Luật 50 nước không ăn quân hoặc đẩy tốt.',
      };
    }
    return { over: false, winnerSide: null, isDraw: false, inCheck: checked, reason: '' };
  }

  // --- Tactical Alpha-Beta AI Bot ---
  function evaluateBoard(board, perspective) {
    let score = 0;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const p = board[r][c];
        if (!p) continue;
        const s = p[0];
        const t = p[1];
        let val = PIECE_VALUES[t] || 0;

        if (t === 'P') {
          const adv = s === 'w' ? 6 - r : r - 1;
          val += adv * 12 + CENTER_BONUS[r][c] * 0.6;
        } else if (t === 'N' || t === 'B') {
          val += CENTER_BONUS[r][c];
        } else if (t === 'Q') {
          val += CENTER_BONUS[r][c] * 0.4;
        } else if (t === 'R') {
          if (c === 3 || c === 4) val += 10;
        }

        score += s === perspective ? val : -val;
      }
    }
    return score;
  }

  function orderScore(m) {
    let s = 0;
    if (m.captured) s += (PIECE_VALUES[m.captured[1]] || 0) * 10;
    if (m.isPromotion) s += 800;
    if (m.castle) s += 60;
    return s;
  }

  function negamax(st, depth, alpha, beta, side) {
    const moves = getAllLegalMoves(st, side);
    if (moves.length === 0) {
      return isInCheck(st.board, side) ? -25000 - depth * 100 : 0;
    }
    if (depth === 0) return evaluateBoard(st.board, side);

    moves.sort((a, b) => orderScore(b) - orderScore(a));
    let best = -Infinity;
    for (let i = 0; i < moves.length; i++) {
      const next = applyMove(st, moves[i], 'Q');
      const val = -negamax(next, depth - 1, -beta, -alpha, oppositeSide(side));
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }
    return best;
  }

  function pickBotMove(st, side) {
    const moves = getAllLegalMoves(st, side);
    if (moves.length === 0) return null;
    moves.sort((a, b) => orderScore(b) - orderScore(a));

    let bestScore = -Infinity;
    let bestMoves = [];
    const depth = 2;

    for (let i = 0; i < moves.length; i++) {
      const next = applyMove(st, moves[i], 'Q');
      const val = -negamax(next, depth - 1, -Infinity, Infinity, oppositeSide(side));
      if (val > bestScore) {
        bestScore = val;
        bestMoves = [moves[i]];
      } else if (val === bestScore) {
        bestMoves.push(moves[i]);
      }
    }
    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
  }

  return {
    SIZE,
    PIECE_GLYPHS,
    inBounds,
    oppositeSide,
    createInitialState,
    cloneState,
    isInCheck,
    applyMove,
    getLegalMovesForPiece,
    getAllLegalMoves,
    evaluateGameState,
    pickBotMove,
  };
});
