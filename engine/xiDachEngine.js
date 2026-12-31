/**
 * Xì Dách (Vietnamese Blackjack) — Pure Game Rules Engine (UMD)
 *
 * Special hands priority:
 *   5: XI_BANG  (2 Aces on initial 2 cards)           -> 2x payout
 *   4: XI_DACH  (Ace + 10/J/Q/K on initial 2 cards)   -> 2x payout
 *   3: NGU_LINH (5 cards with total <= 21; lower sum wins ties!) -> 2x payout
 *   2: NORMAL   (<= 21 points, 2..4 cards)            -> 1x payout
 *   1: QUAC     (> 21 points)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.XiDachEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUITS = ['S', 'C', 'D', 'H'];
  const SUIT_SYMBOLS = { S: '♠', C: '♣', D: '♦', H: '♥' };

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
    return Math.floor(Math.random() * max);
  }

  function makeCard(rankLabel, suitLabel) {
    const suitIdx = SUITS.indexOf(suitLabel);
    return {
      id: `${rankLabel}${suitLabel}`,
      rankLabel,
      suitLabel,
      symbol: SUIT_SYMBOLS[suitLabel],
      isRed: suitIdx >= 2,
    };
  }

  function parseCard(id) {
    const suitLabel = id.slice(-1).toUpperCase();
    const rankLabel = id.slice(0, -1).toUpperCase();
    if (!RANKS.includes(rankLabel) || !SUITS.includes(suitLabel)) {
      throw new Error(`Invalid card id: ${id}`);
    }
    return makeCard(rankLabel, suitLabel);
  }

  function createDeck() {
    const deck = [];
    for (const r of RANKS) {
      for (const s of SUITS) {
        deck.push(makeCard(r, s));
      }
    }
    return deck;
  }

  function shuffleDeck(deck) {
    const arr = deck.slice();
    for (let pass = 0; pass < 2; pass++) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = secureRandInt(i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
    }
    const cut = 6 + secureRandInt(arr.length - 12);
    return arr.slice(cut).concat(arr.slice(0, cut));
  }

  function isTenValue(card) {
    return ['10', 'J', 'Q', 'K'].includes(card.rankLabel);
  }

  /**
   * Compute optimal Vietnamese Xì Dách hand evaluation.
   * - 2 cards: Ace can be 11, 10, or 1 (plus special Xì Bàng / Xì Dách detection).
   * - 3+ cards: Ace can be 10 or 1 (standard Vietnamese Xì Dách rule).
   * Returns { type, priority, score, label, multiplier, isBust }
   */
  function evaluateHand(cards) {
    if (!Array.isArray(cards) || cards.length === 0) {
      return { type: 'NORMAL', priority: 2, score: 0, label: '0 điểm', multiplier: 1, isBust: false };
    }

    const n = cards.length;

    // Check 2-card instant specials first
    if (n === 2) {
      const aCount = cards.filter((c) => c.rankLabel === 'A').length;
      if (aCount === 2) {
        return {
          type: 'XI_BANG',
          priority: 5,
          score: 21,
          label: 'Xì Bàng (AA)',
          multiplier: 2,
          isBust: false,
        };
      }
      if (aCount === 1 && cards.some(isTenValue)) {
        return {
          type: 'XI_DACH',
          priority: 4,
          score: 21,
          label: 'Xì Dách (21)',
          multiplier: 2,
          isBust: false,
        };
      }
    }

    // Calculate all possible totals from Aces
    let baseSum = 0;
    let aceCount = 0;
    for (const c of cards) {
      if (c.rankLabel === 'A') aceCount++;
      else if (isTenValue(c)) baseSum += 10;
      else baseSum += Number(c.rankLabel);
    }

    const aceChoices = n === 2 ? [11, 10, 1] : [10, 1];
    let totals = [baseSum];
    for (let i = 0; i < aceCount; i++) {
      const next = new Set();
      for (const t of totals) {
        for (const v of aceChoices) next.add(t + v);
      }
      totals = Array.from(next);
    }

    const validTotals = totals.filter((t) => t <= 21);
    const bestScore =
      validTotals.length > 0 ? Math.max(...validTotals) : Math.min(...totals);

    if (bestScore > 21) {
      return {
        type: 'QUAC',
        priority: 1,
        score: bestScore,
        label: `Quắc (${bestScore}đ)`,
        multiplier: 1,
        isBust: true,
      };
    }

    if (n >= 5) {
      // For Ngũ Linh, smallest valid score wins ties, while showing the best valid <= 21 score
      // Note: With Aces in Ngũ Linh, choosing Ace=1 gives the lowest (strongest) Ngũ Linh sum!
      const nguLinhScore = Math.min(...validTotals);
      return {
        type: 'NGU_LINH',
        priority: 3,
        score: nguLinhScore,
        label: `Ngũ Linh (${nguLinhScore}đ)`,
        multiplier: 2,
        isBust: false,
      };
    }

    return {
      type: 'NORMAL',
      priority: 2,
      score: bestScore,
      label: `${bestScore} điểm`,
      multiplier: 1,
      isBust: false,
    };
  }

  /**
   * Compare a Player hand vs Dealer hand.
   * Returns { outcome: 'WIN' | 'LOSE' | 'DRAW', multiplier: number, reason: string }
   * (from the Player's perspective: WIN means Player wins from Dealer).
   */
  function compareHands(playerCards, dealerCards) {
    const p = evaluateHand(playerCards);
    const d = evaluateHand(dealerCards);

    // Both Quắc -> Hòa (friendly VN rule)
    if (p.isBust && d.isBust) {
      return { outcome: 'DRAW', multiplier: 0, reason: 'Cả 2 cùng Quắc — Hòa' };
    }
    if (p.isBust && !d.isBust) {
      return { outcome: 'LOSE', multiplier: d.multiplier, reason: `Quắc (${p.score}đ) thua ${d.label}` };
    }
    if (!p.isBust && d.isBust) {
      return { outcome: 'WIN', multiplier: p.multiplier, reason: `${p.label} thắng Nhà Cái Quắc` };
    }

    // Compare special priority first
    if (p.priority !== d.priority) {
      if (p.priority > d.priority) {
        return { outcome: 'WIN', multiplier: p.multiplier, reason: `${p.label} thắng ${d.label}` };
      }
      return { outcome: 'LOSE', multiplier: d.multiplier, reason: `${p.label} thua ${d.label}` };
    }

    // Same priority tier
    if (p.type === 'XI_BANG' || p.type === 'XI_DACH') {
      return { outcome: 'DRAW', multiplier: 0, reason: `Cùng ${p.label} — Hòa` };
    }

    if (p.type === 'NGU_LINH') {
      // Vietnamese rule: both Ngũ Linh -> LOWER score wins!
      if (p.score < d.score) {
        return { outcome: 'WIN', multiplier: 2, reason: `Ngũ Linh ${p.score}đ thắng ${d.score}đ` };
      }
      if (p.score > d.score) {
        return { outcome: 'LOSE', multiplier: 2, reason: `Ngũ Linh ${p.score}đ thua ${d.score}đ` };
      }
      return { outcome: 'DRAW', multiplier: 0, reason: `Cùng Ngũ Linh ${p.score}đ — Hòa` };
    }

    // Both NORMAL (<= 21)
    if (p.score > d.score) {
      return { outcome: 'WIN', multiplier: 1, reason: `${p.score}đ thắng ${d.score}đ` };
    }
    if (p.score < d.score) {
      return { outcome: 'LOSE', multiplier: 1, reason: `${p.score}đ thua ${d.score}đ` };
    }
    return { outcome: 'DRAW', multiplier: 0, reason: `Hòa ${p.score} điểm` };
  }

  /**
   * Simple AI Bot decision: 'HIT' or 'STAND'
   */
  function chooseBotAction(cards, isDealer = false) {
    const ev = evaluateHand(cards);
    if (ev.isBust || ev.priority >= 3 || cards.length >= 5) return 'STAND';
    const minStand = isDealer ? 15 : 16;
    if (ev.score < minStand) return 'HIT';
    if (ev.score <= 16) return Math.random() < 0.45 ? 'HIT' : 'STAND';
    if (ev.score === 17 && cards.length === 4) return Math.random() < 0.35 ? 'HIT' : 'STAND'; // chase Ngũ Linh
    return 'STAND';
  }

  return {
    RANKS,
    SUITS,
    SUIT_SYMBOLS,
    makeCard,
    parseCard,
    createDeck,
    shuffleDeck,
    evaluateHand,
    compareHands,
    chooseBotAction,
  };
});
