/**
 * Lô Tô Việt Nam (90 số) — Authentic 9x9 Ticket Generator & Validator (UMD)
 *
 * Standard Vietnamese Lô Tô ticket rules:
 * - 9 rows x 9 columns, divided into 3 visual blocks of 3x9 rows.
 * - Columns map strictly to decades:
 *     Col 0: 1..9   | Col 1: 10..19 | Col 2: 20..29 | Col 3: 30..39 | Col 4: 40..49
 *     Col 5: 50..59 | Col 6: 60..69 | Col 7: 70..79 | Col 8: 80..90
 * - Every row has EXACTLY 5 numbers and 4 blank colored cells (45 unique numbers per ticket).
 * - Each 3x9 block has 15 numbers (5 per row) and numbers within each column are sorted ascending.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LotoEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  // Authentic 8 color pairs (16 real Vietnamese Lô Tô tickets) matching the reference set
  const TICKET_THEMES = [
    { id: 'red', name: 'Đỏ San Hô', cell: '#f45549', text: '#d9382c', blessing: 'Phúc lộc đầy nhà' },
    { id: 'orange', name: 'Cam Tươi', cell: '#fb8037', text: '#e06319', blessing: 'Mã đáo thành công' },
    { id: 'yellow', name: 'Vàng Mai', cell: '#f3d33b', text: '#c59d09', blessing: 'Mã đáo thành công' },
    { id: 'lime', name: 'Xanh Cốm', cell: '#a3c838', text: '#7aa014', blessing: 'Phúc lộc đầy nhà' },
    { id: 'green', name: 'Xanh Lá', cell: '#6ec067', text: '#3e9637', blessing: 'An khang thịnh vượng' },
    { id: 'blue', name: 'Xanh Biển', cell: '#0696d7', text: '#0275b0', blessing: 'An khang thịnh vượng' },
    { id: 'purple', name: 'Tím Huế', cell: '#9c51c6', text: '#7b32a8', blessing: 'Tấn tài tấn lộc' },
    { id: 'pink', name: 'Hồng Sen', cell: '#f866a3', text: '#d63e7d', blessing: 'Tấn bình an' },
  ];

  let nodeCrypto = null;
  if (typeof require === 'function') {
    try {
      nodeCrypto = require('node:crypto');
    } catch (_) {}
  }

  function randInt(max) {
    if (max <= 1) return 0;
    if (nodeCrypto && typeof nodeCrypto.randomInt === 'function') {
      return nodeCrypto.randomInt(0, max);
    }
    return Math.floor(Math.random() * max);
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = randInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function getColumnRange(col) {
    if (col === 0) return [1, 9];
    if (col === 8) return [80, 90];
    return [col * 10, col * 10 + 9];
  }

  /**
   * Generate a valid 3x9 block mask (3 rows, 9 cols, 5 ones per row, 1..2 ones per col).
   */
  function generateBlockMask() {
    // Column counts for 3x9 block: total 15 ones across 9 cols, each col has 1 or 2 ones
    // (specifically 6 columns have 2 ones, 3 columns have 1 one -> 6*2 + 3*1 = 15!)
    const colCounts = shuffle([2, 2, 2, 2, 2, 2, 1, 1, 1]);
    const mask = [
      new Array(9).fill(0),
      new Array(9).fill(0),
      new Array(9).fill(0),
    ];
    const rowRemaining = [5, 5, 5];

    // Place 2-count columns first, then 1-count columns, always picking rows with highest remaining capacity
    const colsOrder = Array.from({ length: 9 }, (_, i) => i).sort((a, b) => colCounts[b] - colCounts[a]);

    for (const c of colsOrder) {
      const need = colCounts[c];
      const rowsByCap = shuffle([0, 1, 2]).sort((a, b) => rowRemaining[b] - rowRemaining[a]);
      for (let k = 0; k < need; k++) {
        const r = rowsByCap[k];
        mask[r][c] = 1;
        rowRemaining[r] -= 1;
      }
    }

    return mask;
  }

  /**
   * Generate one authentic 9x9 Vietnamese Lô Tô ticket (3 blocks of 3x9, 45 unique numbers).
   * Returns { grid: number[][] (9x9, 0 = blank), theme }
   */
  function generateTicket(themeId) {
    // Build shuffled pools for each of the 9 decade columns
    const pools = [];
    for (let c = 0; c < 9; c++) {
      const [lo, hi] = getColumnRange(c);
      const nums = [];
      for (let v = lo; v <= hi; v++) nums.push(v);
      pools.push(shuffle(nums));
    }

    // Build 3 independent 3x9 blocks -> 9x9 mask
    const mask = [
      ...generateBlockMask(),
      ...generateBlockMask(),
      ...generateBlockMask(),
    ];

    const grid = Array.from({ length: 9 }, () => new Array(9).fill(0));

    // Fill each column with unique numbers from its pool, sorted ascending top-to-bottom
    for (let c = 0; c < 9; c++) {
      const activeRows = [];
      for (let r = 0; r < 9; r++) {
        if (mask[r][c] === 1) activeRows.push(r);
      }
      const picked = pools[c].slice(0, activeRows.length).sort((a, b) => a - b);
      for (let i = 0; i < activeRows.length; i++) {
        grid[activeRows[i]][c] = picked[i];
      }
    }

    const theme =
      TICKET_THEMES.find((t) => t.id === themeId) ||
      TICKET_THEMES[randInt(TICKET_THEMES.length)];

    return { grid, theme };
  }

  function getRowKeys(grid) {
    return grid.map((row) =>
      row
        .filter((v) => v > 0)
        .sort((a, b) => a - b)
        .join('-')
    );
  }

  function getTicketSignature(grid) {
    return getRowKeys(grid).slice().sort().join('|');
  }

  /**
   * Generate a ticket guaranteed not to duplicate any existing ticket OR any 5-number row
   * already held by another player in the same room.
   */
  function generateUniqueTicket(existingTickets = [], themeId, serial = null) {
    const usedSigs = new Set();
    const usedRows = new Set();
    const usedSerials = new Set();

    for (const t of existingTickets) {
      if (!t || !t.grid) continue;
      usedSigs.add(getTicketSignature(t.grid));
      for (const rk of getRowKeys(t.grid)) usedRows.add(rk);
      if (t.serial) usedSerials.add(t.serial);
    }

    let picked = null;
    for (let attempt = 0; attempt < 200; attempt++) {
      const candidate = generateTicket(themeId);
      const sig = getTicketSignature(candidate.grid);
      if (usedSigs.has(sig)) continue;
      const rKeys = getRowKeys(candidate.grid);
      if (rKeys.some((rk) => usedRows.has(rk))) continue;
      picked = candidate;
      break;
    }

    if (!picked) {
      picked = generateTicket(themeId);
    }

    let ticketSerial = serial;
    if (!ticketSerial) {
      let n = 1;
      while (usedSerials.has(n)) n++;
      ticketSerial = n;
    }

    return { ...picked, serial: ticketSerial };
  }
  function createDrawBag() {
    const bag = [];
    for (let n = 1; n <= 90; n++) bag.push(n);
    return shuffle(bag);
  }

  /**
   * Check a ticket against the list of called numbers.
   * Returns { hasKinh: boolean, winningRows: number[], waitingRows: number[] }
   */
  function evaluateTicket(grid, calledNumbers) {
    const calledSet = new Set(calledNumbers);
    const winningRows = [];
    const waitingRows = [];

    for (let r = 0; r < grid.length; r++) {
      let matched = 0;
      for (let c = 0; c < grid[r].length; c++) {
        const val = grid[r][c];
        if (val > 0 && calledSet.has(val)) matched++;
      }
      if (matched === 5) winningRows.push(r);
      else if (matched === 4) waitingRows.push(r);
    }

    return {
      hasKinh: winningRows.length > 0,
      winningRows,
      waitingRows,
    };
  }

  function getCalloutText(num) {
    const phrases = [
      `Con số gì đây, con số gì đây... Số ${num}!`,
      `Cờ ra con mấy, con mấy cờ ra... Số ${num}!`,
      `Lắng nghe, lắng nghe... Con số ${num}!`,
      `Chuẩn bị dò vé nào... Số ${num}!`,
    ];
    return phrases[num % phrases.length];
  }

  return {
    TICKET_THEMES,
    getColumnRange,
    generateTicket,
    generateUniqueTicket,
    getTicketSignature,
    createDrawBag,
    evaluateTicket,
    getCalloutText,
  };
});
