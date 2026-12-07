import { MODULE_ID, OPTIONS, cardData } from './config.js';

export async function move(source, destination, ids, updateData) {
  if (!ids.length) return;
  if (ids.some(id => !source.cards.has(id))) throw new Error('A selected card has moved. Refresh the selection.');
  if (destination.type !== 'deck' && ids.some(id => destination.cards.has(id))) throw new Error('A selected card already exists in the destination.');
  await source.pass(destination, ids, { ...OPTIONS, updateData });
  const result = destination.type === 'deck'
    ? ids.every(id => destination.cards.has(id) && !destination.cards.get(id).drawn && !source.cards.has(id))
    : ids.every(id => destination.cards.has(id) && !source.cards.has(id));
  if (!result) throw new Error('Card movement was interrupted. Check both stacks before continuing.');
}

export async function draw({ deck, hand, discard, table }, count) {
  const staged = table.cards.filter(card => card.source?.id === deck.id).length;
  let remaining = Math.min(count, Math.max(0, 5 - hand.cards.size - staged));
  const before = hand.cards.size;
  while (remaining > 0) {
    if (!deck.availableCards.length) {
      const owned = discard.cards.filter(card => card.source?.id === deck.id);
      if (!owned.length) break;
      await move(discard, deck, owned.map(card => card.id));
      await deck.shuffle(OPTIONS);
    }
    const batch = Math.min(remaining, deck.availableCards.length);
    const previous = hand.cards.size;
    await deck.deal([hand], batch, { ...OPTIONS, how: CONST.CARD_DRAW_MODES.TOP, updateData: { face: 0 } });
    if (hand.cards.size !== previous + batch) throw new Error('The draw was interrupted. Check the hand and deck before continuing.');
    remaining -= batch;
  }
  return hand.cards.size - before;
}

export async function resetDeck(assignment, start = false) {
  const { deck, hand, table } = assignment;
  await deck.recall({ ...OPTIONS, updateData: { flags: { [MODULE_ID]: { phantomSuit: null, phantomValue: null } } } });
  if (deck.drawnCards.length || [hand, table].some(stack => stack.cards.some(card => card.source?.id === deck.id))) {
    throw new Error('Recall was interrupted. Check the deck before continuing.');
  }
  await deck.shuffle(OPTIONS);
  if (start) await draw(assignment, 5);
}

export async function discardCards(source, assignment, ids) {
  await move(source, assignment.discard, ids, { flags: { [MODULE_ID]: { phantomSuit: null, phantomValue: null } } });
}

export async function setJoker(card, suit, rank, allowedSuits) {
  if (!card || !cardData(card).joker || (suit && (!allowedSuits.includes(suit) || !Number.isInteger(rank) || rank < 1 || rank > 7))) {
    throw new Error('Select a Joker with a valid suit and rank.');
  }
  await card.update({ flags: { [MODULE_ID]: { phantomSuit: suit || null, phantomValue: suit ? rank : null } } });
}
