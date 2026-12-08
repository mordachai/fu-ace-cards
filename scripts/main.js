import { MODULE_ID, registerSettings } from './config.js';
import { SetupApp } from './apps.js';
import { CardsHUD } from './hud.js';
import { damageElementDisplay, projectfuIcon, supportsAutomation } from './projectfu.js';
import { STATUS_IDS } from './rules.js';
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
    fuAceSelection: `modules/${MODULE_ID}/templates/selection.hbs`,
    fuAceMP: `modules/${MODULE_ID}/templates/mp.hbs`,
    fuAceEffectSummary: `modules/${MODULE_ID}/templates/effect-summary.hbs`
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
  `${MODULE_ID}.configurationChanged`, `${MODULE_ID}.setsModeChanged`]) {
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

function addElementIcon(parent, icon, size = 'xs') {
  const image = document.createElement('i');
  image.className = `fu-icon--${size} ${icon}`;
  image.setAttribute('aria-hidden', 'true');
  parent.append(image);
}

function addPaymentControls(body, message, operation) {
  const { effect } = operation;
  const localize = key => game.i18n.localize(`FUACE.${key}`);
  const fields = document.createElement('div');
  fields.className = 'ace-chat-choices';
  body.append(fields);
  const addChoices = (legend, name, type, choices) => {
    const group = document.createElement('fieldset');
    fields.append(group);
    text(group, 'legend', localize(legend));
    const options = document.createElement('div');
    options.className = 'ace-chat-options';
    group.append(options);
    for (const { id, label, icon } of choices) {
      const option = document.createElement('label');
      option.className = 'ace-inline-icon';
      const input = document.createElement('input');
      input.type = type;
      input.name = `${message.id}-${name}`;
      input.value = id;
      option.append(input);
      if (icon) addElementIcon(option, icon);
      option.append(label);
      options.append(option);
    }
    return () => [...options.querySelectorAll('input:checked')].map(input => input.value);
  };
  const selectedStatuses = effect.kind === 'status' && addChoices('ResolveStatusCount', 'status', 'checkbox',
    STATUS_IDS.map(id => ({ id, label: localize(`Status.${id}`) })));
  const selectedElement = needsDamageElement(operation) && addChoices('ChatChooseElement', 'element', 'radio',
    effect.elements.map(id => {
      const { name, icon } = damageElementDisplay(id);
      return { id, label: name, icon };
    }));
  const actions = document.createElement('div');
  actions.className = 'ace-chat-buttons pfu-tags';
  body.append(actions);
  addChatButton(actions, game.i18n.format('FUACE.ChatPayMP', { cost: operation.cost }), () => {
    const statuses = selectedStatuses ? selectedStatuses() : [];
    const [element] = selectedElement ? selectedElement() : [];
    if (selectedStatuses && statuses.length !== 2) throw new Error(localize('ResolveStatusCount'));
    if (selectedElement && !element) throw new Error(localize('ChatChooseElement'));
    return submit('pay-resolution', { messageId: message.id, statuses, element });
  }, projectfuIcon('mp'));
  addChatButton(actions, localize('ChatCancelSet'), () => submit('cancel-resolution', { messageId: message.id }));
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
  const canApply = supportsAutomation() && Boolean(effect.targets);
  const awaitingPayment = operation.state === 'awaiting-payment';
  const activeGM = game.user.isGM && game.users.activeGM?.id === game.user.id;
  const awaitingElement = operation.state === 'awaiting-effect' && needsDamageElement(operation);
  const choosesElement = game.user.id === operation.userId;
  const content = html.querySelector('.message-content') ?? html;
  const detailed = content.querySelector('.fu-ace-set-chat');
  if (detailed && !detailed.querySelector('.fu-ace-chat-cost')) {
    const cost = game.i18n.format('FUACE.MPCost', { cost: operation.cost });
    const tag = [...content.querySelectorAll('.pfu-tags .fu-tag')].find(item => item.textContent.trim().replace(/\s+/g, ' ') === cost);
    const mpIcon = projectfuIcon('mp');
    if (tag && mpIcon && !tag.querySelector('i')) {
      tag.classList.add('fu-ace-chat-cost');
      addElementIcon(tag, mpIcon);
    }
    const heading = detailed.querySelector('.fu-ace-chat-damage-heading h3');
    const damageIcon = projectfuIcon('damage');
    if (heading && damageIcon && !heading.querySelector('i')) {
      heading.classList.add('ace-inline-icon');
      addElementIcon(heading, damageIcon);
    }
  }
  if (detailed && operation.element) {
    const { name, icon } = damageElementDisplay(operation.element);
    const meter = detailed.querySelector('.fu-ace-chat-damage');
    if (meter) {
      meter.classList.add(operation.element);
      meter.dataset.tooltip = name;
      if (icon && !meter.querySelector('i')) addElementIcon(meter, icon, 's');
    }
    const section = detailed.querySelector('.fu-ace-chat-effect');
    const line = section?.querySelector('.fu-ace-chat-element') ?? (section && text(section, 'p', ''));
    if (line) {
      line.hidden = false;
      const label = text(line, 'span', game.i18n.format('FUACE.ChatChosenElement', { element: name }));
      label.className = 'ace-inline-icon';
      if (icon) addElementIcon(label, icon);
    }
  }
  if (detailed && !awaitingPayment && !operation.cancelledBeforePayment) {
    const targetCount = detailed.querySelector('.fu-ace-chat-target-count[hidden]');
    if (targetCount && operation.targets.length && operation.state !== 'awaiting-effect') {
      targetCount.hidden = false;
      targetCount.textContent = game.i18n.format('FUACE.ChatSelectedTargets', { count: operation.targets.length });
    }
    const description = detailed.querySelector('.fu-ace-chat-description');
    if (description && effect.kind === 'status' && operation.statuses.length) {
      description.textContent = game.i18n.format(effect.remove ? 'FUACE.ChatRemoveStatuses' : 'FUACE.ChatApplyStatuses', {
        statuses: operation.statuses.map(status => game.i18n.localize(`FUACE.Status.${status}`)).join(', ')
      });
    }
  }
  let body = content.querySelector('.fu-ace-resolution');
  if (!body) {
    body = document.createElement('div');
    body.className = 'chat-desc fu-ace-resolution';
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
  if (awaitingPayment) {
    if (game.users.activeGM && (activeGM || choosesElement)) addPaymentControls(body, message, operation);
    else text(body, 'p', game.i18n.localize(game.users.activeGM ? 'FUACE.ChatWaitingPayment' : 'FUACE.NoGM'));
    return;
  }
  if (operation.state === 'complete') text(body, 'p', `Resolved · ${operation.drawn} replacement cards drawn.`);
  else if (awaitingElement) {
    text(body, 'p', game.i18n.localize(choosesElement ? 'FUACE.ChatChooseElement' : 'FUACE.ChatWaitingElement'));
  }
  else if (operation.state === 'awaiting-effect') {
    text(body, 'p', game.i18n.localize(canApply ? 'FUACE.ChatEffectPending' : 'FUACE.ChatManualPending'));
  }
  else if (operation.state === 'cancelled') text(body, 'p', operation.cancelledBeforePayment
    ? game.i18n.localize('FUACE.ChatCancelledBeforePayment') : 'Closed by the GM after manual reconciliation.');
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
  const ready = operation.state === 'awaiting-effect' && !awaitingElement;
  const review = awaitingElement || ['review', 'paying', 'discarding', 'applying', 'drawing'].includes(operation.state);
  const showApply = ready && canApply && game.users.activeGM && (activeGM || choosesElement);
  if (!showApply && !(activeGM && (ready || review))) return;
  const actions = document.createElement('div');
  actions.className = 'ace-chat-buttons pfu-tags';
  content.append(actions);
  if (showApply) {
    const instruction = effect.limit ? 'TargetLimitedEnemies' : effect.targets === 'allies' ? 'TargetAllies' : 'TargetEnemies';
    text(body, 'p', game.i18n.localize(`FUACE.${instruction}`));
    const label = effect.kind === 'damage' ? 'FU.ChatApplyDamage' : effect.kind === 'recover' ? 'FUACE.ChatApplyRecovery' : 'FUACE.ChatApplyStatusesAction';
    const icon = effect.kind === 'damage' ? damageElementDisplay(operation.element).icon : undefined;
    addChatButton(actions, game.i18n.localize(label), () => {
      const targeted = [...game.user.targets];
      const tokens = targeted.length ? targeted : canvas.tokens?.controlled ?? [];
      return submit('apply-resolution', { messageId: message.id, sceneId: canvas.scene?.id,
        targets: tokens.map(token => token.document.uuid) });
    }, icon);
  }
  if (activeGM) {
    const mode = ready ? 'manual' : 'close';
    const label = ready ? 'Effect handled manually · draw' : 'Close after manual reconciliation';
    addChatButton(actions, label, () => finishResolution(message, mode));
  }
});
