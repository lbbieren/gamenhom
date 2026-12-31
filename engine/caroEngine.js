/**
 * Cờ Caro (Gomoku) — Pure Game Rules Engine & Tactical AI Bot (UMD)
 *
 * Board: flat array of length size * size with values: 0 (empty), 1 ('X'), 2 ('O')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CaroEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const DIRS = [
    [0, 1], // horizontal
    [1, 0], // vertical
    [1, 1], // diag down-right
    [1, -1], // diag down-left
  ];

  function createBoard(size = 15) {
    return new Array(size * size).fill(0);
  }

  function inBounds(r, c, size) {
    return r >= 0 && r < size && c >= 0 && c < size;
  }

  /**
   * Check whether placing `player` (1 or 2) at (row, col) wins the game.
   * Options:
   *   blockTwoEnds: boolean (true = Vietnamese rule: 5-in-a-row blocked on BOTH ends does NOT win)
   * Returns { won: boolean, line: Array<[row, col]> }
   */
  function checkWin(board, size, row, col, player, options = {}) {
    const { blockTwoEnds = true } = options;
    const opp = player === 1 ? 2 : 1;

    for (const [dr, dc] of DIRS) {
      const line = [[row, col]];

      // Forward direction
      let r = row + dr;
      let c = col + dc;
      while (inBounds(r, c, size) && board[r * size + c] === player) {
        line.push([r, c]);
        r += dr;
        c += dc;
      }
      const blockedForward = inBounds(r, c, size) && board[r * size + c] === opp;

      // Backward direction
      r = row - dr;
      c = col - dc;
      while (inBounds(r, c, size) && board[r * size + c] === player) {
        line.unshift([r, c]);
        r -= dr;
        c -= dc;
      }
      const blockedBackward = inBounds(r, c, size) && board[r * size + c] === opp;

      if (line.length >= 5) {
        if (blockTwoEnds && blockedForward && blockedBackward) {
          continue; // Chặn 2 đầu -> không thắng
        }
        return { won: true, line };
      }
    }

    return { won: false, line: [] };
  }

  function isBoardFull(board) {
    return board.every((v) => v !== 0);
  }

  /**
   * Evaluate how strong placing `player` at (row, col) is for heuristic AI.
   */
  function evaluateCell(board, size, row, col, player, blockTwoEnds) {
    const opp = player === 1 ? 2 : 1;
    let totalScore = 0;
    let openThrees = 0;
    let fours = 0;

    for (const [dr, dc] of DIRS) {
      let count = 1;
      let r = row + dr;
      let c = col + dc;
      while (inBounds(r, c, size) && board[r * size + c] === player) {
        count++;
        r += dr;
        c += dc;
      }
      const openF = inBounds(r, c, size) && board[r * size + c] === 0;
      const blockedF = inBounds(r, c, size) && board[r * size + c] === opp;

      r = row - dr;
      c = col - dc;
      while (inBounds(r, c, size) && board[r * size + c] === player) {
        count++;
        r -= dr;
        c -= dc;
      }
      const openB = inBounds(r, c, size) && board[r * size + c] === 0;
      const blockedB = inBounds(r, c, size) && board[r * size + c] === opp;

      const openEnds = (openF ? 1 : 0) + (openB ? 1 : 0);

      if (count >= 5) {
        if (!(blockTwoEnds && blockedF && blockedB)) {
          return 1000000; // Winning move!
        }
        continue;
      }
      if (count === 4) {
        if (openEnds === 2) {
          totalScore += 50000;
          fours++;
        } else if (openEnds === 1 && !blockTwoEnds) {
          totalScore += 8000;
          fours++;
        } else if (openEnds === 1) {
          totalScore += 6500;
          fours++;
        }
      } else if (count === 3) {
        if (openEnds === 2) {
          totalScore += 4200;
          openThrees++;
        } else if (openEnds === 1) {
          totalScore += 450;
        }
      } else if (count === 2) {
        if (openEnds === 2) totalScore += 220;
        else if (openEnds === 1) totalScore += 40;
      } else if (count === 1 && openEnds === 2) {
        totalScore += 10;
      }
    }

    // Bonus for forks (double open-3 or 4+3)
    if (fours >= 2) totalScore += 40000;
    else if (fours >= 1 && openThrees >= 1) totalScore += 30000;
    else if (openThrees >= 2) totalScore += 18000;

    return totalScore;
  }

  /**
   * Choose a smart tactical move for the AI Bot.
   * Returns { row, col } or null if board full.
   */
  function chooseBotMove(board, size, botPlayer, options = {}) {
    const { blockTwoEnds = true } = options;
    const opp = botPlayer === 1 ? 2 : 1;

    // Collect empty candidate cells within distance 2 of any existing stone
    const hasStone = board.some((v) => v !== 0);
    if (!hasStone) {
      const mid = Math.floor(size / 2);
      return { row: mid, col: mid };
    }

    const candidates = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (board[r * size + c] !== 0) continue;
        let near = false;
        for (let dr = -2; dr <= 2 && !near; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (inBounds(nr, nc, size) && board[nr * size + nc] !== 0) {
              near = true;
              break;
            }
          }
        }
        if (near) candidates.push([r, c]);
      }
    }

    if (candidates.length === 0) return null;

    const center = (size - 1) / 2;
    let bestMove = null;
    let bestScore = -Infinity;

    for (const [r, c] of candidates) {
      const attack = evaluateCell(board, size, r, c, botPlayer, blockTwoEnds);
      if (attack >= 1000000) return { row: r, col: c }; // Immediate win!

      const defend = evaluateCell(board, size, r, c, opp, blockTwoEnds);
      // Slightly prefer center tie-breaker + prioritize blocking immediate opponent win
      const centerBonus = (size - (Math.abs(r - center) + Math.abs(c - center))) * 0.5;
      const score = attack * 1.05 + defend * 1.12 + centerBonus + Math.random() * 2;
      if (score > bestScore) {
        bestScore = score;
        bestMove = { row: r, col: c };
      }
    }

    return bestMove;
  }

  return {
    createBoard,
    checkWin,
    isBoardFull,
    chooseBotMove,
  };
});
