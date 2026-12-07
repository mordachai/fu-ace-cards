import { MODULE_ID, registerSettings } from './config.js';
import { SetupApp } from './apps.js';
import { CardsHUD } from './hud.js';
import { damageElementDisplay, supportsAutomation } from './projectfu.js';
import { finishResolution, needsDamageElement, registerRequests, submit } from './workflow.js';

let hud;
let refreshQueued = false;
const hudVisible = () => game.settings.get(MODULE_ID, 'hudVisible');

function refresh() {
  if (!hud || refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    if (hudVisible() && hud.rendered) hud.render();
  });
}

function syncHUD() {
  if (!hud) return;
  if (hudVisible()) return hud.render({ force: true });
  return hud.close();
}

Hooks.once('init', () => {
  registerSettings(SetupApp);
  registerRequests();
});

Hooks.once('ready', async () => {
  await foundry.applications.handlebars.loadTemplates({
    fuAceCard: `modules/${MODULE_ID}/templates/card.hbs`,
    fuAceSelection: `modules/${MODULE_ID}/templates/selection.hbs`
  });
  hud = new CardsHUD();
  game.modules.get(MODULE_ID).api = { open: async () => {
    if (!hudVisible()) await game.settings.set(MODULE_ID, 'hudVisible', true);
    return syncHUD();
  } };
  syncHUD();
});

Hooks.on('getSceneControlButtons', controls => {
  if (!controls.tokens) return;
  controls.tokens.tools.aceOfCards = {
    name: 'aceOfCards', title: 'FUACE.ToggleHUD', icon: 'fa-solid fa-cards',
    toggle: true, active: hudVisible(), onChange: (_event, active) => game.settings.set(MODULE_ID, 'hudVisible', active)
  };
});

Hooks.on(`${MODULE_ID}.hudVisibilityChanged`, syncHUD);
for (const hook of ['createCard', 'updateCard', 'deleteCard', 'createCards', 'updateCards', 'deleteCards',
  'updateActor', 'createItem', 'updateItem', 'deleteItem', 'updateUser', 'userConnected',
  'createChatMessage', 'updateChatMessage', 'deleteChatMessage',
  `${MODULE_ID}.configurationChanged`]) {
  Hooks.on(hook, refresh);
}

function text(parent, tag, content) {
  const element = document.createElement(tag);
  element.textContent = content;
  parent.append(element);
  return element;
}

function addChatButton(actions, label, action, icon) {
  const button = text(actions, 'button', label);
  button.type = 'button';
  button.className = 'fu-tag button';
  if (icon) addElementIcon(button, icon);
  button.addEventListener('click', async () => {
    const buttons = actions.querySelectorAll('button');
    buttons.forEach(control => { control.disabled = true; });
    try { await action(); }
    catch (error) { ui.notifications.error(error.message || String(error)); }
    finally { buttons.forEach(control => { control.disabled = false; }); }
  });
}

function addElementIcon(parent, icon) {
  const image = document.createElement('i');
  image.className = `fu-icon--s fu-icon--bg ${icon}`;
  image.setAttribute('aria-hidden', 'true');
  parent.append(image);
}

Hooks.on('renderChatMessageHTML', (message, html) => {
  if (!message.isContentVisible) return;
  const { request, receipt, operation } = message.flags[MODULE_ID] ?? {};
  if (request) {
    const body = html.querySelector('.message-content') ?? html;
    text(body, 'p', receipt || 'Awaiting the GM.');
  }
  if (!operation || operation.version !== 1 || !message.author?.isGM) return;
  const { effect } = operation;
  const canApply = supportsAutomation() && !['attack', 'none'].includes(effect.kind) && operation.targets.length > 0;
  const awaitingElement = operation.state === 'awaiting-effect' && needsDamageElement(operation);
  const choosesElement = game.user.id === operation.userId;
  const content = html.querySelector('.message-content') ?? html;
  const detailed = content.querySelector('.fu-ace-set-chat');
  if (detailed && operation.element) {
    const { name, icon } = damageElementDisplay(operation.element);
    const meter = detailed.querySelector('.fu-ace-chat-damage');
    if (meter) {
      meter.classList.add(operation.element);
      meter.dataset.tooltip = name;
      if (icon && !meter.querySelector('i')) addElementIcon(meter, icon);
    }
    const description = detailed.querySelector('.fu-ace-chat-effect');
    if (description) text(description, 'p', game.i18n.format('FUACE.ChatChosenElement', { element: name }));
  }
  let body = content.querySelector('.fu-ace-resolution');
  if (!body) {
    body = document.createElement('div');
    body.className = 'chat-desc';
    content.append(body);
    if (!detailed) text(body, 'p', `${operation.cost} MP · ${operation.cards.map(card => card.name).join(', ')}`);
  }
  if (!detailed) {
    if (effect.kind === 'damage') text(body, 'p', `${effect.amount} ${operation.element ?? ''} damage · ${operation.targets.length} selected${effect.ignoreResistance ? ' · ignores Resistance and Immunity' : ''}`);
    if (effect.kind === 'recover') text(body, 'p', `Restore ${effect.amount} ${effect.resources.join(' and ').toUpperCase()} to each of ${operation.targets.length} targets.`);
    if (effect.kind === 'status') text(body, 'p', `${effect.remove ? 'Remove' : 'Apply'} ${operation.statuses.join(' and ')} · ${operation.targets.length} selected`);
    if (effect.kind === 'attack' && operation.element) text(body, 'p', `Damage element: ${operation.element}.`);
    if (effect.manual) text(body, 'p', effect.manual);
  }
  if (operation.state === 'complete') text(body, 'p', `Resolved · ${operation.drawn} replacement cards drawn.`);
  else if (awaitingElement) {
    text(body, 'p', game.i18n.localize(choosesElement ? 'FUACE.ChatChooseElement' : 'FUACE.ChatWaitingElement'));
  }
  else if (operation.state === 'awaiting-effect') {
    text(body, 'p', game.i18n.localize(canApply ? 'FUACE.ChatEffectPending' : 'FUACE.ChatManualPending'));
  }
  else if (operation.state === 'cancelled') text(body, 'p', 'Closed by the GM after manual reconciliation.');
  else {
    const stage = operation.failedStage ?? operation.state;
    const checkpoint = {
      paying: 'FUACE.ReviewPayment', discarding: 'FUACE.ReviewDiscard',
      applying: 'FUACE.ReviewEffect', drawing: 'FUACE.ReviewDraw'
    }[stage] ?? 'FUACE.ReviewResolution';
    const key = operation.state === 'review' ? 'FUACE.ChatReviewStep' : 'FUACE.ChatCurrentStep';
    text(body, 'p', game.i18n.format(key, { step: game.i18n.localize(checkpoint) }));
    if (operation.error) text(body, 'p', operation.error);
    if (stage === 'applying') {
      text(body, 'p', game.i18n.format('FUACE.ChatCompletedTargets', { count: operation.completed.length, total: operation.targets.length }));
    }
  }
  if (awaitingElement && choosesElement) {
    const actions = document.createElement('div');
    actions.className = 'ace-chat-buttons ace-chat-elements pfu-tags';
    content.append(actions);
    for (const element of effect.elements) {
      const { name, icon } = damageElementDisplay(element);
      addChatButton(actions, name, () => submit('choose-element', { messageId: message.id, element }), icon);
    }
  }
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  const ready = operation.state === 'awaiting-effect' && !awaitingElement;
  const review = awaitingElement || ['review', 'paying', 'discarding', 'applying', 'drawing'].includes(operation.state);
  if (!ready && !review) return;
  const targets = operation.targets.map(uuid => foundry.utils.fromUuidSync(uuid)?.name).filter(Boolean);
  if (targets.length) text(body, 'p', `GM targets: ${targets.join(', ')}`);
  const actions = document.createElement('div');
  actions.className = 'ace-chat-buttons pfu-tags';
  content.append(actions);
  const addButton = (mode, label) => addChatButton(actions, label, () => finishResolution(message, mode));
  if (ready) {
    if (canApply) addButton('apply', 'Apply effect and draw');
    addButton('manual', 'Effect handled manually · draw');
  } else addButton('close', 'Close after manual reconciliation');
});
