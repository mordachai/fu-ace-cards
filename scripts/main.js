import { MODULE_ID, registerSettings } from './config.js';
import { CardsApp, SetupApp } from './apps.js';
import { supportsAutomation } from './projectfu.js';
import { finishResolution, registerRequests } from './workflow.js';

let panel;
const showPanel = () => panel.render({ force: true });
const refresh = () => { if (panel?.rendered) panel.render(); };

Hooks.once('init', () => {
  registerSettings(SetupApp);
  registerRequests();
});

Hooks.once('ready', async () => {
  await foundry.applications.handlebars.loadTemplates({ fuAceCard: `modules/${MODULE_ID}/templates/card.hbs` });
  panel = new CardsApp();
  game.modules.get(MODULE_ID).api = { open: showPanel };
});

Hooks.on('getSceneControlButtons', controls => {
  if (!controls.tokens) return;
  controls.tokens.tools.aceOfCards = {
    name: 'aceOfCards', title: 'FUACE.Title', icon: 'fa-solid fa-cards', button: true,
    onChange: () => { if (panel) showPanel(); }
  };
});

for (const hook of ['createCard', 'updateCard', 'deleteCard', 'createCards', 'updateCards', 'deleteCards',
  'updateActor', 'updateUser', 'userConnected', 'updateChatMessage', `${MODULE_ID}.configurationChanged`]) {
  Hooks.on(hook, refresh);
}

function text(parent, tag, content) {
  const element = document.createElement(tag);
  element.textContent = content;
  parent.append(element);
  return element;
}

Hooks.on('renderChatMessageHTML', (message, html) => {
  const { request, receipt, operation } = message.flags[MODULE_ID] ?? {};
  if (request) {
    const body = html.querySelector('.message-content') ?? html;
    text(body, 'p', receipt || 'Awaiting the GM.');
  }
  if (!operation || operation.version !== 1 || !message.author?.isGM) return;
  const { effect } = operation;
  const body = html.querySelector('.message-content') ?? html;
  body.classList.add('fu-ace-chat');
  text(body, 'p', `${operation.cost} MP · ${operation.cards.map(card => card.name).join(', ')}`);
  if (effect.kind === 'damage') text(body, 'p', `${effect.amount} ${operation.element} damage · ${operation.targets.length} selected${effect.ignoreResistance ? ' · ignores Resistance and Immunity' : ''}`);
  if (effect.kind === 'recover') text(body, 'p', `Restore ${effect.amount} ${effect.resources.join(' and ').toUpperCase()} to each of ${operation.targets.length} targets.`);
  if (effect.kind === 'status') text(body, 'p', `${effect.remove ? 'Remove' : 'Apply'} ${operation.statuses.join(' and ')} · ${operation.targets.length} selected`);
  if (effect.kind === 'attack') text(body, 'p', `Damage element: ${operation.element}.`);
  if (effect.manual) text(body, 'p', effect.manual);
  if (operation.state === 'complete') text(body, 'p', `Resolved · ${operation.drawn} replacement cards drawn.`);
  else if (operation.state === 'awaiting-effect') text(body, 'p', 'Awaiting GM confirmation. Cards are in the discard pile.');
  else if (operation.state === 'cancelled') text(body, 'p', 'Closed by the GM after manual reconciliation.');
  else text(body, 'p', `GM review: ${operation.failedStage ?? operation.state}. ${operation.error ?? ''} Completed targets: ${operation.completed.length}.`);
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  const reversible = operation.state === 'awaiting-effect';
  const review = ['review', 'paying', 'discarding', 'applying', 'drawing'].includes(operation.state);
  if (!reversible && !review) return;
  const targets = operation.targets.map(uuid => foundry.utils.fromUuidSync(uuid)?.name).filter(Boolean);
  if (targets.length) text(body, 'p', `GM targets: ${targets.join(', ')}`);
  const actions = document.createElement('div');
  actions.className = 'ace-chat-buttons';
  body.append(actions);
  const addButton = (mode, label) => {
    const button = text(actions, 'button', label);
    button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await finishResolution(message, mode); }
      catch (error) { ui.notifications.error(error.message || String(error)); }
      finally { button.disabled = false; }
    });
  };
  if (reversible) {
    if (supportsAutomation() && !['attack', 'none'].includes(effect.kind) && operation.targets.length) addButton('apply', 'Apply effect and draw');
    addButton('manual', 'Effect handled manually · draw');
  } else addButton('close', 'Close after manual reconciliation');
});
