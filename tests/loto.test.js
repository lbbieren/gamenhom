const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../engine/lotoEngine');

test('LotoEngine generates authentic 9x9 tickets (5 numbers/row, exact decade columns, 45 unique numbers)', () => {
  for (let sample = 0; sample < 20; sample++) {
    const { grid } = L.generateTicket();
    assert.equal(grid.length, 9);

    const seen = new Set();
    for (let r = 0; r < 9; r++) {
      assert.equal(grid[r].length, 9);
      let rowCount = 0;
      for (let c = 0; c < 9; c++) {
        const v = grid[r][c];
        if (v !== 0) {
          rowCount++;
          const [lo, hi] = L.getColumnRange(c);
          assert.ok(v >= lo && v <= hi, `Value ${v} out of range [${lo},${hi}] for col ${c}`);
          assert.equal(seen.has(v), false, `Duplicate number ${v} on ticket`);
          seen.add(v);
        }
      }
      assert.equal(rowCount, 5, `Row ${r} must have exactly 5 numbers`);
    }
    assert.equal(seen.size, 45);

    // Check ascending order within each column
    for (let c = 0; c < 9; c++) {
      let prev = 0;
      for (let r = 0; r < 9; r++) {
        if (grid[r][c] !== 0) {
          assert.ok(grid[r][c] > prev, `Column ${c} must be strictly ascending`);
          prev = grid[r][c];
        }
      }
    }
  }
});

test('LotoEngine evaluateTicket detects waiting (4/5) and Kinh (5/5) rows accurately', () => {
  const { grid } = L.generateTicket();
  const row0Nums = grid[0].filter((v) => v > 0);
  assert.equal(row0Nums.length, 5);

  const waitCheck = L.evaluateTicket(grid, row0Nums.slice(0, 4));
  assert.equal(waitCheck.hasKinh, false);
  assert.ok(waitCheck.waitingRows.includes(0));

  const winCheck = L.evaluateTicket(grid, row0Nums);
  assert.equal(winCheck.hasKinh, true);
  assert.ok(winCheck.winningRows.includes(0));
});

test('LotoEngine generateUniqueTicket produces 16 distinct tickets with zero duplicate 5-number rows', () => {
  const tickets = [];
  const allRowKeys = new Set();
  const allSigs = new Set();

  for (let i = 0; i < 16; i++) {
    const t = L.generateUniqueTicket(tickets);
    tickets.push(t);
    const sig = L.getTicketSignature(t.grid);
    assert.equal(allSigs.has(sig), false, 'Duplicate ticket signature found');
    allSigs.add(sig);

    for (const row of t.grid) {
      const rk = row.filter((v) => v > 0).sort((a, b) => a - b).join('-');
      assert.equal(allRowKeys.has(rk), false, `Duplicate 5-number row found: ${rk}`);
      allRowKeys.add(rk);
    }
  }
  assert.equal(tickets.length, 16);
});
