import { MODULE_ID, assignmentData, cardData, settings } from './config.js';
import { cardCharacters } from './projectfu.js';
import { pendingResolutionFor, serializeCardAction } from './workflow.js';

const TYPES = { table: 'pile', deck: 'deck', hand: 'hand', discard: 'pile' };
const PLAYER_STACKS = ['deck', 'hand', 'discard'];
const localize = key => game.i18n.localize(`FUACE.${key}`);
let settingUp = false;

export async function bundledDecks() {
  const pack = game.packs.get(`${MODULE_ID}.ace-of-card-decks`);
  const decks = (await pack?.getDocuments() ?? []).filter(deck => deck.type === 'deck' && deck.cards.size);
  return decks.sort((a, b) => a.name.localeCompare(b.name));
}

export function previewDeck(deck) {
  const cards = deck.cards.map(cardData);
  const front = cards.find(card => card.rank === 1 && card.suit === 'hearts') ?? cards[0];
  const accent = cards.find(card => card.rank === 1 && card.suit === 'spades');
  return {
    id: deck.id, name: deck.name.replace(/^AC - /, '').replace(/ Deck$/, ''),
    front: front.img, accent: accent?.img ?? front.img, back: deck.cards.get(front.id).back.img || deck.img
  };
}

function validStack(id, kind) {
  const stack = game.cards.get(id);
  return stack?.type === TYPES[kind] ? stack : undefined;
}

function managedStack(kind, userId = '', actorId = '') {
  return game.cards.find(stack => {
    const tag = stack.flags[MODULE_ID]?.setup;
    return stack.type === TYPES[kind] && tag?.kind === kind &&
      (actorId ? tag.actorId === actorId : !tag.actorId && tag.userId === userId);
  });
}

export function setupState(config = settings(), selections) {
  const legacy = config.tableId ? {} : game.settings.get(MODULE_ID, 'deckMappings');
  const assignments = { ...legacy, ...config.players };
  let table = validStack(config.tableId, 'table') ?? managedStack('table');
  let ambiguousTable = false;
  if (!table && Object.keys(legacy).length) {
    const discardIds = new Set(Object.values(assignments).map(assignment => assignment.discardId));
    const deckIds = new Set(Object.values(legacy).map(assignment => assignment.deckId).filter(Boolean));
    const oldTables = game.cards.filter(stack => stack.type === 'pile' && stack.name === 'Table' && !discardIds.has(stack.id));
    const inPlay = oldTables.filter(stack => stack.cards.some(card => deckIds.has(card.source?.id)));
    ambiguousTable = inPlay.length > 1;
    table = inPlay.length === 1 ? inPlay[0] : oldTables.length === 1 ? oldTables[0] : undefined;
  }
  const players = game.users.filter(user => !user.isGM || assignments[user.id])
    .sort((a, b) => a.name.localeCompare(b.name)).flatMap(user => {
      const current = assignmentData(user.id, config) ?? legacy[user.id];
      const candidates = cardCharacters(user);
      if (!candidates.length) return [];
      const requested = selections?.get(user.id)?.actorId;
      const actor = requested ? candidates.find(actor => actor.id === requested) :
        candidates.find(actor => actor.id === current?.actorId) ??
        candidates.find(actor => actor.id === user.character?.id) ??
        (candidates.length === 1 ? candidates[0] : undefined);
      if (requested && !actor) throw new Error(localize('ResolutionActorUnavailable'));
      const assignment = config.characters?.[actor?.id] ??
        (!current?.actorId || current.actorId === actor?.id ? current : undefined) ?? {};
      const migrates = !current?.actorId && Boolean(current) && !config.characters?.[actor?.id];
      const stacks = Object.fromEntries(PLAYER_STACKS.map(kind =>
        [kind, validStack(assignment[`${kind}Id`], kind) ??
          (actor && managedStack(kind, user.id, actor.id)) ??
          (migrates || !current ? managedStack(kind, user.id) : undefined)]));
      const assigned = Boolean(current && (!current.actorId || current.actorId === actor?.id));
      const needsDeck = !stacks.deck || candidates.some(candidate =>
        candidate.id !== actor?.id && !validStack(config.characters?.[candidate.id]?.deckId, 'deck'));
      return [{ user, actor, candidates, assignment, stacks, assigned, needsDeck }];
    });
  return { table, players, ambiguousTable };
}

async function ensurePlayerFolder(user, actor, stacks) {
  const existing = game.folders.find(folder => folder.type === 'Cards' && folder.flags[MODULE_ID]?.actorId === actor.id);
  const name = `${user.name} · ${actor.name}`;
  const legacy = stacks.hand?.folder;
  const legacyFolder = legacy?.type === 'Cards' && legacy.flags[MODULE_ID]?.playerId === user.id &&
    !legacy.flags[MODULE_ID]?.actorId ? legacy : undefined;
  const folder = existing ?? legacyFolder;
  if (folder) {
    if (folder.name !== name || !folder.flags[MODULE_ID]?.actorId) {
      await folder.update({ name, [`flags.${MODULE_ID}.actorId`]: actor.id });
    }
    return folder;
  }
  return foundry.documents.Folder.create({
    name, type: 'Cards', flags: { [MODULE_ID]: { actorId: actor.id } }
  });
}

function makeStack(kind, user, actor, source, folderId) {
  const userId = user?.id ?? '';
  const ownership = ownershipFor(kind, userId);
  const data = {
    name: actor ? `${actor.name} · ${localize(kind === 'discard' ? 'Discard' : kind === 'deck' ? 'Deck' : 'Hand')}` : localize('SharedTable'),
    type: TYPES[kind], ownership, folder: folderId,
    flags: { [MODULE_ID]: { setup: { kind, userId, actorId: actor?.id ?? '' } } }
  };
  if (source) {
    data.img = source.img;
    data.flags[MODULE_ID].setup.deck = source.id;
    data.cards = source.cards.map(card => {
      const copy = card.toObject();
      delete copy._id;
      delete copy._stats;
      copy.origin = null;
      copy.drawn = false;
      copy.face = null;
      copy.back.img ||= source.img;
      return copy;
    });
  }
  return data;
}

function ownershipFor(kind, userId) {
  const { NONE, OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  if (kind === 'table') return { default: OBSERVER };
  if (kind === 'deck' || !userId) return { default: NONE };
  return { default: NONE, [userId]: OBSERVER };
}

export async function provisionWorld({ deckId, selections }) {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) throw new Error(localize('SetupActiveGM'));
  if (settingUp) throw new Error(localize('SetupInProgress'));
  settingUp = true;
  try {
    await serializeCardAction(() => provision({ deckId, selections }));
  } finally {
    settingUp = false;
  }
}

async function provision({ deckId, selections }) {
  const config = settings();
  const { table, players, ambiguousTable } = setupState(config, selections);
  if (ambiguousTable) throw new Error(localize('SetupTableConflict'));
  const chosen = players.filter(({ user, assigned }) => assigned || selections.has(user.id));
  if (!chosen.length) throw new Error(localize('SetupSelectPlayers'));

  const chosenIds = new Set(chosen.map(({ user }) => user.id));
  const controllers = new Map();
  for (const { user, actor } of chosen) {
    if (!actor) throw new Error(game.i18n.format('FUACE.SetupChooseCharacterFor', { player: user.name }));
    if (controllers.has(actor.id)) throw new Error(game.i18n.format('FUACE.SetupDuplicateCharacter', { character: actor.name }));
    controllers.set(actor.id, user.id);
  }
  const used = new Set(table ? [table.id] : []);
  const assignments = { ...config.players };
  const characters = { ...config.characters };
  const inactive = [];
  for (const [id, route] of Object.entries(config.players)) {
    const assignment = assignmentData(id, config);
    const newController = controllers.get(route.actorId);
    const chosenActor = chosen.find(({ user }) => user.id === id)?.actor.id;
    const relinquished = route.actorId && (newController && newController !== id || chosenActor && chosenActor !== route.actorId);
    if (relinquished) {
      if (pendingResolutionFor(id)) throw new Error(localize('FinishPendingResolution'));
      if (!newController && table?.cards.some(card => card.source?.id === assignment.deckId)) {
        throw new Error(game.i18n.format('FUACE.SetupReturnStagedCards', {
          character: game.actors.get(route.actorId)?.name ?? game.users.get(id)?.name ?? route.actorId
        }));
      }
      delete assignments[id];
      if (!newController) inactive.push(assignment);
    }
    if (chosenIds.has(id) || newController) continue;
    for (const kind of PLAYER_STACKS) {
      if (assignment[`${kind}Id`]) used.add(assignment[`${kind}Id`]);
    }
  }
  for (const { user, stacks } of chosen) {
    for (const stack of Object.values(stacks).filter(Boolean)) {
      if (used.has(stack.id)) {
        throw new Error(game.i18n.format('FUACE.SetupStackConflict', { player: user.name, stack: stack.name }));
      }
      used.add(stack.id);
    }
  }

  const needsDeck = chosen.some(({ stacks }) => !stacks.deck);
  const source = needsDeck ? (await bundledDecks()).find(deck => deck.id === deckId) : undefined;
  if (!source && needsDeck) throw new Error(localize('SetupNoDecks'));

  const updates = [];
  const ensureStack = async (existing, kind, user, actor, folderId = null) => {
    const stack = existing ?? await foundry.documents.Cards.create(
      makeStack(kind, user, actor, kind === 'deck' ? source : undefined, folderId)
    );
    if (!stack) throw new Error(localize('SetupCreateFailed'));
    const update = { _id: stack.id };
    const ownership = ownershipFor(kind, user?.id);
    if (!foundry.utils.equals(stack.ownership, ownership)) update.ownership = ownership;
    if ((stack.folder?.id ?? null) !== folderId) update.folder = folderId;
    if (actor && stack.flags[MODULE_ID]?.setup?.actorId !== actor.id) {
      update.flags = foundry.utils.mergeObject(stack.flags, {
        [MODULE_ID]: { setup: { kind, userId: user.id, actorId: actor.id } }
      }, { inplace: false });
    }
    if (Object.keys(update).length > 1) updates.push(update);
    return stack.id;
  };

  const tableId = await ensureStack(table, 'table');
  for (const { user, actor, assignment, stacks } of chosen) {
    const options = selections.get(user.id);
    const next = { ...assignment, ...options };
    delete next.actorId;
    const folder = await ensurePlayerFolder(user, actor, stacks);
    if (!folder) throw new Error(localize('SetupCreateFailed'));
    for (const kind of PLAYER_STACKS) next[`${kind}Id`] = await ensureStack(stacks[kind], kind, user, actor, folder.id);
    characters[actor.id] = next;
    assignments[user.id] = { actorId: actor.id };
  }
  for (const assignment of inactive) {
    for (const kind of PLAYER_STACKS) {
      const stack = validStack(assignment[`${kind}Id`], kind);
      if (stack) updates.push({ _id: stack.id, ownership: ownershipFor(kind) });
    }
  }
  if (updates.length) await foundry.documents.Cards.updateDocuments(updates, { recursive: false });
  await game.settings.set(MODULE_ID, 'configuration', {
    ...config, version: 2, tableId, players: assignments, characters, starterDeckId: deckId || config.starterDeckId || ''
  });
}
