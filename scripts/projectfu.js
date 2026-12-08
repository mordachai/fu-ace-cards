let adapter;
let chatBuilder;

function matchesItem(item, type, name) {
  return item.type === type && (item.system?.fuid === name.replaceAll(' ', '-') ||
    item.name.trim().toLowerCase() === name);
}

export function ownsCharacter(user, actor) {
  return actor?.type === 'character' && actor.testUserPermission(user, 'OWNER');
}

function hasAceItems(actor) {
  return actor.items.some(item => matchesItem(item, 'class', 'ace of cards') || matchesItem(item, 'skill', 'magic cards'));
}

export function cardCharacters(user) {
  if (!user) return [];
  return game.actors.filter(actor => ownsCharacter(user, actor) && hasAceItems(actor));
}

export function cardCharacter(user, assignment) {
  if (!user || !assignment) return undefined;
  if (assignment.actorId) return game.actors.get(assignment.actorId);
  if (ownsCharacter(user, user.character)) return user.character;
  const candidates = cardCharacters(user);
  if (candidates.length === 1) return candidates[0];
}

export function canDealCards(user, assignment) {
  const actor = cardCharacter(user, assignment);
  return Boolean(ownsCharacter(user, actor) && hasAceItems(actor));
}

export function aceSkills(actor) {
  const skill = name => actor?.items.find(item => matchesItem(item, 'skill', name));
  return {
    magic: skill('magic cards')?.system.level.value ?? 1,
    mulligan: skill('mulligan')?.system.level.value ?? 0,
    forbiddenRite: actor?.items.some(item => matchesItem(item, 'heroic', 'forbidden rite')) ?? false
  };
}

export function damageElementDisplay(element) {
  const config = CONFIG.FU;
  return {
    name: game.i18n.localize(config?.damageTypes?.[element] ?? element),
    icon: config?.affinityIcons?.[element]
  };
}

export function projectfuIcon(key) {
  return CONFIG.FU?.allIcon?.[key];
}

export function resourceDisplay(resource) {
  const [name, abbr] = resource === 'mp' ? ['MindPoints', 'MindAbbr'] : ['HealthPoints', 'HealthAbbr'];
  return { name: game.i18n.localize(`FU.${name}`), abbr: game.i18n.localize(`FU.${abbr}`), icon: projectfuIcon(resource) };
}

function resolutionCardData(operation) {
  const { cards, cost, type, effect, element } = operation;
  const localize = key => game.i18n.localize(key);
  const format = (key, data) => game.i18n.format(`FUACE.${key}`, data);
  const elementDisplay = element ? damageElementDisplay(element) : undefined;
  const { amount } = effect;
  const recovery = effect.kind === 'recover' ? effect.resources.map(resourceDisplay) : undefined;

  let description;
  switch (effect.kind) {
    case 'damage':
      description = format(effect.limit ? 'ChatDamageLimited' : 'ChatDamageEnemies', {
        amount, limit: effect.limit
      });
      break;
    case 'recover':
      description = format('ChatRecoverAllies', { amount, resources: recovery.map(resource => resource.abbr).join(' / ') });
      break;
    case 'status':
      description = localize(effect.remove ? 'FUACE.EffectRemove' : 'FUACE.EffectApply');
      break;
    case 'attack':
      description = effect.manual;
      break;
    default:
      description = localize('FUACE.ChatNoSetEffect');
  }
  return {
    cost, multiple: Boolean(effect.targets), description, amount, element, elementDisplay,
    manual: effect.kind === 'attack' ? undefined : effect.manual,
    requirement: type !== 'no-effect' ? localize(`FUACE.SetRequirement.${type}`) : undefined,
    damage: effect.kind === 'damage',
    ignoresAffinity: effect.ignoreResistance,
    breakdown: effect.breakdown,
    rankLabel: type === 'double-trouble' ? 'FUACE.ChatHighestRank' : 'FUACE.ChatRankTotal',
    recovery,
    showElement: Boolean(effect.elements?.length),
    cards: cards.map(card => ({
      ...card,
      assignment: card.joker && card.suit && card.rank
        ? format('ChatJokerAssignment', { rank: card.rank, suit: localize(`FUACE.Suit.${card.suit}`) })
        : undefined
    }))
  };
}

export async function createResolutionChat(actor, moduleId, operation) {
  const ChatMessage = foundry.documents.ChatMessage;
  const id = foundry.utils.randomID();
  const flags = { [moduleId]: { operation: { ...operation, id } } };
  const view = resolutionCardData(operation);
  const content = await foundry.applications.handlebars.renderTemplate(
    `modules/${moduleId}/templates/chat-resolution.hbs`, view
  );
  // ProjectFU 5.0.1 uses this builder internally and does not expose it on game.projectfu.
  chatBuilder ??= import('/systems/projectfu/module/helpers/chat-builder.mjs')
    .then(({ FUChatBuilder }) => FUChatBuilder)
    .catch(() => undefined);
  const Builder = await chatBuilder;
  if (!Builder) {
    const message = await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }), flavor: operation.label, content, flags
    });
    if (!message) throw new Error('The resolution chat message could not be created.');
    return message;
  }

  const item = actor.items.find(item => matchesItem(item, 'skill', 'magic cards'));
  const builder = new Builder(actor, item).withFlags(flags);
  const flavor = item ? {
    order: NaN,
    partial: 'systems/projectfu/templates/chat/chat-check-flavor-item-v2.hbs',
    data: { item: { id: item.id, uuid: item.uuid, img: item.img, pack: item.pack, name: operation.label } }
  } : {
    order: NaN,
    partial: 'systems/projectfu/templates/chat/chat-check-flavor-check.hbs',
    data: { title: operation.label }
  };
  builder.sections.push(flavor, { order: 0, content });
  await builder.create();
  // The builder awaits creation but does not return the document in ProjectFU 5.0.1.
  const message = game.messages.find(message => message.author?.id === game.user.id &&
    message.getFlag(moduleId, 'operation')?.id === id);
  if (!message) throw new Error('The resolution chat message could not be found.');
  return message;
}

export function supportsAutomation() {
  return game.system.id === 'projectfu' && game.system.version === '5.0.1';
}

function loadAdapter() {
  // ProjectFU 5.0.1 does not expose these pipelines as a public module API.
  if (!supportsAutomation()) {
    throw new Error('Automatic effects are available on ProjectFU 5.0.1. Resolve this effect manually.');
  }
  adapter ??= Promise.all([
    import('/systems/projectfu/module/helpers/inline-helper.mjs'),
    import('/systems/projectfu/module/checks/damage-data.mjs'),
    import('/systems/projectfu/module/pipelines/damage-pipeline.mjs'),
    import('/systems/projectfu/module/pipelines/resource-pipeline.mjs'),
    import('/systems/projectfu/module/pipelines/effects.mjs')
  ]).then(parts => Object.assign({}, ...parts));
  return adapter;
}

export async function applyEffect(source, target, operation) {
  const { effect, element, statuses } = operation;
  const api = await loadAdapter();
  const origin = api.InlineSourceInfo.fromInstance(source, null, operation.label);
  if (effect.kind === 'damage') {
    const data = api.DamageData.construct(element, effect.amount);
    const ignore = effect.ignoreResistance === true;
    const request = new api.DamageRequest(origin, [target], data, { ignoreResistance: ignore, ignoreImmunities: ignore });
    await api.DamagePipeline.process(request);
  }
  if (effect.kind === 'recover') {
    for (const resource of effect.resources) {
      await api.ResourcePipeline.processRecovery(new api.ResourceRequest(origin, [target], resource, effect.amount));
    }
  }
  if (effect.kind === 'status') {
    for (const id of statuses) {
      if (effect.remove) await api.disableStatusEffect(target, id);
      else if (!target.statuses.has(id)) await api.createStatusEffect(target, id, origin);
    }
  }
}
