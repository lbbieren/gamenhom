/**
 * Ma Sói (Vietnamese Werewolf) — Pure Role Assignment, Resolution & Win Engine (UMD)
 *
 * Supports 5..12 players with balanced classic roles:
 *   WOLF (Ma Sói) | SEER (Tiên Tri) | GUARD (Bảo Vệ) | WITCH (Phù Thủy) | HUNTER (Thợ Săn) | VILLAGER (Dân Làng)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MaSoiEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const ROLES = {
    WOLF: {
      id: 'WOLF',
      name: 'Ma Sói',
      icon: '🐺',
      team: 'WOLF',
      desc: 'Mỗi đêm cùng đồng đội chọn cắn 1 người phe Dân. Ban ngày trà trộn để tránh bị treo cổ.',
    },
    SEER: {
      id: 'SEER',
      name: 'Tiên Tri',
      icon: '🔮',
      team: 'VILLAGER',
      desc: 'Mỗi đêm soi 1 người để biết chính xác họ là Ma Sói hay Phe Dân.',
    },
    GUARD: {
      id: 'GUARD',
      name: 'Bảo Vệ',
      icon: '🛡️',
      team: 'VILLAGER',
      desc: 'Mỗi đêm chọn bảo vệ 1 người khỏi bị Ma Sói cắn (không bảo vệ cùng 1 người 2 đêm liên tiếp).',
    },
    WITCH: {
      id: 'WITCH',
      name: 'Phù Thủy',
      icon: '🧪',
      team: 'VILLAGER',
      desc: 'Có 1 Bình Cứu (cứu người bị cắn đêm nay) và 1 Bình Độc (đầu độc 1 người). Mỗi bình dùng 1 lần.',
    },
    HUNTER: {
      id: 'HUNTER',
      name: 'Thợ Săn',
      icon: '🏹',
      team: 'VILLAGER',
      desc: 'Chọn sẵn 1 mục tiêu ghim; nếu bạn bị loại khỏi trò chơi, mục tiêu ghim sẽ bị bắn kéo theo!',
    },
    VILLAGER: {
      id: 'VILLAGER',
      name: 'Dân Làng',
      icon: '👨‍🌾',
      team: 'VILLAGER',
      desc: 'Không có chức năng đêm, dùng suy luận ban ngày để tìm và treo cổ toàn bộ Ma Sói.',
    },
  };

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

  /**
   * Build balanced role pool for n players (5..12).
   */
  function getRolePool(playerCount) {
    const n = Math.max(5, Math.min(12, playerCount));
    const wolves = n >= 10 ? 3 : n >= 6 ? 2 : 1;
    const pool = [];
    for (let i = 0; i < wolves; i++) pool.push('WOLF');
    pool.push('SEER');
    pool.push('GUARD');
    if (n >= 7) pool.push('WITCH');
    if (n >= 8) pool.push('HUNTER');
    while (pool.length < n) pool.push('VILLAGER');
    return shuffle(pool);
  }

  /**
   * Check win condition from list of players ({ id, role, alive }).
   * Returns { over: boolean, winnerTeam: 'WOLF' | 'VILLAGER' | null, reason: string }
   */
  function checkWin(players) {
    const aliveWolves = players.filter((p) => p.alive && p.role === 'WOLF').length;
    const aliveVillagers = players.filter((p) => p.alive && p.role !== 'WOLF').length;

    if (aliveWolves === 0) {
      return {
        over: true,
        winnerTeam: 'VILLAGER',
        reason: '🎉 PHE DÂN LÀNG THẮNG! Toàn bộ Ma Sói đã bị tiêu diệt!',
      };
    }
    if (aliveWolves >= aliveVillagers) {
      return {
        over: true,
        winnerTeam: 'WOLF',
        reason: '🐺 PHE MA SÓI THẮNG! Số Ma Sói đã áp đảo Dân Làng!',
      };
    }
    return { over: false, winnerTeam: null, reason: '' };
  }

  /**
   * Tally votes map ({ voterId: targetId | 'SKIP' }).
   * Returns { eliminatedId: string | null, counts: Record<string, number>, isTie: boolean }
   */
  function tallyVotes(votesMap) {
    const counts = {};
    for (const target of Object.values(votesMap || {})) {
      if (!target || target === 'SKIP') continue;
      counts[target] = (counts[target] || 0) + 1;
    }
    let bestId = null;
    let bestCount = 0;
    let tie = false;
    for (const [tid, c] of Object.entries(counts)) {
      if (c > bestCount) {
        bestCount = c;
        bestId = tid;
        tie = false;
      } else if (c === bestCount) {
        tie = true;
      }
    }
    if (!bestId || tie) {
      return { eliminatedId: null, counts, isTie: tie };
    }
    return { eliminatedId: bestId, counts, isTie: false };
  }

  return {
    ROLES,
    getRolePool,
    checkWin,
    tallyVotes,
    shuffle,
    randInt,
  };
});
