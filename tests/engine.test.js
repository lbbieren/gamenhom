const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine/tienLenEngine');

const cards = (...ids) => ids.map(E.parseCard);

test('detectCombo identifies all valid combos and rejects invalid ones', () => {
  assert.equal(E.detectCombo(cards('3S')).type, 'SINGLE');
  assert.equal(E.detectCombo(cards('7S', '7H')).type, 'PAIR');
  assert.equal(E.detectCombo(cards('9S', '9C', '9D')).type, 'TRIPLE');
  assert.equal(E.detectCombo(cards('JS', 'JC', 'JD', 'JH')).type, 'QUAD');
  assert.equal(E.detectCombo(cards('3S', '4D', '5H', '6C')).type, 'STRAIGHT');
  assert.equal(E.detectCombo(cards('QS', 'KD', 'AH')).type, 'STRAIGHT');
  // No 2 in straight
  assert.equal(E.detectCombo(cards('KS', 'AD', '2H')), null);
  assert.equal(E.detectCombo(cards('2S', '3D', '4H')), null);
  // Consecutive pairs
  const p3 = E.detectCombo(cards('4S', '4H', '5C', '5D', '6S', '6C'));
  assert.equal(p3.type, 'CONSECUTIVE_PAIRS');
  assert.equal(p3.pairCount, 3);
  const p4 = E.detectCombo(cards('7S', '7H', '8C', '8D', '9S', '9C', '10S', '10H'));
  assert.equal(p4.type, 'CONSECUTIVE_PAIRS');
  assert.equal(p4.pairCount, 4);
  // No 2 in consecutive pairs
  assert.equal(E.detectCombo(cards('QS', 'QH', 'KC', 'KD', 'AS', 'AC', '2S', '2H')), null);
});

test('canBeat enforces suit order, straight length, and all Chặt rules', () => {
  // Suit order: 3♠ < 3♣ < 3♦ < 3♥
  assert.equal(E.canBeat(E.detectCombo(cards('3C')), E.detectCombo(cards('3S'))).valid, true);
  assert.equal(E.canBeat(E.detectCombo(cards('3S')), E.detectCombo(cards('3C'))).valid, false);

  // Pair compares highest suit
  assert.equal(
    E.canBeat(E.detectCombo(cards('7S', '7H')), E.detectCombo(cards('7C', '7D'))).valid,
    true
  );

  // Straight length must match
  assert.equal(
    E.canBeat(
      E.detectCombo(cards('4S', '5S', '6S', '7S')),
      E.detectCombo(cards('3S', '4C', '5D'))
    ).valid,
    false
  );

  // 3 đôi thông chops single 2 (in round), NOT pair of 2s, NOT out of round
  const threePairs = E.detectCombo(cards('3S', '3C', '4S', '4C', '5S', '5C'));
  const singleTwo = E.detectCombo(cards('2H'));
  const pairTwo = E.detectCombo(cards('2S', '2H'));

  const r1 = E.canBeat(threePairs, singleTwo);
  assert.equal(r1.valid, true);
  assert.equal(r1.isChop, true);
  assert.equal(r1.chopValue, 2); // Red 2 = 2x

  assert.equal(E.canBeat(threePairs, pairTwo).valid, false);
  assert.equal(E.canBeat(threePairs, singleTwo, { isPassedInRound: true }).valid, false);

  // Tứ quý chops single 2, pair 2, 3 đôi thông
  const quad = E.detectCombo(cards('6S', '6C', '6D', '6H'));
  assert.equal(E.canBeat(quad, singleTwo).isChop, true);
  const rPairTwo = E.canBeat(quad, pairTwo);
  assert.equal(rPairTwo.valid, true);
  assert.equal(rPairTwo.chopValue, 3); // 2♠(1) + 2♥(2) = 3x
  assert.equal(E.canBeat(quad, threePairs).isChop, true);
  assert.equal(E.canBeat(quad, pairTwo, { isPassedInRound: true }).valid, false);

  // 4 đôi thông chops single 2, pair 2, 3 đôi thông, tứ quý — EVEN when passed in round!
  const fourPairs = E.detectCombo(cards('3S', '3C', '4S', '4C', '5S', '5C', '6S', '6C'));
  assert.equal(E.canBeat(fourPairs, singleTwo, { isPassedInRound: true }).valid, true);
  assert.equal(E.canBeat(fourPairs, pairTwo, { isPassedInRound: true }).valid, true);
  assert.equal(E.canBeat(fourPairs, threePairs, { isPassedInRound: true }).valid, true);
  const rQuad = E.canBeat(fourPairs, quad, { isPassedInRound: true });
  assert.equal(rQuad.valid, true);
  assert.equal(rQuad.isChop, true);
  assert.equal(rQuad.chopValue, 3);
});

test('checkInstantWin detects Sảnh Rồng, Tứ quý 2, 5 đôi thông, 6 đôi, and first-game specials', () => {
  const sanhRong = cards('3S', '4C', '5D', '6H', '7S', '8C', '9D', '10H', 'JS', 'QC', 'KD', 'AH', '2S');
  assert.equal(E.checkInstantWin(sanhRong).type, 'SANH_RONG');

  const fourTwos = cards('2S', '2C', '2D', '2H', '3S', '4S', '5S', '6S', '7S', '9S', 'JS', 'QS', 'KS');
  assert.equal(E.checkInstantWin(fourTwos).type, 'TU_QUY_2');

  const fivePairs = cards('4S', '4C', '5S', '5C', '6S', '6C', '7S', '7C', '8S', '8C', 'JS', 'QS', 'KS');
  assert.equal(E.checkInstantWin(fivePairs).type, 'NAM_DOI_THONG');

  const sixPairs = cards('3S', '3C', '5S', '5C', '7S', '7C', '9S', '9C', 'JS', 'JC', '2S', '2C', 'AH');
  assert.equal(E.checkInstantWin(sixPairs).type, 'SAU_DOI');

  const firstGame3s = cards('3S', '3C', '4S', '4C', '5S', '5C', '7S', '8D', '9H', 'JS', 'QC', 'KD', 'AH');
  assert.equal(E.checkInstantWin(firstGame3s, false), null);
  assert.equal(E.checkInstantWin(firstGame3s, true).type, 'BA_DOI_THONG_3S');
});

test('calculateThoi accurately scores remaining 2s, quads, and consecutive pairs', () => {
  const hand = cards('2S', '2H', '8S', '8C', '8D', '8H', '3S', '3C', '4S', '4C', '5S', '5C');
  const thoi = E.calculateThoi(hand);
  // 2♠ (1) + 2♥ (2) + Quad 8 (3) + 3 đôi thông 3-4-5 (2) = 8
  assert.equal(thoi.totalUnits, 8);
});

test('Theo nước (Miền Bắc) enforces same-suit singles/straights, same-color pairs, free triples, and 2 beating any single suit', () => {
  const opt = { mode: 'BAC' };

  // Mixed-color pair invalid; same-color pair valid
  assert.equal(E.detectCombo(cards('7S', '7H'), opt), null);
  const redPair7 = E.detectCombo(cards('7D', '7H'), opt);
  const blackPair8 = E.detectCombo(cards('8S', '8C'), opt);
  const redPair8 = E.detectCombo(cards('8D', '8H'), opt);
  assert.ok(redPair7 && blackPair8 && redPair8);
  assert.equal(E.canBeat(blackPair8, redPair7, opt).valid, false);
  assert.equal(E.canBeat(redPair8, redPair7, opt).valid, true);

  // Mixed-suit straight invalid; same-suit straight valid & must match suit
  assert.equal(E.detectCombo(cards('4S', '5H', '6S'), opt), null);
  const sSpade1 = E.detectCombo(cards('4S', '5S', '6S'), opt);
  const sHeart = E.detectCombo(cards('5H', '6H', '7H'), opt);
  const sSpade2 = E.detectCombo(cards('5S', '6S', '7S'), opt);
  assert.equal(E.canBeat(sHeart, sSpade1, opt).valid, false);
  assert.equal(E.canBeat(sSpade2, sSpade1, opt).valid, true);

  // Single must match suit, EXCEPT 2 beats any non-2 suit
  assert.equal(E.canBeat(E.detectCombo(cards('8S'), opt), E.detectCombo(cards('5H'), opt), opt).valid, false);
  assert.equal(E.canBeat(E.detectCombo(cards('8H'), opt), E.detectCombo(cards('5H'), opt), opt).valid, true);
  assert.equal(E.canBeat(E.detectCombo(cards('2S'), opt), E.detectCombo(cards('AH'), opt), opt).valid, true);

  // Triple beats freely by rank
  assert.equal(
    E.canBeat(E.detectCombo(cards('9S', '9C', '9D'), opt), E.detectCombo(cards('6C', '6D', '6H'), opt), opt).valid,
    true
  );
});
