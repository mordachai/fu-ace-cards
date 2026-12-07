import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSets, getEffect, mpLimit, mulliganLimit, suggestSets } from '../scripts/rules.js';

const cards = (...specs) => specs.map(([rank, suit = 'hearts', joker = false], i) => ({ id: String(i), rank, suit, joker }));
const quartet = cards([4, 'hearts'], [4, 'clubs'], [4, 'diamonds'], [4, 'spades']);

test('exact selections match all eight effects and display all six distinct pairs', () => {
  assert.deepEqual(findSets(quartet), ['jackpot']);
  assert.deepEqual(findSets(cards([1], [2], [3], [4])), ['magic-flush', 'blinding-flush']);
  assert.deepEqual(findSets(cards([1], [2, 'clubs'], [3], [4])), ['blinding-flush']);
  assert.deepEqual(findSets(cards([2], [2], [2], [4], [4])), ['full-status']);
  assert.deepEqual(findSets(cards([2], [2], [2])), ['triple-support']);
  assert.deepEqual(findSets(cards([2], [2], [4], [4])), ['double-trouble']);
  assert.deepEqual(findSets(cards([2], [2])), ['magic-pair']);
  const monarch = [...quartet, { id: 'joker', joker: true }];
  assert.deepEqual(findSets(monarch, { forbiddenRite: true }), ['forbidden-monarch']);
  assert.deepEqual(findSets(monarch), []);
  assert.equal(suggestSets(quartet).filter(set => set.type === 'magic-pair').length, 6);
});

test('assigned Jokers can make a flush but never count as a natural Jackpot card', () => {
  assert.deepEqual(findSets(cards([1], [2], [3], [4, 'hearts', true])), ['magic-flush', 'blinding-flush']);
  assert.deepEqual(findSets(cards([1], [1], [1], [1, 'hearts', true])), []);
  assert.deepEqual(findSets(cards([1], [2], [3], [8, 'hearts', true])), []);
});

test('effects use the revised Bonus Collection rules', () => {
  assert.deepEqual(getEffect('triple-support', cards([4], [4], [4])).resources, ['hp']);
  assert.deepEqual(getEffect('jackpot', quartet).resources, ['hp', 'mp']);
  assert.deepEqual(getEffect('blinding-flush', cards([2], [3], [4], [5]), { level: 20 }),
    { kind: 'damage', amount: 39, elements: ['dark'], targets: 'enemies', breakdown: { base: 15, rank: 14, bonus: 10 } });
  const flush = getEffect('magic-flush', cards([1], [2], [3], [4]), { level: 40 });
  assert.equal(flush.amount, 55);
  assert.deepEqual(flush.breakdown, { base: 25, rank: 10, bonus: 20 });
  const double = getEffect('double-trouble', cards([2], [2], [3], [3]));
  assert.equal(double.limit, 2);
  assert.equal(double.amount, 13);
  assert.deepEqual(double.breakdown, { base: 10, rank: 3, bonus: 0 });
  assert.equal(getEffect('full-status', cards([2], [2], [2], [4], [4])).remove, true);
  assert.deepEqual([0, 1, 2, 3].map(mpLimit), [0, 15, 20, 25]);
  assert.deepEqual([0, 1, 2].map(mulliganLimit), [0, 2, 3]);
});

test('a Joker assigned as the Two of Hearts pairs with the Two of Spades', () => {
  const hand = cards([6, 'diamonds'], [2, 'spades'], [2, 'hearts', true], [3, 'diamonds'], [3, 'hearts']);
  assert.deepEqual(suggestSets(hand), [
    { type: 'magic-pair', cardIds: ['1', '2'] },
    { type: 'double-trouble', cardIds: ['1', '2', '3', '4'] },
    { type: 'magic-pair', cardIds: ['3', '4'] }
  ]);
});
