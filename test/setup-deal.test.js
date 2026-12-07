import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { assignmentData } from '../scripts/config.js';
import { canDealCards, cardCharacter } from '../scripts/projectfu.js';
import { needsOpeningHand } from '../scripts/workflow.js';

const freshAssignment = () => ({
  deck: { id: 'my-deck', type: 'deck', availableCards: [{}], drawnCards: [] },
  hand: { type: 'hand', cards: new Map() },
  discard: { type: 'pile', cards: new Map() },
  table: { type: 'pile', cards: [] }
});

test('group dealing skips in-progress stacks and ignores other players at the table', () => {
  const assignment = freshAssignment();
  assert.equal(needsOpeningHand(assignment), true);
  assignment.table.cards.push({ source: { id: 'other-deck' } });
  assert.equal(needsOpeningHand(assignment), true);
  assignment.table.cards.push({ source: assignment.deck });
  assert.equal(needsOpeningHand(assignment), false);

  for (const kind of ['hand', 'discard']) {
    const inPlay = freshAssignment();
    inPlay[kind].cards.set('card', {});
    assert.equal(needsOpeningHand(inPlay), false);
  }
  const inPlay = freshAssignment();
  inPlay.deck.drawnCards.push({});
  assert.equal(needsOpeningHand(inPlay), false);
  assert.equal(needsOpeningHand({ ...freshAssignment(), hand: undefined }), false);
});

test('a linked character deck uses the same actor and stacks when its controller changes', t => {
  const aceItems = [{ type: 'class', name: 'Ace of Cards' }];
  const actor = {
    id: 'ace', type: 'character', items: aceItems,
    testUserPermission: user => user.id === 'new-controller'
  };
  const other = { id: 'other', type: 'character', testUserPermission: () => true };
  const actors = [actor, other];
  const previousGame = globalThis.game;
  globalThis.game = { actors: { get: id => actors.find(character => character.id === id), filter: predicate => actors.filter(predicate) } };
  t.after(() => {
    if (previousGame === undefined) delete globalThis.game;
    else globalThis.game = previousGame;
  });
  const deck = { deckId: 'original-deck', handId: 'original-hand', discardId: 'original-discard' };
  const previous = { players: { old: { actorId: actor.id } }, characters: { [actor.id]: deck } };
  const moved = { ...previous, players: { 'new-controller': { actorId: actor.id } } };
  const user = { id: 'new-controller', character: other };
  const assignment = assignmentData(user.id, moved);
  assert.deepEqual(assignment, assignmentData('old', previous));
  assert.equal(cardCharacter(user, assignment), actor);
  assert.equal(canDealCards(user, assignment), true);
  assert.equal(canDealCards({ id: 'old', character: actor }, assignment), false);
  assert.equal(cardCharacter(user, { actorId: 'deleted' }), undefined);
});
