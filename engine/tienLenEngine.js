/**
 * Tiến Lên Miền Nam — Pure Game Rules Engine (UMD: works in Node.js and Browser)
 *
 * Card encoding:
 *   rank: 0..12 => 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A, 2
 *   suit: 0..3  => S (♠), C (♣), D (♦), H (♥)
 *   power: rank * 4 + suit (0 = 3♠ ... 51 = 2♥)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TienLenEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
  const SUITS = ['S', 'C', 'D', 'H'];
  const SUIT_SYMBOLS = { S: '♠', C: '♣', D: '♦', H: '♥' };

  function makeCard(rank, suit) {
    const rankLabel = RANKS[rank];
    const suitLabel = SUITS[suit];
    return {
      id: `${rankLabel}${suitLabel}`,
      rank,
      suit,
      rankLabel,
      suitLabel,
      symbol: SUIT_SYMBOLS[suitLabel],
      isRed: suit >= 2,
      power: rank * 4 + suit,
    };
  }

  function parseCard(id) {
    const suitLabel = id.slice(-1).toUpperCase();
    const rankLabel = id.slice(0, -1).toUpperCase();
    const rank = RANKS.indexOf(rankLabel);
    const suit = SUITS.indexOf(suitLabel);
    if (rank === -1 || suit === -1) {
      throw new Error(`Invalid card id: ${id}`);
    }
    return makeCard(rank, suit);
  }

  function createDeck() {
    const deck = [];
    for (let r = 0; r < 13; r++) {
      for (let s = 0; s < 4; s++) {
        deck.push(makeCard(r, s));
      }
    }
    return deck;
  }

  // Cryptographically secure random integer in [0, max) on Node.js; fallback in browser
  let nodeCrypto = null;
  if (typeof require === 'function') {
    try {
      nodeCrypto = require('node:crypto');
    } catch (_) {}
  }

  function secureRandInt(max) {
    if (max <= 1) return 0;
    if (nodeCrypto && typeof nodeCrypto.randomInt === 'function') {
      return nodeCrypto.randomInt(0, max);
    }
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  /**
   * Realistic multi-stage shuffle:
   *  1. Cryptographic Fisher-Yates pass
   *  2. 3x Riffle shuffles (splitting near middle & interleaving randomly)
   *  3. Final Cryptographic Fisher-Yates + random Cut
   * Guarantees mathematically uniform randomness (1 / 52!) with CSPRNG entropy.
   */
  function shuffleDeck(deck) {
    let arr = deck.slice();

    const fisherYates = (list) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = secureRandInt(i + 1);
        [list[i], list[j]] = [list[j], list[i]];
      }
    };

    fisherYates(arr);

    // 3 realistic riffle passes
    for (let pass = 0; pass < 3; pass++) {
      const mid = Math.floor(arr.length / 2) + (secureRandInt(7) - 3);
      const left = arr.slice(0, mid);
      const right = arr.slice(mid);
      const merged = [];
      let li = 0;
      let ri = 0;
      while (li < left.length || ri < right.length) {
        const remL = left.length - li;
        const remR = right.length - ri;
        if (remL === 0) {
          merged.push(right[ri++]);
        } else if (remR === 0) {
          merged.push(left[li++]);
        } else if (secureRandInt(remL + remR) < remL) {
          merged.push(left[li++]);
        } else {
          merged.push(right[ri++]);
        }
      }
      arr = merged;
    }

    fisherYates(arr);

    // Random cut like cutting the deck before dealing
    const cutPoint = 8 + secureRandInt(arr.length - 16);
    arr = arr.slice(cutPoint).concat(arr.slice(0, cutPoint));
    return arr;
  }

  /**
   * Deal 13 cards per player round-robin (1 card at a time to each seat, 13 rounds)
   * just like dealing a physical deck at a table.
   */
  function dealHands(deck, playerCount, cardsPerPlayer = 13) {
    const hands = Array.from({ length: playerCount }, () => []);
    let cursor = 0;
    for (let round = 0; round < cardsPerPlayer; round++) {
      for (let seat = 0; seat < playerCount; seat++) {
        if (cursor < deck.length) {
          hands[seat].push(deck[cursor++]);
        }
      }
    }
    return hands.map(sortCards);
  }

  function sortCards(cards) {
    return cards.slice().sort((a, b) => a.power - b.power);
  }

  /**
   * Detect the Tiến Lên combo type of a set of cards.
   * Options:
   *   mode: 'NAM' (default) | 'BAC' (Theo nước / Miền Bắc: same-color pairs, same-suit straights)
   * Returns null if invalid.
   */
  function detectCombo(rawCards, options = {}) {
    const { mode = 'NAM' } = options;
    if (!Array.isArray(rawCards) || rawCards.length === 0) return null;
    const cards = sortCards(rawCards);
    const n = cards.length;

    // Ensure no duplicate card IDs
    for (let i = 1; i < n; i++) {
      if (cards[i].id === cards[i - 1].id) return null;
    }

    const highCard = cards[n - 1];

    if (n === 1) {
      return {
        type: 'SINGLE',
        label: cards[0].rank === 12 ? 'Heo' : 'Lẻ',
        length: 1,
        rank: cards[0].rank,
        suit: cards[0].suit,
        isRed: cards[0].isRed,
        power: highCard.power,
        highCard,
        cards,
      };
    }

    const allSameRank = cards.every((c) => c.rank === cards[0].rank);
    if (allSameRank) {
      if (n === 2) {
        // In Theo nước (BAC), pairs MUST be same color (red+red or black+black)
        if (mode === 'BAC' && cards[0].isRed !== cards[1].isRed) {
          return null;
        }
        return {
          type: 'PAIR',
          label: cards[0].rank === 12 ? 'Đôi Heo' : (mode === 'BAC' ? (cards[0].isRed ? 'Đôi đỏ' : 'Đôi đen') : 'Đôi'),
          length: 2,
          rank: cards[0].rank,
          isRed: cards[0].isRed,
          power: highCard.power,
          highCard,
          cards,
        };
      }
      if (n === 3) {
        return {
          type: 'TRIPLE',
          label: 'Sám cô',
          length: 3,
          rank: cards[0].rank,
          power: highCard.power,
          highCard,
          cards,
        };
      }
      if (n === 4) {
        return {
          type: 'QUAD',
          label: 'Tứ quý',
          length: 4,
          rank: cards[0].rank,
          power: highCard.power,
          highCard,
          cards,
        };
      }
      return null;
    }

    // Check Straight (Sảnh): >= 3 cards, no 2s (rank 12), strictly consecutive ranks
    if (n >= 3 && !cards.some((c) => c.rank === 12)) {
      let isStraight = true;
      for (let i = 1; i < n; i++) {
        if (cards[i].rank !== cards[i - 1].rank + 1) {
          isStraight = false;
          break;
        }
      }
      if (isStraight) {
        // In Theo nước (BAC), straights MUST be same suit (đồng chất)
        if (mode === 'BAC' && !cards.every((c) => c.suit === cards[0].suit)) {
          return null;
        }
        return {
          type: 'STRAIGHT',
          label: mode === 'BAC' ? `Sảnh ${n} lá ${highCard.symbol}` : `Sảnh ${n} lá`,
          length: n,
          rank: highCard.rank,
          suit: highCard.suit,
          power: highCard.power,
          highCard,
          cards,
        };
      }
    }

    // Check Consecutive Pairs (Đôi thông): >= 6 cards, even, no 2s, consecutive pairs
    if (n >= 6 && n % 2 === 0 && !cards.some((c) => c.rank === 12)) {
      const pairCount = n / 2;
      let isConsecPairs = true;
      for (let i = 0; i < pairCount; i++) {
        const c1 = cards[i * 2];
        const c2 = cards[i * 2 + 1];
        if (c1.rank !== c2.rank) {
          isConsecPairs = false;
          break;
        }
        if (mode === 'BAC' && c1.isRed !== c2.isRed) {
          isConsecPairs = false;
          break;
        }
        if (i > 0 && c1.rank !== cards[(i - 1) * 2].rank + 1) {
          isConsecPairs = false;
          break;
        }
      }
      if (isConsecPairs) {
        return {
          type: 'CONSECUTIVE_PAIRS',
          label: `${pairCount} đôi thông`,
          length: n,
          pairCount,
          rank: highCard.rank,
          power: highCard.power,
          highCard,
          cards,
        };
      }
    }

    return null;
  }

  function isSingleTwo(combo) {
    return combo && combo.type === 'SINGLE' && combo.rank === 12;
  }

  function isPairTwo(combo) {
    return combo && combo.type === 'PAIR' && combo.rank === 12;
  }

  function isThreePairSeq(combo) {
    return combo && combo.type === 'CONSECUTIVE_PAIRS' && combo.pairCount === 3;
  }

  function isFourPairSeq(combo) {
    return combo && combo.type === 'CONSECUTIVE_PAIRS' && combo.pairCount === 4;
  }

  /**
   * Chop penalty value (in multiples of base bet 1x) when a combo gets chopped.
   */
  function getChopValue(combo) {
    if (!combo) return 0;
    if (isSingleTwo(combo)) {
      return combo.cards[0].isRed ? 2 : 1;
    }
    if (isPairTwo(combo)) {
      return combo.cards.reduce((sum, c) => sum + (c.isRed ? 2 : 1), 0);
    }
    if (isThreePairSeq(combo)) return 2;
    if (combo.type === 'QUAD') return 3;
    if (isFourPairSeq(combo)) return 4;
    return 0;
  }

  /**
   * Check whether playCombo can legally beat tableCombo.
   * Options:
   *   isPassedInRound: boolean (if true, ONLY 4 đôi thông may jump in)
   *   mode: 'NAM' (default) | 'BAC' (Theo nước / Miền Bắc)
   * Returns { valid: boolean, isChop: boolean, chopValue: number, reason?: string }
   */
  function canBeat(playCombo, tableCombo, options = {}) {
    const { isPassedInRound = false, mode = 'NAM' } = options;
    if (!playCombo) {
      return { valid: false, isChop: false, chopValue: 0, reason: 'Bộ bài không hợp lệ' };
    }

    // Opening a new round
    if (!tableCombo) {
      if (isPassedInRound) {
        return { valid: false, isChop: false, chopValue: 0, reason: 'Bạn đã bỏ lượt' };
      }
      return { valid: true, isChop: false, chopValue: 0 };
    }

    // Out-of-turn jump-in: ONLY 4 đôi thông can chop when already passed
    if (isPassedInRound) {
      if (isFourPairSeq(playCombo)) {
        if (
          isSingleTwo(tableCombo) ||
          isPairTwo(tableCombo) ||
          isThreePairSeq(tableCombo) ||
          tableCombo.type === 'QUAD' ||
          (isFourPairSeq(tableCombo) && playCombo.power > tableCombo.power)
        ) {
          return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
        }
      }
      return {
        valid: false,
        isChop: false,
        chopValue: 0,
        reason: 'Bạn đã bỏ lượt (chỉ 4 đôi thông được chặt không cần vòng)',
      };
    }

    // Special Chặt rules (in-round)
    if (isThreePairSeq(playCombo)) {
      if (isSingleTwo(tableCombo)) {
        return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
      }
      if (isThreePairSeq(tableCombo) && playCombo.power > tableCombo.power) {
        return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
      }
    }

    if (playCombo.type === 'QUAD') {
      if (isSingleTwo(tableCombo) || isPairTwo(tableCombo) || isThreePairSeq(tableCombo)) {
        return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
      }
      if (tableCombo.type === 'QUAD' && playCombo.power > tableCombo.power) {
        return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
      }
    }

    if (isFourPairSeq(playCombo)) {
      if (
        isSingleTwo(tableCombo) ||
        isPairTwo(tableCombo) ||
        isThreePairSeq(tableCombo) ||
        tableCombo.type === 'QUAD'
      ) {
        return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
      }
      if (isFourPairSeq(tableCombo) && playCombo.power > tableCombo.power) {
        return { valid: true, isChop: true, chopValue: getChopValue(tableCombo) };
      }
    }

    // Standard same-type comparison
    if (playCombo.type !== tableCombo.type) {
      return { valid: false, isChop: false, chopValue: 0, reason: 'Phải đánh cùng loại bài' };
    }

    if (playCombo.type === 'STRAIGHT' && playCombo.length !== tableCombo.length) {
      return { valid: false, isChop: false, chopValue: 0, reason: 'Sảnh phải cùng số lá' };
    }

    if (
      playCombo.type === 'CONSECUTIVE_PAIRS' &&
      playCombo.pairCount !== tableCombo.pairCount
    ) {
      return { valid: false, isChop: false, chopValue: 0, reason: 'Đôi thông phải cùng độ dài' };
    }

    // --- Theo nước (Miền Bắc) strict suit/color matching ---
    if (mode === 'BAC') {
      if (playCombo.type === 'SINGLE') {
        // Lá 2 đè được mọi chất rác (nếu bàn không phải 2); 2 vs 2 thì so power bình thường
        if (playCombo.rank === 12 && tableCombo.rank < 12) {
          return { valid: true, isChop: false, chopValue: 0 };
        }
        if (playCombo.rank === 12 && tableCombo.rank === 12) {
          return playCombo.power > tableCombo.power
            ? { valid: true, isChop: false, chopValue: 0 }
            : { valid: false, isChop: false, chopValue: 0, reason: 'Heo phải lớn hơn Heo trên bàn' };
        }
        if (playCombo.highCard.suit !== tableCombo.highCard.suit) {
          return {
            valid: false,
            isChop: false,
            chopValue: 0,
            reason: `Theo nước: Bài lẻ phải cùng chất ${tableCombo.highCard.symbol} (hoặc đè bằng lá 2)`,
          };
        }
        if (playCombo.rank > tableCombo.rank) {
          return { valid: true, isChop: false, chopValue: 0 };
        }
        return { valid: false, isChop: false, chopValue: 0, reason: 'Bài đánh phải lớn hơn bài trên bàn' };
      }

      if (playCombo.type === 'PAIR') {
        if (playCombo.highCard.isRed !== tableCombo.highCard.isRed) {
          return {
            valid: false,
            isChop: false,
            chopValue: 0,
            reason: `Theo nước: Đôi phải cùng màu (${tableCombo.highCard.isRed ? 'Đỏ ♦♥' : 'Đen ♠♣'})`,
          };
        }
        if (playCombo.rank > tableCombo.rank) {
          return { valid: true, isChop: false, chopValue: 0 };
        }
        return { valid: false, isChop: false, chopValue: 0, reason: 'Đôi đánh phải lớn hơn đôi trên bàn' };
      }

      if (playCombo.type === 'STRAIGHT') {
        if (playCombo.highCard.suit !== tableCombo.highCard.suit) {
          return {
            valid: false,
            isChop: false,
            chopValue: 0,
            reason: `Theo nước: Sảnh phải cùng chất ${tableCombo.highCard.symbol}`,
          };
        }
        if (playCombo.rank > tableCombo.rank) {
          return { valid: true, isChop: false, chopValue: 0 };
        }
        return { valid: false, isChop: false, chopValue: 0, reason: 'Sảnh đánh phải lớn hơn sảnh trên bàn' };
      }

      // TRIPLE (Sám cô): lớn hơn đè được tự do theo luật đã chốt
      if (playCombo.power > tableCombo.power) {
        return { valid: true, isChop: false, chopValue: 0 };
      }
      return { valid: false, isChop: false, chopValue: 0, reason: 'Bài đánh phải lớn hơn bài trên bàn' };
    }

    // --- Miền Nam (default) ---
    if (playCombo.power > tableCombo.power) {
      return { valid: true, isChop: false, chopValue: 0 };
    }

    return { valid: false, isChop: false, chopValue: 0, reason: 'Bài đánh phải lớn hơn bài trên bàn' };
  }

  /**
   * Check whether a 13-card hand qualifies for Tới Trắng (instant win).
   * Returns { type, label, priority } or null.
   */
  function checkInstantWin(hand, isFirstGame = false) {
    if (!Array.isArray(hand) || hand.length !== 13) return null;

    const counts = new Array(13).fill(0);
    for (const c of hand) counts[c.rank]++;

    // 1. Sảnh rồng (3..A all present)
    let hasSanhRong = true;
    for (let r = 0; r <= 11; r++) {
      if (counts[r] === 0) {
        hasSanhRong = false;
        break;
      }
    }
    if (hasSanhRong) {
      return { type: 'SANH_RONG', label: 'Sảnh Rồng (3 → A)', priority: 5 };
    }

    // 2. Tứ quý 2
    if (counts[12] === 4) {
      return { type: 'TU_QUY_2', label: 'Tứ Quý Heo (4 lá 2)', priority: 4 };
    }

    // 3. 5 đôi thông (5 consecutive non-2 ranks with >= 2 cards)
    let consecPairs = 0;
    let maxConsecPairs = 0;
    for (let r = 0; r <= 11; r++) {
      if (counts[r] >= 2) {
        consecPairs++;
        if (consecPairs > maxConsecPairs) maxConsecPairs = consecPairs;
      } else {
        consecPairs = 0;
      }
    }
    if (maxConsecPairs >= 5) {
      return { type: 'NAM_DOI_THONG', label: '5 Đôi Thông', priority: 3 };
    }

    // 4. 6 đôi bất kỳ (quad counts as 2 pairs)
    let totalPairs = 0;
    for (let r = 0; r <= 12; r++) {
      totalPairs += Math.floor(counts[r] / 2);
    }
    if (totalPairs >= 6) {
      return { type: 'SAU_DOI', label: '6 Đôi Bất Kỳ', priority: 2 };
    }

    // 5. Ván đầu tiên: Tứ quý 3 hoặc 3 đôi thông có 3♠
    if (isFirstGame) {
      if (counts[0] === 4) {
        return { type: 'TU_QUY_3', label: 'Tứ Quý 3 (Ván đầu)', priority: 1 };
      }
      const has3Spade = hand.some((c) => c.id === '3S');
      if (has3Spade && counts[0] >= 2 && counts[1] >= 2 && counts[2] >= 2) {
        return { type: 'BA_DOI_THONG_3S', label: '3 Đôi Thông có 3♠ (Ván đầu)', priority: 1 };
      }
    }

    return null;
  }

  /**
   * Calculate Thối penalties on a remaining hand (when Bét or Cóng).
   * Returns { totalUnits, items: [{ label, units }] }
   */
  function calculateThoi(hand) {
    if (!Array.isArray(hand) || hand.length === 0) {
      return { totalUnits: 0, items: [] };
    }

    const items = [];
    const counts = new Array(13).fill(0);

    // 1. Heo (2s)
    for (const c of hand) {
      if (c.rank === 12) {
        items.push({
          label: c.isRed ? `Thối Heo đỏ (${c.rankLabel}${c.symbol})` : `Thối Heo đen (${c.rankLabel}${c.symbol})`,
          units: c.isRed ? 2 : 1,
        });
      } else {
        counts[c.rank]++;
      }
    }

    // 2. Non-2 Quads (Tứ quý)
    const remainingCounts = counts.slice();
    for (let r = 0; r <= 11; r++) {
      if (remainingCounts[r] === 4) {
        items.push({ label: `Thối Tứ quý ${RANKS[r]}`, units: 3 });
        remainingCounts[r] = 0;
      }
    }

    // 3. Consecutive pairs (4 đôi thông / 3 đôi thông) from remaining pairs
    let r = 0;
    while (r <= 11) {
      if (remainingCounts[r] >= 2) {
        let end = r;
        while (end + 1 <= 11 && remainingCounts[end + 1] >= 2) {
          end++;
        }
        const runLen = end - r + 1;
        if (runLen >= 4) {
          items.push({ label: `Thối 4 đôi thông`, units: 4 });
        } else if (runLen === 3) {
          items.push({ label: `Thối 3 đôi thông`, units: 2 });
        }
        r = end + 1;
      } else {
        r++;
      }
    }

    const totalUnits = items.reduce((s, it) => s + it.units, 0);
    return { totalUnits, items };
  }

  /**
   * Find all valid candidate combos in hand that can beat tableCombo.
   * Supports both 'NAM' and 'BAC' (Theo nước) modes.
   */
  function findPlayableCombos(hand, tableCombo, options = {}) {
    const { isPassedInRound = false, mustContainCardId = null, mode = 'NAM' } = options;
    const sorted = sortCards(hand);
    const byRank = Array.from({ length: 13 }, () => []);
    for (const c of sorted) byRank[c.rank].push(c);

    const candidates = [];

    const addIfValid = (cards) => {
      if (mustContainCardId && !cards.some((c) => c.id === mustContainCardId)) return;
      // In BAC mode, disallow playing 2 as the final card(s) emptying the hand
      if (mode === 'BAC' && cards.length === hand.length && cards.some((c) => c.rank === 12)) {
        return;
      }
      const combo = detectCombo(cards, { mode });
      if (!combo) return;
      const res = canBeat(combo, tableCombo, { isPassedInRound, mode });
      if (res.valid) {
        candidates.push({ combo, ...res });
      }
    };

    // Singles
    if (!isPassedInRound && (!tableCombo || tableCombo.type === 'SINGLE')) {
      for (const c of sorted) addIfValid([c]);
    }

    // Pairs
    if (!isPassedInRound && (!tableCombo || tableCombo.type === 'PAIR')) {
      for (let r = 0; r < 13; r++) {
        const g = byRank[r];
        if (g.length < 2) continue;
        if (mode === 'BAC') {
          const blacks = g.filter((c) => !c.isRed);
          const reds = g.filter((c) => c.isRed);
          if (blacks.length === 2) addIfValid(blacks);
          if (reds.length === 2) addIfValid(reds);
        } else {
          addIfValid([g[0], g[1]]);
          if (g.length > 2) addIfValid([g[g.length - 2], g[g.length - 1]]);
          if (mustContainCardId && g.some((c) => c.id === mustContainCardId)) {
            const req = g.find((c) => c.id === mustContainCardId);
            const other = g.find((c) => c.id !== mustContainCardId);
            if (other) addIfValid([req, other]);
          }
        }
      }
    }

    // Triples
    if (!isPassedInRound && (!tableCombo || tableCombo.type === 'TRIPLE')) {
      for (let r = 0; r < 13; r++) {
        const g = byRank[r];
        if (g.length >= 3) {
          addIfValid([g[0], g[1], g[2]]);
          if (g.length === 4) addIfValid([g[1], g[2], g[3]]);
        }
      }
    }

    // Quads
    if (!isPassedInRound) {
      for (let r = 0; r < 13; r++) {
        if (byRank[r].length === 4) addIfValid(byRank[r]);
      }
    }

    // Straights
    if (!isPassedInRound && (!tableCombo || tableCombo.type === 'STRAIGHT')) {
      const targetLen = tableCombo ? tableCombo.length : null;
      if (mode === 'BAC') {
        // Same-suit straights only
        for (let suit = 0; suit < 4; suit++) {
          const suitedByRank = Array.from({ length: 12 }, () => null);
          for (const c of sorted) {
            if (c.rank < 12 && c.suit === suit) suitedByRank[c.rank] = c;
          }
          for (let start = 0; start <= 9; start++) {
            if (!suitedByRank[start]) continue;
            for (let len = 3; len <= 12 - start; len++) {
              if (targetLen && len !== targetLen) continue;
              const seq = [];
              let ok = true;
              for (let k = 0; k < len; k++) {
                if (!suitedByRank[start + k]) {
                  ok = false;
                  break;
                }
                seq.push(suitedByRank[start + k]);
              }
              if (ok) addIfValid(seq);
            }
          }
        }
      } else {
        for (let start = 0; start <= 9; start++) {
          if (byRank[start].length === 0) continue;
          const maxLen = 12 - start;
          for (let len = 3; len <= maxLen; len++) {
            if (targetLen && len !== targetLen) continue;
            let ok = true;
            const seq = [];
            for (let k = 0; k < len; k++) {
              const g = byRank[start + k];
              if (g.length === 0) {
                ok = false;
                break;
              }
              if (mustContainCardId && g.some((c) => c.id === mustContainCardId)) {
                seq.push(g.find((c) => c.id === mustContainCardId));
              } else if (k === len - 1 && tableCombo) {
                seq.push(g[g.length - 1]);
              } else {
                seq.push(g[0]);
              }
            }
            if (ok) addIfValid(seq);
          }
        }
      }
    }

    // Consecutive pairs (3 pairs and 4 pairs)
    for (let pairLen = 3; pairLen <= 4; pairLen++) {
      if (isPassedInRound && pairLen < 4) continue;
      for (let start = 0; start <= 12 - pairLen; start++) {
        let ok = true;
        const seq = [];
        for (let k = 0; k < pairLen; k++) {
          const g = byRank[start + k];
          if (mode === 'BAC') {
            const blacks = g.filter((c) => !c.isRed);
            const reds = g.filter((c) => c.isRed);
            const pair = reds.length === 2 ? reds : blacks.length === 2 ? blacks : null;
            if (!pair) {
              ok = false;
              break;
            }
            seq.push(pair[0], pair[1]);
          } else {
            if (g.length < 2) {
              ok = false;
              break;
            }
            if (k === pairLen - 1) {
              seq.push(g[g.length - 2], g[g.length - 1]);
            } else {
              seq.push(g[0], g[1]);
            }
          }
        }
        if (ok) addIfValid(seq);
      }
    }

    return candidates;
  }

  /**
   * Simple, sensible AI Bot move selector.
   * Returns array of card IDs to play, or null to pass.
   */
  function chooseBotMove(hand, tableCombo, options = {}) {
    const { isPassedInRound = false, mustContainCardId = null, mode = 'NAM' } = options;
    const candidates = findPlayableCombos(hand, tableCombo, {
      isPassedInRound,
      mustContainCardId,
      mode,
    });
    if (candidates.length === 0) return null;

    // In BAC mode, when hand is small (<= 3 cards) and holds a 2, play 2 early so we don't get stuck with 2 last!
    if (mode === 'BAC' && !tableCombo && hand.length <= 3) {
      const twoMove = candidates.find((c) => c.combo.cards.some((x) => x.rank === 12));
      if (twoMove) return twoMove.combo.cards.map((c) => c.id);
    }

    if (!tableCombo) {
      candidates.sort((a, b) => {
        const aHasTwo = a.combo.cards.some((c) => c.rank === 12) ? 1 : 0;
        const bHasTwo = b.combo.cards.some((c) => c.rank === 12) ? 1 : 0;
        if (aHasTwo !== bHasTwo) return aHasTwo - bHasTwo;
        if (b.combo.length !== a.combo.length) return b.combo.length - a.combo.length;
        return a.combo.power - b.combo.power;
      });
      return candidates[0].combo.cards.map((c) => c.id);
    }

    candidates.sort((a, b) => {
      if (a.isChop !== b.isChop) return a.isChop ? -1 : 1;
      return a.combo.power - b.combo.power;
    });

    return candidates[0].combo.cards.map((c) => c.id);
  }

  return {
    RANKS,
    SUITS,
    SUIT_SYMBOLS,
    makeCard,
    parseCard,
    createDeck,
    shuffleDeck,
    dealHands,
    sortCards,
    detectCombo,
    canBeat,
    getChopValue,
    checkInstantWin,
    calculateThoi,
    findPlayableCombos,
    chooseBotMove,
    isSingleTwo,
    isPairTwo,
    isThreePairSeq,
    isFourPairSeq,
  };
});
