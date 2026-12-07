export const SET_NAMES = Object.freeze({
  jackpot: 'Jackpot',
  'magic-flush': 'Magic Flush',
  'blinding-flush': 'Blinding Flush',
  'full-status': 'Full Status',
  'triple-support': 'Triple Support',
  'double-trouble': 'Double Trouble',
  'magic-pair': 'Magic Pair',
  'forbidden-monarch': 'Forbidden Monarch'
});
export const DEFAULT_SUITS = Object.freeze({ clubs: 'earth', diamonds: 'air', hearts: 'fire', spades: 'ice' });
export const STATUS_IDS = Object.freeze(['dazed', 'shaken', 'slow', 'weak']);

export function findSets(cards, { forbiddenRite = false } = {}) {
  const values = cards.map(card => card.rank).sort((a, b) => a - b);
  const counts = [...new Set(values)].map(value => values.filter(rank => rank === value).length).sort();
  const valid = cards.every(card => Number.isInteger(card.rank) && card.rank >= 1 && card.rank <= 7 && card.suit);
  const straight = valid && values.every((value, index) => !index || value === values[index - 1] + 1);
  const jokers = cards.filter(card => card.joker);
  const sets = [];
  if (forbiddenRite && cards.length === 5 && jokers.length === 1) {
    const natural = cards.filter(card => !card.joker);
    if (natural[0].rank && natural.every(card => card.rank === natural[0].rank)) sets.push('forbidden-monarch');
  }
  if (!valid) return sets;
  if (cards.length === 4 && counts[0] === 4 && !jokers.length) sets.push('jackpot');
  if (cards.length === 4 && straight) {
    if (cards.every(card => card.suit === cards[0].suit)) sets.push('magic-flush');
    sets.push('blinding-flush');
  }
  if (counts.join() === '2,3') sets.push('full-status');
  if (cards.length === 3 && counts[0] === 3) sets.push('triple-support');
  if (counts.join() === '2,2') sets.push('double-trouble');
  if (cards.length === 2 && counts[0] === 2) sets.push('magic-pair');
  return sets;
}

export function suggestSets(cards, options) {
  const results = [];
  function visit(start, selection) {
    if (selection.length >= 2) {
      for (const type of findSets(selection, options)) results.push({ type, cardIds: selection.map(card => card.id) });
    }
    if (selection.length === 5) return;
    for (let index = start; index < cards.length; index++) visit(index + 1, [...selection, cards[index]]);
  }
  visit(0, []);
  return results;
}

export function mpLimit(skillLevel) {
  return skillLevel > 0 ? Math.min(25, 10 + 5 * skillLevel) : 0;
}

export function mulliganLimit(skillLevel) {
  return skillLevel > 0 ? Math.min(3, skillLevel + 1) : 0;
}

export function getEffect(type, cards, { level = 0, suits = DEFAULT_SUITS } = {}) {
  const ranks = cards.map(card => card.rank);
  const highest = Math.max(...ranks);
  const total = ranks.reduce((sum, rank) => sum + rank, 0);
  const bonus = level >= 40 ? 20 : level >= 20 ? 10 : 0;
  const elements = [...new Set(cards.map(card => suits[card.suit]).filter(Boolean))];
  const polarity = rank => rank % 2 ? 'dark' : 'light';
  const damage = (base, rank, elements) => ({
    kind: 'damage', amount: base + rank + bonus, elements, targets: 'enemies',
    breakdown: { base, rank, bonus }
  });
  switch (type) {
    case 'no-effect': return { kind: 'none' };
    case 'jackpot': return { kind: 'recover', amount: 777, resources: ['hp', 'mp'], targets: 'allies', manual: 'Restore consciousness to surrendered PCs still in the scene.' };
    case 'magic-flush': return damage(25, total, elements);
    case 'blinding-flush': return damage(15, total, [polarity(highest)]);
    case 'full-status': return { kind: 'status', remove: highest % 2 === 0, targets: highest % 2 === 0 ? 'allies' : 'enemies' };
    case 'triple-support': return { kind: 'recover', amount: total * 3, resources: ['hp'], targets: 'allies' };
    case 'double-trouble': return { ...damage(10, highest, elements), limit: 2 };
    case 'magic-pair': return { kind: 'attack', elements, manual: 'Make a free attack with an equipped weapon. If it deals damage, use the chosen element.' };
    case 'forbidden-monarch': return { kind: 'damage', amount: 777, elements: [polarity(cards.find(card => !card.joker).rank)], targets: 'enemies' };
    default: throw new Error('Unknown card set.');
  }
}
