/**
 * Cờ Tướng (Vietnamese Xiangqi) — Pure Rules Engine + Alpha-Beta AI Bot (UMD)
 *
 * Board: 10 rows (0..9, top=Black 'b', bottom=Red 'r') x 9 cols (0..8)
 * Piece codes: side ('r' | 'b') + type ('K' | 'A' | 'E' | 'H' | 'R' | 'C' | 'P')
 *   K = Tướng (帥/將) | A = Sĩ (仕/士) | E = Tượng (相/象)
 *   H = Mã (傌/馬)    | R = Xe (俥/車) | C = Pháo (炮/砲) | P = Tốt (兵/卒)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CoTuongEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const ROWS = 10;
  const COLS = 9;

  const PIECE_LABELS = {
    rK: { han: '帥', vi: 'Tướng' },
    rA: { han: '仕', vi: 'Sĩ' },
    rE: { han: '相', vi: 'Tượng' },
    rH: { han: '傌', vi: 'Mã' },
    rR: { han: '俥', vi: 'Xe' },
    rC: { han: '炮', vi: 'Pháo' },
    rP: { han: '兵', vi: 'Tốt' },
    bK: { han: '將', vi: 'Tướng' },
    bA: { han: '士', vi: 'Sĩ' },
    bE: { han: '象', vi: 'Tượng' },
    bH: { han: '馬', vi: 'Mã' },
    bR: { han: '車', vi: 'Xe' },
    bC: { han: '砲', vi: 'Pháo' },
    bP: { han: '卒', vi: 'Tốt' },
  };

  const PIECE_VALUES = {
    K: 10000,
    R: 900,
    C: 460,
    H: 410,
    E: 210,
    A: 210,
    P: 100,
  };

  function inBounds(r, c) {
    return r >= 0 && r < ROWS && c >= 0 && c < COLS;
  }

  function inPalace(r, c, side) {
    if (c < 3 || c > 5) return false;
    return side === 'r' ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
  }

  function sideOf(piece) {
    return piece ? piece[0] : null;
  }

  function typeOf(piece) {
    return piece ? piece[1] : null;
  }

  function oppositeSide(side) {
    return side === 'r' ? 'b' : 'r';
  }

  function createInitialBoard() {
    const b = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    // Black (top, rows 0..3)
    b[0] = ['bR', 'bH', 'bE', 'bA', 'bK', 'bA', 'bE', 'bH', 'bR'];
    b[2][1] = 'bC';
    b[2][7] = 'bC';
    for (let c = 0; c < COLS; c += 2) b[3][c] = 'bP';

    // Red (bottom, rows 6..9)
    for (let c = 0; c < COLS; c += 2) b[6][c] = 'rP';
    b[7][1] = 'rC';
    b[7][7] = 'rC';
    b[9] = ['rR', 'rH', 'rE', 'rA', 'rK', 'rA', 'rE', 'rH', 'rR'];
    return b;
  }

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  function findGeneral(board, side) {
    const target = side + 'K';
    const rStart = side === 'r' ? 7 : 0;
    const rEnd = side === 'r' ? 9 : 2;
    for (let r = rStart; r <= rEnd; r++) {
      for (let c = 3; c <= 5; c++) {
        if (board[r][c] === target) return { r, c };
      }
    }
    return null;
  }

  /**
   * Flying General check: true if both Generals are on the same file with no piece between them.
   */
  function areGeneralsFacing(board) {
    const rK = findGeneral(board, 'r');
    const bK = findGeneral(board, 'b');
    if (!rK || !bK || rK.c !== bK.c) return false;
    for (let r = bK.r + 1; r < rK.r; r++) {
      if (board[r][rK.c]) return false;
    }
    return true;
  }

  /**
   * Generate pseudo-legal moves for one piece at (r, c), ignoring self-check & flying general.
   */
  function getPseudoMovesForPiece(board, r, c) {
    const piece = board[r][c];
    if (!piece) return [];
    const side = piece[0];
    const type = piece[1];
    const moves = [];

    const tryAdd = (nr, nc) => {
      if (!inBounds(nr, nc)) return false;
      const target = board[nr][nc];
      if (target && target[0] === side) return false;
      moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: target || null });
      return !target;
    };

    if (type === 'K') {
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      for (const [dr, dc] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (inPalace(nr, nc, side)) tryAdd(nr, nc);
      }
    } else if (type === 'A') {
      const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
      for (const [dr, dc] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (inPalace(nr, nc, side)) tryAdd(nr, nc);
      }
    } else if (type === 'E') {
      const dirs = [[-2, -2], [-2, 2], [2, -2], [2, 2]];
      for (const [dr, dc] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        // Cannot cross river
        if (side === 'r' && nr < 5) continue;
        if (side === 'b' && nr > 4) continue;
        // Blocked eye (mắt tượng)
        if (board[r + dr / 2][c + dc / 2]) continue;
        tryAdd(nr, nc);
      }
    } else if (type === 'H') {
      // [legDr, legDc, dstDr, dstDc]
      const steps = [
        [-1, 0, -2, -1], [-1, 0, -2, 1],
        [1, 0, 2, -1], [1, 0, 2, 1],
        [0, -1, -1, -2], [0, -1, 1, -2],
        [0, 1, -1, 2], [0, 1, 1, 2],
      ];
      for (const [lr, lc, dr, dc] of steps) {
        const legR = r + lr;
        const legC = c + lc;
        if (!inBounds(legR, legC) || board[legR][legC]) continue; // Blocked leg (cản mã)
        tryAdd(r + dr, c + dc);
      }
    } else if (type === 'R') {
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (inBounds(nr, nc)) {
          const target = board[nr][nc];
          if (!target) {
            moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: null });
          } else {
            if (target[0] !== side) {
              moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: target });
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (type === 'C') {
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        let jumped = false;
        while (inBounds(nr, nc)) {
          const target = board[nr][nc];
          if (!jumped) {
            if (!target) {
              moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: null });
            } else {
              jumped = true; // Found screen (ngòi pháo)
            }
          } else if (target) {
            if (target[0] !== side) {
              moves.push({ fr: r, fc: c, tr: nr, tc: nc, captured: target });
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (type === 'P') {
      const fwd = side === 'r' ? -1 : 1;
      tryAdd(r + fwd, c);
      const crossedRiver = side === 'r' ? r <= 4 : r >= 5;
      if (crossedRiver) {
        tryAdd(r, c - 1);
        tryAdd(r, c + 1);
      }
    }

    return moves;
  }

  /**
   * Check whether `side`'s General is currently under attack by the opponent (or facing opponent General).
   */
  function isInCheck(board, side) {
    const gen = findGeneral(board, side);
    if (!gen) return true;
    if (areGeneralsFacing(board)) return true;

    const enemy = oppositeSide(side);
    const { r: gr, c: gc } = gen;

    // 1. Check orthogonal lines for Enemy Rook, Cannon, or Pawn
    const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of ortho) {
      let nr = gr + dr;
      let nc = gc + dc;
      let screenFound = false;
      while (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (!screenFound) {
            if (p === enemy + 'R') return true;
            if (p === enemy + 'K') return true;
            // Enemy pawn adjacent: must be able to move into (gr, gc)
            if (p === enemy + 'P' && Math.abs(nr - gr) + Math.abs(nc - gc) === 1) {
              const enemyFwd = enemy === 'r' ? -1 : 1;
              // Pawn at (nr, nc) attacks (gr, gc) if moving forward OR sideways (already across river)
              if (nr + enemyFwd === gr && nc === gc) return true;
              if (nr === gr) return true; // Palace is always across enemy's river
            }
            screenFound = true;
          } else {
            if (p === enemy + 'C') return true;
            break;
          }
        }
        nr += dr;
        nc += dc;
      }
    }

    // 2. Check Enemy Horse attacking (gr, gc)
    const horseChecks = [
      [-2, -1, -1, -1], [-2, 1, -1, 1],
      [2, -1, 1, -1], [2, 1, 1, 1],
      [-1, -2, -1, -1], [1, -2, 1, -1],
      [-1, 2, -1, 1], [1, 2, 1, 1],
    ];
    for (const [hr, hc, br, bc] of horseChecks) {
      const nr = gr + hr;
      const nc = gc + hc;
      if (inBounds(nr, nc) && board[nr][nc] === enemy + 'H') {
        // Blocking leg from horse (nr, nc) toward (gr, gc) is at (gr + br, gc + bc)
        if (!board[gr + br][gc + bc]) return true;
      }
    }

    return false;
  }

  function applyMove(board, move) {
    const next = cloneBoard(board);
    next[move.tr][move.tc] = next[move.fr][move.fc];
    next[move.fr][move.fc] = null;
    return next;
  }

  function getLegalMovesForPiece(board, r, c) {
    const piece = board[r][c];
    if (!piece) return [];
    const side = piece[0];
    const pseudo = getPseudoMovesForPiece(board, r, c);
    const legal = [];
    for (const m of pseudo) {
      const savedDst = board[m.tr][m.tc];
      board[m.tr][m.tc] = piece;
      board[m.fr][m.fc] = null;
      let safe = false;
      try {
        safe = !isInCheck(board, side);
      } finally {
        board[m.fr][m.fc] = piece;
        board[m.tr][m.tc] = savedDst;
      }
      if (safe) legal.push(m);
    }
    return legal;
  }

  function getAllLegalMoves(board, side) {
    const all = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = board[r][c];
        if (p && p[0] === side) {
          const moves = getLegalMovesForPiece(board, r, c);
          for (let i = 0; i < moves.length; i++) all.push(moves[i]);
        }
      }
    }
    return all;
  }

  function isInsufficientMaterial(board) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = board[r][c];
        if (!p) continue;
        const t = p[1];
        if (t === 'R' || t === 'C' || t === 'H' || t === 'P') return false;
      }
    }
    return true;
  }

  /**
   * Evaluate end-of-game status for `sideToMove` (after opponent just moved).
   * Returns { over: boolean, winnerSide: 'r'|'b'|null, isDraw: boolean, reason: string }
   */
  function evaluateGameState(board, sideToMove, noCapturePlies = 0) {
    const moves = getAllLegalMoves(board, sideToMove);
    const checked = isInCheck(board, sideToMove);
    if (moves.length === 0) {
      const winnerSide = oppositeSide(sideToMove);
      return {
        over: true,
        winnerSide,
        isDraw: false,
        inCheck: checked,
        reason: checked ? 'Chiếu bí!' : 'Hết nước đi (Vây bí)!',
      };
    }
    if (isInsufficientMaterial(board)) {
      return {
        over: true,
        winnerSide: null,
        isDraw: true,
        inCheck: false,
        reason: 'Hòa cờ — Không còn quân tấn công.',
      };
    }
    if (noCapturePlies >= 120) {
      return {
        over: true,
        winnerSide: null,
        isDraw: true,
        inCheck: checked,
        reason: 'Hòa cờ — 60 nước liên tiếp không ăn quân.',
      };
    }
    return { over: false, winnerSide: null, isDraw: false, inCheck: checked, reason: '' };
  }

  // --- Fast Tactical Alpha-Beta AI Bot ---
  function evaluateBoard(board, perspectiveSide) {
    let score = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = board[r][c];
        if (!p) continue;
        const s = p[0];
        const t = p[1];
        let val = PIECE_VALUES[t] || 0;

        // Positional bonuses
        if (t === 'P') {
          const crossed = s === 'r' ? r <= 4 : r >= 5;
          if (crossed) {
            val += 85;
            const distToCenter = Math.abs(c - 4);
            val += (4 - distToCenter) * 8;
            const adv = s === 'r' ? 4 - r : r - 5;
            val += Math.min(adv, 3) * 14;
          }
        } else if (t === 'C') {
          if (c === 4) val += 28; // Central cannon (Pháo đầu)
        } else if (t === 'H') {
          if (c >= 2 && c <= 6 && r >= 2 && r <= 7) val += 22;
        } else if (t === 'R') {
          const homeRow = s === 'r' ? 9 : 0;
          if (r !== homeRow) val += 24;
          if (c === 3 || c === 5) val += 10;
        }

        score += s === perspectiveSide ? val : -val;
      }
    }
    return score;
  }

  function scoreMoveForOrder(m) {
    if (!m.captured) return 0;
    return (PIECE_VALUES[m.captured[1]] || 0) * 10;
  }

  function negamax(board, depth, alpha, beta, side) {
    const moves = getAllLegalMoves(board, side);
    if (moves.length === 0) {
      // Checkmate or stalemate is a loss; prefer faster mates
      return -20000 - depth * 100;
    }
    if (depth === 0) {
      return evaluateBoard(board, side);
    }

    moves.sort((a, b) => scoreMoveForOrder(b) - scoreMoveForOrder(a));

    let best = -Infinity;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const moving = board[m.fr][m.fc];
      const savedDst = board[m.tr][m.tc];
      board[m.tr][m.tc] = moving;
      board[m.fr][m.fc] = null;

      const val = -negamax(board, depth - 1, -beta, -alpha, oppositeSide(side));

      board[m.fr][m.fc] = moving;
      board[m.tr][m.tc] = savedDst;

      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }
    return best;
  }

  function pickBotMove(board, side) {
    const copy = cloneBoard(board);
    const moves = getAllLegalMoves(copy, side);
    if (moves.length === 0) return null;

    moves.sort((a, b) => scoreMoveForOrder(b) - scoreMoveForOrder(a));

    let bestScore = -Infinity;
    let bestMoves = [];
    const depth = 2; // Fast (<30ms) & tactically solid (avoids blunders, spots captures/mates)

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const moving = copy[m.fr][m.fc];
      const savedDst = copy[m.tr][m.tc];
      copy[m.tr][m.tc] = moving;
      copy[m.fr][m.fc] = null;

      const val = -negamax(copy, depth - 1, -Infinity, Infinity, oppositeSide(side));

      copy[m.fr][m.fc] = moving;
      copy[m.tr][m.tc] = savedDst;

      if (val > bestScore) {
        bestScore = val;
        bestMoves = [m];
      } else if (val === bestScore) {
        bestMoves.push(m);
      }
    }

    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
  }

  return {
    ROWS,
    COLS,
    PIECE_LABELS,
    createInitialBoard,
    cloneBoard,
    sideOf,
    typeOf,
    oppositeSide,
    inBounds,
    inPalace,
    findGeneral,
    areGeneralsFacing,
    isInCheck,
    applyMove,
    getLegalMovesForPiece,
    getAllLegalMoves,
    evaluateGameState,
    pickBotMove,
  };
});
