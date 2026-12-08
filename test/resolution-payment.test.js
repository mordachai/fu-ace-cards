import { strict as assert } from 'node:assert';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'node:test';
import { MODULE_ID } from '../scripts/config.js';
import { submit } from '../scripts/workflow.js';

test('a set waits for chat payment with targets picked separately when applying the effect', async t => {
  const gm = { id: 'gm', isGM: true };
  const player = { id: 'player' };
  const other = { id: 'other' };
  const actor = {
    id: 'actor', uuid: 'Actor.actor', type: 'character',
    items: [{ type: 'skill', name: 'Magic Cards', system: { level: { value: 2 } } }],
    system: { resources: { mp: { value: 15 } } },
    testUserPermission: user => user === player,
    update: async changes => { actor.system.resources.mp.value = changes['system.resources.mp.value']; }
  };
  const deck = { id: 'deck', type: 'deck' };
  const hand = { id: 'hand', type: 'hand', cards: new Map() };
  const discard = { id: 'discard', type: 'pile', cards: new Map() };
  const table = { id: 'table', type: 'pile', cards: new Map(), pass: async (target, ids) => {
    for (const id of ids) {
      target.cards.set(id, table.cards.get(id));
      table.cards.delete(id);
    }
  } };
  const matches = ['hearts', 'spades'];
  for (const suit of matches) {
    table.cards.set(suit, { id: suit, source: deck, flags: {}, value: 5, suit, faces: [], toObject: () => ({ name: `Five of ${suit}` }) });
  }
  const config = { tableId: table.id, players: { [player.id]: {
    actorId: actor.id, deckId: deck.id, handId: hand.id, discardId: discard.id
  } } };
  const messages = new Map();
  messages.find = predicate => [...messages.values()].find(predicate);
  const world = {
    user: gm, users: Object.assign(new Map([gm, player, other].map(user => [user.id, user])), { activeGM: gm }),
    cards: new Map([deck, hand, discard, table].map(stack => [stack.id, stack])),
    actors: new Map([[actor.id, actor]]),
    scenes: new Map(), messages, settings: { get: () => config }, system: { id: 'projectfu', version: '5.0.1' },
    i18n: { localize: key => key, format: key => key }
  };
  const resolvedUuids = [];
  const foundryApi = {
    utils: { randomID: () => 'preview', equals: isDeepStrictEqual, deepClone: globalThis.structuredClone,
      fromUuid: async uuid => {
        resolvedUuids.push(uuid);
        if (uuid === actor.uuid) return actor;
      } },
    applications: { handlebars: { renderTemplate: async (_path, view) => view.description } },
    documents: { ChatMessage: {
      getSpeaker: () => ({}),
      create: async data => {
        const id = String(messages.size + 1);
        const message = { id, author: gm, ...data, setFlag: async (module, key, value) => {
          message.flags[module][key] = JSON.parse(JSON.stringify(value));
        } };
        messages.set(id, message);
        return message;
      }
    } }
  };
  for (const [name, value] of Object.entries({ game: world, CONFIG: { FU: {} }, foundry: foundryApi })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }

  const post = () => submit('resolve', { type: 'magic-pair', zone: 'table', actorId: actor.id, ids: matches }, player.id);
  const confirm = (action, messageId, element, userId) => submit(action, { messageId, element }, userId);
  const state = id => messages.get(id).flags[MODULE_ID].operation.state;
  await post();
  assert.equal(state('1'), 'awaiting-payment');
  assert.match(messages.get('1').content, /free attack/i);
  assert.equal(actor.system.resources.mp.value, 15);
  assert.equal(table.cards.size, 2);
  await assert.rejects(confirm('pay-resolution', '1', 'fire', other.id), /ChatPaymentUnavailable/);
  await assert.rejects(confirm('pay-resolution', '1', 'dark', player.id), /ChatInvalidElement/);
  await confirm('cancel-resolution', '1', undefined, player.id);
  assert.equal(state('1'), 'cancelled');
  assert.equal(actor.system.resources.mp.value, 15);
  assert.equal(table.cards.size, 2);

  await post();
  actor.system.resources.mp.value = 5;
  await assert.rejects(confirm('pay-resolution', '2', 'fire'), /SetNotEnoughMP/);
  assert.equal(state('2'), 'awaiting-payment');
  actor.system.resources.mp.value = 15;
  await confirm('pay-resolution', '2', 'fire');
  await assert.rejects(confirm('pay-resolution', '2', 'fire'), /ChatPaymentUnavailable/);
  assert.equal(state('2'), 'awaiting-effect');
  assert.equal(actor.system.resources.mp.value, 5);
  assert.equal(table.cards.size, 0);
  assert.equal(discard.cards.size, 2);

  messages.get('2').flags[MODULE_ID].operation.state = 'complete';
  const damageIds = ['hearts-2', 'spades-2', 'hearts-3', 'spades-3'];
  for (const id of damageIds) {
    const [suit, rank] = id.split('-');
    table.cards.set(id, { id, source: deck, flags: {}, value: Number(rank), suit, faces: [], toObject: () => ({ name: id }) });
  }
  actor.system.resources.mp.value = 20;
  await submit('resolve', { type: 'double-trouble', zone: 'table', ids: damageIds }, player.id);
  const tokens = ['a', 'b', 'c'].map(id => ({ uuid: `Scene.arena.Token.${id}`, actor: { uuid: `Actor.${id}` } }));
  world.scenes.set('arena', { tokens });
  await submit('pay-resolution', { messageId: '3', element: 'fire', sceneId: 'arena', targets: [tokens[0].uuid] }, player.id);
  const paid = messages.get('3').flags[MODULE_ID].operation;
  assert.equal(paid.state, 'awaiting-effect');
  assert.deepEqual(paid.targets, []);
  const apply = (targets, requester = player) => submit('apply-resolution', { messageId: '3', sceneId: 'arena', targets }, requester.id);
  await assert.rejects(apply([tokens[1].uuid], other), /ChatEffectUnavailable/);
  await assert.rejects(apply([]), /ChatNoTargets/);
  await assert.rejects(apply(tokens.map(token => token.uuid)), /ResolveTargetLimit/);
  await assert.rejects(apply([tokens[1].uuid]), /target is missing or unavailable/);
  assert.equal(resolvedUuids.at(-1), tokens[1].actor.uuid);
  assert.equal(state('3'), 'awaiting-effect');
});
