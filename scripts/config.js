import { DEFAULT_SUITS } from './rules.js';
import { aceSkills } from './projectfu.js';

export const MODULE_ID = 'fu-ace-cards';
export const OPTIONS = { chatNotification: false };
export const settings = () => game.settings.get(MODULE_ID, 'configuration');

export function assignmentData(userId, config) {
  const route = config.players[userId];
  if (!route?.actorId) return route;
  const characterDeck = config.characters?.[route.actorId];
  return characterDeck ? { ...characterDeck, actorId: route.actorId } : route;
}

export function getAssignment(userId, config = settings()) {
  const assignment = assignmentData(userId, config);
  if (!assignment) return null;
  const { deckId, handId, discardId } = assignment;
  const deck = game.cards.get(deckId);
  const hand = game.cards.get(handId);
  const discard = game.cards.get(discardId);
  const table = game.cards.get(config.tableId);
  return { ...assignment, deck, hand, discard, table };
}

export function hasStacks(assignment) {
  return Boolean(assignment?.deck?.type === 'deck' && assignment.hand?.type === 'hand' &&
    assignment.discard?.type === 'pile' && assignment.table?.type === 'pile');
}

export function registerSettings(SettingsApp) {
  game.settings.register(MODULE_ID, 'hudVisible', {
    scope: 'client', config: false, type: Boolean, default: true,
    onChange: () => Hooks.callAll(`${MODULE_ID}.hudVisibilityChanged`)
  });
  game.settings.register(MODULE_ID, 'setsMode', {
    name: 'FUACE.SetsMode', hint: 'FUACE.SetsModeHint',
    scope: 'world', config: true, type: String, default: 'rules',
    choices: { rules: 'FUACE.SetsModeRules', assisted: 'FUACE.SetsModeAssisted' },
    onChange: () => Hooks.callAll(`${MODULE_ID}.setsModeChanged`)
  });
  game.settings.register(MODULE_ID, 'deckMappings', { scope: 'world', config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, 'configuration', {
    scope: 'world', config: false, type: Object, default: { version: 2, tableId: '', players: {}, characters: {} },
    onChange: () => Hooks.callAll(`${MODULE_ID}.configurationChanged`)
  });
  game.settings.registerMenu(MODULE_ID, 'deckAssignmentMenu', {
    name: 'FUACE.SetupTitle', label: 'FUACE.Setup', hint: 'FUACE.SetupHint',
    icon: 'fa-solid fa-cards', type: SettingsApp, restricted: true
  });
}

export function cardData(card) {
  const flags = card.flags[MODULE_ID] ?? {};
  const name = card.toObject().name;
  const joker = flags.isJoker === true || /joker/i.test(name);
  const suit = joker ? flags.phantomSuit : card.suit || flags.suit || name.match(/clubs|diamonds|hearts|spades/i)?.[0];
  const rank = joker ? flags.phantomValue : card.value || flags.value || (/\bace\b/i.test(name) ? 1 : name.match(/\d+/)?.[0]);
  return { id: card.id, img: card.faces[0]?.img || card.img, name, joker, suit: suit?.toLowerCase(), rank: Number(rank) };
}

export function characterOptions(actor, assignment = {}) {
  const skills = aceSkills(actor);
  return {
    level: Number(actor?.system.level?.value ?? actor?.system.level ?? 0),
    suits: assignment.suits ?? DEFAULT_SUITS,
    magic: assignment.magic ?? skills.magic,
    mulligan: assignment.mulligan ?? skills.mulligan,
    forbiddenRite: assignment.forbiddenRite ?? skills.forbiddenRite
  };
}
