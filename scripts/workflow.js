import { MODULE_ID, getAssignment, cardData, characterOptions, hasStacks, settings } from './config.js';
import { discardCards, draw, move, resetDeck, setJoker } from './cards.js';
import { findSets, getEffect, mpLimit, mulliganLimit, SET_NAMES, STATUS_IDS } from './rules.js';
import { applyEffect, canDealCards, cardCharacter, createResolutionChat, ownsCharacter, supportsAutomation } from './projectfu.js';

const flags = message => message.flags[MODULE_ID] ?? {};
const chatClass = () => foundry.documents.ChatMessage;
let queue = Promise.resolve();
const REQUEST_WINDOW = 30_000;
const requestIsCurrent = message => Date.now() - message.timestamp <= REQUEST_WINDOW;

export function serializeCardAction(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

function enqueueRequest(message) {
  const request = flags(message).request;
  if (!request || !game.user.isGM || game.users.activeGM?.id !== game.user.id || !message.whisper.includes(game.user.id)) return;
  const intent = foundry.utils.deepClone(request);
  void serializeCardAction(() => handleRequest(message, intent)).catch(error => console.error(`${MODULE_ID} | Could not record card request result`, error));
}

export function registerRequests() {
  Hooks.on('createChatMessage', (message, _options, userId) => {
    if (message.author?.id === userId) enqueueRequest(message);
  });
  Hooks.on('updateChatMessage', (message, changes) => {
    const receipt = changes.flags?.[MODULE_ID]?.receipt;
    if (message.author?.id === game.user.id && flags(message).request && receipt &&
      !['Processing', 'Complete'].includes(receipt)) ui.notifications.warn(receipt);
  });
  const recover = () => {
    if (!game.ready || !game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    for (const message of game.messages) {
      if (requestIsCurrent(message) && !flags(message).receipt) enqueueRequest(message);
    }
  };
  Hooks.once('ready', recover);
  Hooks.on('userConnected', recover);
}

export async function submit(action, payload = {}, userId = game.user.id) {
  if (game.user.isGM) {
    if (game.users.activeGM?.id !== game.user.id) throw new Error(game.i18n.localize('FUACE.PanelReadOnly'));
    return serializeCardAction(() => perform(game.users.get(userId), { action, ...payload }));
  }
  const gm = game.users.activeGM;
  if (!gm) throw new Error(game.i18n.localize('FUACE.NoGM'));
  if (game.messages.some(message => message.author?.id === game.user.id && message.whisper.includes(gm.id) && requestIsCurrent(message) &&
    flags(message).request && (!flags(message).receipt || flags(message).receipt === 'Processing'))) {
    throw new Error('A card request is already waiting for the GM.');
  }
  await chatClass().create({
    author: game.user.id, whisper: [gm.id, game.user.id], content: 'Ace of Cards request',
    flags: { [MODULE_ID]: { request: { action, ...payload } } }
  }, { notify: false, scroll: false });
}

async function handleRequest(message, request) {
  if (game.users.activeGM?.id !== game.user.id || flags(message).receipt || !requestIsCurrent(message)) return;
  try {
    await message.setFlag(MODULE_ID, 'receipt', 'Processing');
    await perform(message.author, request, message.id);
    await message.setFlag(MODULE_ID, 'receipt', 'Complete');
  } catch (error) {
    await message.setFlag(MODULE_ID, 'receipt', error.message || 'The action failed. Check the stacks before retrying.');
  }
}

function ensureAssignment(user) {
  const assignment = user && getAssignment(user.id);
  if (!hasStacks(assignment)) throw new Error(game.i18n.localize('FUACE.Unassigned'));
  return assignment;
}

export function pendingResolutionFor(userId) {
  return game.messages.find(message => {
    const operation = flags(message).operation;
    return message.author?.isGM && operation?.version === 1 && operation.userId === userId &&
      !['complete', 'cancelled'].includes(operation.state);
  });
}

export function needsOpeningHand(assignment) {
  return hasStacks(assignment) && assignment.deck.availableCards.length > 0 && !assignment.deck.drawnCards.length &&
    !assignment.hand.cards.size && !assignment.discard.cards.size &&
    !assignment.table.cards.some(card => card.source?.id === assignment.deck.id);
}

export async function dealOpeningHands() {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) {
    throw new Error(game.i18n.localize('FUACE.SetupActiveGM'));
  }
  return serializeCardAction(async () => {
    let dealt = 0;
    const failed = [];
    const config = settings();
    for (const id of Object.keys(config.players)) {
      const player = game.users.get(id);
      const assignment = getAssignment(id, config);
      if (!player || !canDealCards(player, assignment) || !needsOpeningHand(assignment)) continue;
      try {
        await perform(player, { action: 'start' });
        dealt++;
      } catch (error) {
        failed.push(`${player.name}: ${error.message}`);
      }
    }
    return { dealt, failed };
  });
}

function readSelection(ids, stack, deck) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 5 || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string')) {
    throw new Error('Select one to five distinct cards.');
  }
  const cards = ids.map(id => stack.cards.get(id));
  if (cards.some(card => card?.source?.id !== deck.id)) throw new Error('A selected card no longer belongs to this stack or deck.');
  return cards;
}

export function resolutionPayment(cost, skill, mp) {
  const limit = mpLimit(skill);
  const skillBlock = cost > limit && game.i18n.format('FUACE.SetSkillTooLow', {
    skill, limit, required: [1, 2, 3].find(level => mpLimit(level) >= cost)
  });
  const mpBlock = cost > mp && game.i18n.format('FUACE.SetNotEnoughMP', { cost, short: cost - mp });
  return { skillBlock, mpBlock };
}

async function perform(user, request, requestId) {
  if (request.action === 'choose-element') return chooseDamageElement(user, request.messageId, request.element);
  if (['pay-resolution', 'cancel-resolution'].includes(request.action)) return confirmResolution(user, request);
  if (request.action === 'apply-resolution') {
    const message = typeof request.messageId === 'string' && game.messages.get(request.messageId);
    return completeResolution(user, message, 'apply', request);
  }
  const assignment = ensureAssignment(user);
  const { deck, hand, table } = assignment;
  const actor = cardCharacter(user, assignment);
  const skill = characterOptions(actor, assignment);
  if (pendingResolutionFor(user.id)) throw new Error(game.i18n.localize('FUACE.FinishPendingResolution'));
  switch (request.action) {
    case 'draw': {
      if (requestId) throw new Error('Only the GM may draw a card as a manual adjustment.');
      if (!canDealCards(user, assignment)) throw new Error(game.i18n.localize('FUACE.NeedsAceCharacter'));
      return draw(assignment, 1);
    }
    case 'start':
    case 'reset': {
      if (!user.isGM && requestId) throw new Error('Only the GM may start or reset a conflict.');
      if (request.action === 'start' && !canDealCards(user, assignment)) {
        throw new Error(game.i18n.localize('FUACE.NeedsAceCharacter'));
      }
      return resetDeck(assignment, request.action === 'start');
    }
    case 'play': return move(hand, table, readSelection(request.ids, hand, deck).map(card => card.id));
    case 'return': {
      const ids = readSelection(request.ids, table, deck).map(card => card.id);
      if (ids.length > 5 - hand.cards.size) throw new Error('Returning these cards would exceed the five-card hand limit.');
      return move(table, hand, ids);
    }
    case 'joker': {
      const [card] = readSelection([request.id], request.zone === 'table' ? table : hand, deck);
      return setJoker(card, request.suit, request.rank, Object.keys(skill.suits));
    }
    case 'mulligan': {
      const ids = readSelection(request.ids, hand, deck).map(card => card.id);
      if (ids.length > mulliganLimit(skill.mulligan)) throw new Error('The selection exceeds your Mulligan skill level.');
      await discardCards(hand, assignment, ids);
      return draw(assignment, ids.length);
    }
    case 'resolve': return beginResolution(user, actor, assignment, request, requestId);
    default: throw new Error('Unknown card action.');
  }
}

async function beginResolution(user, actor, assignment, request, requestId) {
  const { deck, hand, table, discard } = assignment;
  if (request.zone !== 'table') throw new Error(game.i18n.localize('FUACE.ResolveFromTable'));
  if (request.actorId && request.actorId !== actor?.id) {
    throw new Error(game.i18n.localize('FUACE.ResolutionActorUnavailable'));
  }
  const { type } = request;
  const { cards, cost, effect } = planResolution(user, actor, assignment, request.ids, type);
  const element = effect.elements?.length === 1 ? effect.elements[0] : undefined;
  const operation = { version: 1, requestId, state: 'awaiting-payment', userId: user.id, actorUuid: actor.uuid, cards, cost,
    type, label: SET_NAMES[type] ?? 'Magic Cards · No effect', effect, element, statuses: [], targets: [], completed: [],
    deckId: deck.id, handId: hand.id, tableId: table.id, discardId: discard.id };
  await createResolutionChat(actor, MODULE_ID, operation);
}

function planResolution(user, actor, assignment, ids, type) {
  const { deck, table, discard } = assignment;
  const skill = characterOptions(actor, assignment);
  if (!ownsCharacter(user, actor)) {
    throw new Error(game.i18n.localize('FUACE.ResolutionActorUnavailable'));
  }
  const cards = readSelection(ids, table, deck).map(card => {
    const data = cardData(card);
    return { ...data, img: data.img ?? null, suit: data.suit ?? null, rank: data.rank || null };
  });
  if (cards.length < 2) throw new Error(game.i18n.localize('FUACE.SelectMoreCards'));
  const matches = findSets(cards, { forbiddenRite: skill.forbiddenRite && skill.magic === 3 });
  if (!matches.length && cards.some(card => card.joker && (!card.rank || !card.suit))) {
    throw new Error(game.i18n.localize('FUACE.SetJokerFirst'));
  }
  const noEffect = type === 'no-effect' && !matches.length;
  if (!noEffect && !matches.includes(type)) throw new Error('These cards no longer make that set.');
  const cost = cards.length * 5;
  const mp = actor.system.resources?.mp?.value ?? 0;
  const { skillBlock, mpBlock } = resolutionPayment(cost, skill.magic, mp);
  if (skillBlock || mpBlock) throw new Error([skillBlock, mpBlock].filter(Boolean).join(' · '));
  const effect = getEffect(type, cards, skill);
  if (type === 'forbidden-monarch') {
    effect.ignoreResistance = cards.some(card => card.joker) || discard.cards.some(card => cardData(card).joker);
  }
  if (skill.forbiddenRite && skill.magic === 3 && cards.some(card => card.joker)) {
    const rite = 'Before drawing replacements, you may return any number of non-Jokers from your discard pile to the deck and shuffle.';
    effect.manual = [effect.manual, rite].filter(Boolean).join(' ');
  }
  return { cards, cost, effect, mp };
}

async function confirmResolution(user, request) {
  const message = typeof request.messageId === 'string' && game.messages.get(request.messageId);
  const operation = message && foundry.utils.deepClone(flags(message).operation);
  if (!user || !message?.author?.isGM || operation?.version !== 1 || operation.state !== 'awaiting-payment' ||
    (operation.userId !== user.id && (!user.isGM || game.users.activeGM?.id !== user.id))) {
    throw new Error(game.i18n.localize('FUACE.ChatPaymentUnavailable'));
  }
  if (request.action === 'cancel-resolution') {
    return message.setFlag(MODULE_ID, 'operation', { ...operation, state: 'cancelled', cancelledBeforePayment: true });
  }
  const owner = game.users.get(operation.userId);
  const assignment = ensureAssignment(owner);
  const actor = cardCharacter(owner, assignment);
  const { deck, hand, table, discard } = assignment;
  if (actor?.uuid !== operation.actorUuid || deck.id !== operation.deckId || hand.id !== operation.handId ||
    table.id !== operation.tableId || discard.id !== operation.discardId) {
    throw new Error(game.i18n.localize('FUACE.ChatSetChanged'));
  }
  const ids = operation.cards.map(card => card.id);
  const { cards, cost, effect, mp } = planResolution(owner, actor, assignment, ids, operation.type);
  if (!foundry.utils.equals(cards, operation.cards) || !foundry.utils.equals(effect, operation.effect)) {
    throw new Error(game.i18n.localize('FUACE.ChatSetChanged'));
  }
  const element = operation.element ?? request.element;
  if (effect.elements?.length && !effect.elements.includes(element)) {
    throw new Error(game.i18n.localize('FUACE.ChatInvalidElement'));
  }
  const statuses = Array.isArray(request.statuses) ? [...new Set(request.statuses)] : [];
  if (effect.kind === 'status' && (statuses.length !== 2 || !statuses.every(id => STATUS_IDS.includes(id)))) {
    throw new Error(game.i18n.localize('FUACE.ResolveStatusCount'));
  }
  operation.element = effect.elements?.length ? element : undefined;
  operation.statuses = statuses;
  const save = async state => {
    operation.state = state;
    await message.setFlag(MODULE_ID, 'operation', operation);
  };
  await save('paying');
  try {
    await actor.update({ 'system.resources.mp.value': mp - cost });
    await save('discarding');
    await discardCards(table, assignment, ids);
    if (operation.type === 'no-effect' && !effect.manual) {
      await save('drawing');
      operation.drawn = await draw(assignment, cards.length);
      await save('complete');
    } else await save('awaiting-effect');
  } catch (error) {
    operation.failedStage = operation.state;
    operation.error = error.message || String(error);
    await save('review');
    throw error;
  }
}

export function needsDamageElement(operation) {
  return Boolean(operation.effect.elements?.length && !operation.element);
}

function chooseDamageElement(user, messageId, element) {
  const message = typeof messageId === 'string' && game.messages.get(messageId);
  const operation = message && flags(message).operation;
  if (!message?.author?.isGM || operation?.version !== 1 || operation.userId !== user?.id ||
    operation.state !== 'awaiting-effect' || !needsDamageElement(operation)) {
    throw new Error(game.i18n.localize('FUACE.ChatElementUnavailable'));
  }
  if (!operation.effect.elements.includes(element)) throw new Error(game.i18n.localize('FUACE.ChatInvalidElement'));
  return message.setFlag(MODULE_ID, 'operation.element', element);
}

export function finishResolution(message, mode) {
  return serializeCardAction(() => completeResolution(game.user, message, mode));
}

function applicationTargets(operation, request) {
  const { effect, actorUuid } = operation;
  const scene = game.scenes.get(request.sceneId);
  const requested = Array.isArray(request.targets) ? new Set(request.targets.slice(0, 100)) : new Set();
  const tokens = scene?.tokens.filter(token => requested.has(token.uuid) && !token.hidden && token.actor) ?? [];
  const targets = [...new Set(tokens.map(token => token.actor.uuid))].filter(uuid => uuid !== actorUuid);
  if (effect.targets === 'allies') targets.unshift(actorUuid);
  if (effect.limit && targets.length > effect.limit) throw new Error(game.i18n.localize('FUACE.ResolveTargetLimit'));
  if (!targets.length) throw new Error(game.i18n.localize('FUACE.ChatNoTargets'));
  return targets;
}

async function completeResolution(requester, message, mode, request = {}) {
  const activeGM = requester?.isGM && game.users.activeGM?.id === requester.id;
  const operation = message && foundry.utils.deepClone(flags(message).operation);
  const applyingOwnEffect = mode === 'apply' && requester && operation?.userId === requester.id;
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id || !message?.author?.isGM ||
    operation?.version !== 1 || (!activeGM && !applyingOwnEffect)) {
    throw new Error(game.i18n.localize('FUACE.ChatEffectUnavailable'));
  }
  const waitingForChoice = operation.state === 'awaiting-effect' && needsDamageElement(operation);
  if (mode === 'close' && (waitingForChoice || ['review', 'paying', 'discarding', 'applying', 'drawing'].includes(operation.state))) {
    return message.setFlag(MODULE_ID, 'operation', { ...operation, state: 'cancelled' });
  }
  if (!['apply', 'manual'].includes(mode) || operation.state !== 'awaiting-effect') throw new Error('This effect has already been processed.');
  if (waitingForChoice) throw new Error(game.i18n.localize('FUACE.ChatWaitingElement'));
  const user = game.users.get(operation.userId);
  const assignment = ensureAssignment(user);
  if (assignment.deck.id !== operation.deckId || assignment.hand.id !== operation.handId || assignment.discard.id !== operation.discardId) {
    throw new Error('The deck assignment changed. Resolve this entry manually.');
  }
  const source = await foundry.utils.fromUuid(operation.actorUuid);
  if (!source) throw new Error('The source actor is missing.');
  const targets = [];
  if (mode === 'apply') {
    if (!supportsAutomation() || !operation.effect.targets) throw new Error('Resolve this effect manually.');
    if (!activeGM && !ownsCharacter(requester, source)) throw new Error(game.i18n.localize('FUACE.ResolutionActorUnavailable'));
    operation.targets = applicationTargets(operation, request);
    for (const uuid of operation.targets) {
      const target = await foundry.utils.fromUuid(uuid);
      if (!target?.isOwner) throw new Error('A target is missing or unavailable.');
      targets.push(target);
    }
  }
  const save = async state => {
    operation.state = state;
    await message.setFlag(MODULE_ID, 'operation', operation);
  };
  await save('applying');
  try {
    for (const target of targets) {
      await applyEffect(source, target, operation);
      operation.completed.push(target.uuid);
      await save('applying');
    }
    await save('drawing');
    operation.drawn = await draw(assignment, operation.cards.length);
    await save('complete');
  } catch (error) {
    operation.failedStage = operation.state;
    operation.error = error.message || String(error);
    await save('review');
    throw error;
  }
}
