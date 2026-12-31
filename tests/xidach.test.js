const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../engine/xiDachEngine');

const cards = (...ids) => ids.map(X.parseCard);

test('XiDachEngine evaluates Xì Bàng, Xì Dách, Ngũ Linh, Normal, and Quắc accurately', () => {
  assert.equal(X.evaluateHand(cards('AS', 'AH')).type, 'XI_BANG');
  assert.equal(X.evaluateHand(cards('AS', 'KH')).type, 'XI_DACH');
  assert.equal(X.evaluateHand(cards('AD', '10C')).type, 'XI_DACH');

  // 3+ cards Ace counts as 10 or 1
  const threeCardsAce = X.evaluateHand(cards('AS', '5C', '4D'));
  assert.equal(threeCardsAce.type, 'NORMAL');
  assert.equal(threeCardsAce.score, 19); // 10 + 5 + 4 = 19

  // Ngũ Linh (5 cards <= 21)
  const nguLinh = X.evaluateHand(cards('2S', '3C', '4D', '5H', 'AS'));
  assert.equal(nguLinh.type, 'NGU_LINH');
  assert.equal(nguLinh.score, 15); // 2+3+4+5+1 = 15 (strongest Ngũ Linh)

  // Quắc (> 21)
  const quac = X.evaluateHand(cards('KS', 'QH', '5C'));
  assert.equal(quac.type, 'QUAC');
  assert.equal(quac.isBust, true);
});

test('XiDachEngine compareHands follows Vietnamese Xì Dách priority & Ngũ Linh lower-wins rule', () => {
  // Xì Bàng beats Xì Dách (2x)
  const r1 = X.compareHands(cards('AS', 'AH'), cards('AD', 'KC'));
  assert.equal(r1.outcome, 'WIN');
  assert.equal(r1.multiplier, 2);

  // Xì Dách beats Ngũ Linh (2x)
  const r2 = X.compareHands(cards('AS', '10H'), cards('2S', '3C', '4D', '5H', '2C'));
  assert.equal(r2.outcome, 'WIN');
  assert.equal(r2.multiplier, 2);

  // Ngũ Linh beats 21 normal (2x)
  const r3 = X.compareHands(cards('2S', '3C', '4D', '5H', '3H'), cards('KS', '6C', '5D'));
  assert.equal(r3.outcome, 'WIN');
  assert.equal(r3.multiplier, 2);

  // Both Ngũ Linh -> LOWER score wins!
  const r4 = X.compareHands(cards('2S', '2C', '3D', '4H', '5S'), cards('3S', '4C', '5D', '4S', '5C'));
  assert.equal(r4.outcome, 'WIN'); // 16 < 21

  // Both Quắc -> DRAW
  const r5 = X.compareHands(cards('KS', 'QH', '5C'), cards('JS', '10D', '9H'));
  assert.equal(r5.outcome, 'DRAW');
});
