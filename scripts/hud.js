import { SetupApp } from './apps.js';
import { TableCardMotion } from './card-motion.js';
import { MODULE_ID, assignmentData, cardData, characterOptions, getAssignment, hasStacks, settings } from './config.js';
import { canDealCards, cardCharacter, cardCharacters, damageElementDisplay, ownsCharacter, projectfuIcon, resourceDisplay } from './projectfu.js';
import { DEFAULT_SUITS, findSets, getEffect, mulliganLimit, SET_NAMES, suggestSets } from './rules.js';
import { dealOpeningHands, needsOpeningHand, pendingResolutionFor, resolutionPayment, submit } from './workflow.js';

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;
const localize = key => game.i18n.localize(`FUACE.${key}`);
const format = (key, data) => game.i18n.format(`FUACE.${key}`, data);
const assistedSets = () => game.settings.get(MODULE_ID, 'setsMode') === 'assisted';

const SET_EXAMPLES = {
  'magic-pair': [[5, 'hearts'], [5, 'clubs']],
  'triple-support': [[3, 'hearts'], [3, 'clubs'], [3, 'spades']],
  'double-trouble': [[2, 'hearts'], [2, 'clubs'], [5, 'diamonds'], [5, 'spades']],
  'blinding-flush': [[2, 'clubs'], [3, 'diamonds'], [4, 'hearts'], [5, 'spades']],
  'magic-flush': [[2, 'hearts'], [3, 'hearts'], [4, 'hearts'], [5, 'hearts']],
  jackpot: [[7, 'hearts'], [7, 'clubs'], [7, 'diamonds'], [7, 'spades']],
  'full-status': [[4, 'hearts'], [4, 'clubs'], [6, 'hearts'], [6, 'diamonds'], [6, 'spades']],
  'forbidden-monarch': [[7, 'hearts'], [7, 'clubs'], [7, 'diamonds'], [7, 'spades'], []]
};

function effectSummary({ kind, amount, elements, resources, remove }) {
  switch (kind) {
    case 'damage': return {
      text: format('EffectDamage', { amount }),
      leadingIcon: projectfuIcon('damage'),
      types: elements.map(damageElementDisplay)
    };
    case 'recover': return { text: format('EffectRecover', { amount }), types: resources.map(resourceDisplay) };
    case 'status': return { text: localize(remove ? 'EffectRemove' : 'EffectApply') };
    case 'attack': return { text: localize('EffectAttack'), types: elements.map(damageElementDisplay) };
    default: return {};
  }
}

function fan(cards) {
  return cards.map((card, index) => {
    const offset = index - (cards.length - 1) / 2;
    return { ...card, spread: offset * 14, angle: offset * 8, drop: offset ** 2 * 3, lift: offset ** 2 * 4 };
  });
}

function jokerArt(deck, suit, rank) {
  if (!suit || !rank) return;
  for (const card of deck?.cards ?? []) {
    const view = cardData(card);
    if (!view.joker && view.suit === suit && view.rank === rank) return view.img;
  }
}

function openChat(messageId) {
  ui.sidebar.changeTab('chat', 'primary');
  ui.sidebar.expand();
  if (!messageId) return;
  requestAnimationFrame(() => {
    const message = [...ui.chat.element.querySelectorAll('.chat-message')].find(
      entry => entry.dataset.messageId === messageId
    );
    message?.scrollIntoView({ block: 'center' });
  });
}

export class CardsHUD extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'fu-ace-hud', classes: ['fu-ace', 'fu-ace-hud'],
    window: { frame: false, positioned: false },
    actions: {
      hand: CardsHUD.toggleHand, table: CardsHUD.toggleTable, menu: CardsHUD.toggleMenu,
      player: CardsHUD.viewPlayer, select: CardsHUD.select, suggest: CardsHUD.suggest,
      command: CardsHUD.command, deal: CardsHUD.deal, joker: CardsHUD.joker, resolve: CardsHUD.resolve,
      setup: () => new SetupApp().render(true),
      chat: CardsHUD.openResolutionChat
    }
  };

  static PARTS = {
    hud: { template: `modules/${MODULE_ID}/templates/hud.hbs`, scrollable: ['.ace-table-cards', '.ace-menu-content'] }
  };

  userId;
  zone = 'hand';
  selected = new Set();
  busy = false;
  handOpen = false;
  tableOpen;
  menu;
  focusCard;
  focusControl;
  hotbarObserver;
  jokerEditor;
  tableMotion = new TableCardMotion();

  dismissMenu = event => {
    if (!this.menu || this.element?.contains(event.target)) return;
    this.menu = undefined;
    this.render();
  };

  get playerId() {
    if (!game.user.isGM) return game.user.id;
    const ids = Object.keys(settings().players).filter(id => game.users.has(id));
    return ids.includes(this.userId) ? this.userId : ids[0];
  }

  get isTableOpen() {
    return this.tableOpen ?? Boolean(game.cards.get(settings().tableId)?.cards.size || pendingResolutionFor(this.playerId));
  }

  async _insertElement(element, options) {
    const middle = document.getElementById('ui-middle');
    if (!middle) return super._insertElement(element, options);
    middle.append(element);
    document.addEventListener('pointerdown', this.dismissMenu);
    const hotbar = document.getElementById('hotbar');
    if (hotbar) {
      const align = () => {
        const hud = element.getBoundingClientRect();
        const bar = hotbar.getBoundingClientRect();
        const offset = hud.height && bar.height ? (hud.bottom - bar.top) * element.offsetHeight / hud.height : 0;
        element.style.setProperty('--ace-hotbar', `${Math.max(0, offset)}px`);
      };
      align();
      this.hotbarObserver = new ResizeObserver(align);
      this.hotbarObserver.observe(hotbar);
      this.hotbarObserver.observe(element);
    }
  }

  _onClose(options) {
    this.tableMotion.clear();
    this.hotbarObserver?.disconnect();
    this.hotbarObserver = undefined;
    document.removeEventListener('pointerdown', this.dismissMenu);
    super._onClose(options);
  }

  async _prepareContext() {
    const config = settings();
    const assisted = assistedSets();
    const playerId = this.playerId;
    const user = game.users.get(playerId);
    const assignment = getAssignment(playerId, config);
    const table = game.cards.get(config.tableId);
    const visibleTable = table?.testUserPermission(game.user, 'OBSERVER');
    const configured = hasStacks(assignment) && visibleTable && assignment.hand.testUserPermission(game.user, 'OBSERVER');
    const gm = game.user.isGM;
    const activeGM = game.users.activeGM;
    const canManage = gm && activeGM?.id === game.user.id && !this.busy;
    const canAct = configured && !this.busy && (gm ? canManage : Boolean(activeGM));
    const owners = new Map(Object.keys(config.players).map(id => [assignmentData(id, config).deckId, game.users.get(id)]));
    const hand = (configured ? assignment.hand.cards.contents : []).map(card => {
      const own = card.source?.id === assignment.deckId;
      return this.viewCard(card, 'hand', own, undefined, own && canAct);
    });
    const tableCards = (visibleTable ? table.cards.contents : []).map(card => {
      const deckId = card.source?.id;
      const owner = owners.get(deckId);
      const own = configured && deckId === assignment.deckId;
      const manageCard = canManage && owner && hasStacks(getAssignment(owner.id, config));
      return {
        ...this.viewCard(card, 'table', own, owner?.name, manageCard || (own && canAct)),
        selectable: own || manageCard,
        userId: owner?.id
      };
    });
    const ownTable = tableCards.filter(card => card.own);
    const zones = { hand: hand.filter(card => card.own), table: ownTable };
    const ids = new Set(zones[this.zone].map(card => card.id));
    this.selected = new Set([...this.selected].filter(id => ids.has(id)));
    if (!this.selected.size && this.zone === 'table' && (!ownTable.length || !this.isTableOpen)) this.zone = 'hand';
    const chosen = zones[this.zone].filter(card => this.selected.has(card.id));
    const character = cardCharacter(user, assignment);
    const ownedCharacter = ownsCharacter(user, character);
    const canDeal = configured && canDealCards(user, assignment);
    const skill = characterOptions(character, assignment ?? {});
    const setOptions = { forbiddenRite: skill.forbiddenRite && skill.magic === 3 };
    const mp = character?.system.resources?.mp?.value ?? 0;
    const tableSelected = this.zone === 'table' && chosen.length > 0;
    const readyToResolve = tableSelected && chosen.length >= 2;
    const pendingMessage = configured ? pendingResolutionFor(playerId) : undefined;
    const pending = pendingMessage?.flags[MODULE_ID].operation;
    const pendingHint = pending && format({
      'awaiting-effect': 'PendingEffect', 'awaiting-payment': 'PendingPayment'
    }[pending.state] ?? 'PendingReview', { set: pending.label });
    const matches = readyToResolve ? findSets(chosen, setOptions) : [];
    const needsJoker = readyToResolve && !matches.length && chosen.some(card => card.joker && (!card.suit || !card.rank));
    const choices = matches.map(type => {
      const { text, types } = effectSummary(getEffect(type, chosen, skill));
      const detail = types?.length ? `${text} · ${types.map(entry => entry.name).join(' / ')}` : text;
      return { type, label: format('ResolveSet', { set: SET_NAMES[type] }), detail, primary: true };
    });
    if (readyToResolve && !choices.length && !needsJoker) {
      choices.push({ type: 'no-effect', label: localize('WithoutEffect') });
    }
    let characterBlock;
    if (readyToResolve && !ownedCharacter) {
      if (character) characterBlock = format('CharacterNotOwned', { player: user.name, character: character.name });
      else if (assignment.actorId) characterBlock = localize('LinkedCharacterMissing');
      else characterBlock = format(cardCharacters(user).length > 1 ? 'ChooseDeckCharacter' : 'NoCharacter', { player: user.name });
    }
    const { skillBlock, mpBlock } = readyToResolve && ownedCharacter && !pending ?
      resolutionPayment(chosen.length * 5, skill.magic, mp) : {};
    const blockers = [needsJoker && localize('SetJokerFirst'), characterBlock, skillBlock, mpBlock].filter(Boolean);
    const tableHint = pendingHint || blockers.join(' · ') || (tableSelected && !readyToResolve ? localize('SelectMoreCards') : '');

    const setsOpen = configured && this.menu === 'sets';
    let sets = [];
    if (setsOpen) sets = assisted ? matchingSets(zones, setOptions, skill) : setGuide();
    const roster = gm ? this.roster(config, playerId, tableCards) : [];

    return {
      gm, configured, visibleTable, canAct, canManage, busy: this.busy,
      showDock: configured || roster.length > 0,
      status: !activeGM ? { label: 'FUACE.GMOffline', detail: 'FUACE.NoGM' } :
        gm && activeGM.id !== game.user.id ? { label: 'FUACE.ReadOnly', detail: 'FUACE.PanelReadOnly' } : undefined,
      roster, readyToDeal: roster.filter(player => player.ready).length, rosterOpen: this.menu === 'roster',
      setsOpen, sets, assisted, handOpen: configured && this.handOpen, tableOpen: this.isTableOpen,
      name: user?.name, character: character?.name, hand: fan(hand), table: tableCards,
      choices, canDeal, openingHand: canDeal && needsOpeningHand(assignment),
      handSelected: this.zone === 'hand' && chosen.length > 0, tableSelected,
      mp, mpBlock, tableHint, tableWarning: Boolean(pendingHint || blockers.length),
      canDraw: canDeal && hand.length + ownTable.length < 5 &&
        (assignment.deck.availableCards.length || assignment.discard.cards.some(card => card.source?.id === assignment.deckId)),
      canMulligan: this.zone === 'hand' && chosen.length > 0 && chosen.length <= mulliganLimit(skill.mulligan),
      canMoveSelected: canAct && !pending,
      canResolve: canAct && readyToResolve && !pending && !blockers.length,
      pendingMessageId: pendingMessage?.id, showLinkSetup: canManage && !pending && Boolean(characterBlock)
    };
  }

  roster(config, playerId, tableCards) {
    return [...game.users].filter(user => config.players[user.id]).sort((a, b) => a.name.localeCompare(b.name)).map(user => {
      const assignment = getAssignment(user.id, config);
      const character = cardCharacter(user, assignment);
      const hand = assignment.hand?.cards.size ?? 0;
      const table = tableCards.filter(card => card.deckId === assignment.deckId).length;
      return {
        id: user.id, name: user.name, character: character?.name,
        img: character?.img || user.avatar || 'icons/svg/mystery-man.svg',
        selected: user.id === playerId, ready: canDealCards(user, assignment) && needsOpeningHand(assignment), configured: hasStacks(assignment),
        hand, table, draw: assignment.deck?.availableCards.length ?? 0, discard: assignment.discard?.cards.size ?? 0
      };
    });
  }

  viewCard(card, zone, own, owner, canEdit) {
    const view = cardData(card);
    return { ...view, own, selectable: own, canEdit, owner, zone, deckId: card.source?.id, selected: this.zone === zone && this.selected.has(card.id),
      ghostArt: view.joker ? jokerArt(card.source, view.suit, view.rank) : undefined,
      display: view.joker && view.rank ? `Joker (${view.rank} ${view.suit})` : view.name };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.tableMotion.render(this.element, settings().tableId);
    this.element.onkeydown = event => {
      if (event.key !== 'Escape') return;
      if (this.menu) {
        this.focusControl = this.menu;
        this.menu = undefined;
      } else {
        const table = event.target.closest('.ace-table-dock');
        this.focusControl = table ? 'table' : 'hand';
        if (table) this.tableOpen = false;
        else this.handOpen = false;
        this.clearSelection(table ? 'table' : 'hand');
      }
      event.preventDefault();
      event.stopPropagation();
      this.render();
    };
    if (this.focusCard) {
      [...this.element.querySelectorAll('[data-action="select"]')].find(card =>
        card.dataset.id === this.focusCard && card.dataset.zone === this.zone)?.focus({ preventScroll: true });
      this.focusCard = undefined;
    } else if (this.focusControl) {
      [...this.element.querySelectorAll('[data-action]')].find(control =>
        (control.dataset.menu ?? control.dataset.action) === this.focusControl)?.focus({ preventScroll: true });
      this.focusControl = undefined;
    }
  }

  clearSelection(zone) {
    if (this.zone === zone) this.selected.clear();
  }

  static toggleHand() {
    this.handOpen = !this.handOpen;
    if (!this.handOpen) this.clearSelection('hand');
    this.focusControl = 'hand';
    this.render();
  }

  static openResolutionChat(_event, target) {
    openChat(target.dataset.messageId);
  }

  static toggleTable() {
    this.tableOpen = !this.isTableOpen;
    if (!this.tableOpen) this.clearSelection('table');
    this.focusControl = 'table';
    this.render();
  }

  static toggleMenu(_event, target) {
    const { menu } = target.dataset;
    this.menu = this.menu === menu ? undefined : menu;
    this.focusControl = menu;
    this.render();
  }

  static viewPlayer(_event, target) {
    this.userId = target.dataset.userId;
    this.menu = undefined;
    this.handOpen = true;
    this.selected.clear();
    this.zone = 'hand';
    this.focusControl = 'hand';
    this.render();
  }

  static select(_event, target) {
    const { zone, id, userId } = target.dataset;
    if (zone === 'table' && game.user.isGM && userId !== this.playerId) {
      const assignment = getAssignment(userId);
      if (game.users.activeGM?.id !== game.user.id || !hasStacks(assignment) ||
        assignment.table.cards.get(id)?.source?.id !== assignment.deckId) return;
      this.userId = userId;
      this.selected.clear();
    }
    if (this.zone !== zone) this.selected.clear();
    this.zone = zone;
    this.focusCard = id;
    if (this.selected.has(id)) this.selected.delete(id);
    else if (this.selected.size < 5) this.selected.add(id);
    this.render();
  }

  static suggest(_event, target) {
    if (!assistedSets() || this.busy) return;
    const { zone, ids } = target.dataset;
    this.zone = zone;
    this.selected = new Set(ids.split(','));
    if (zone === 'hand') this.handOpen = true;
    else this.tableOpen = true;
    this.focusCard = [...this.selected][0];
    this.menu = undefined;
    this.render();
  }

  async run(operation, { clearSelection = true } = {}) {
    if (this.busy) return;
    this.busy = true;
    void this.render();
    try {
      await operation();
      if (clearSelection) {
        this.selected.clear();
        this.zone = 'hand';
      }
    } catch (error) {
      ui.notifications.error(error.message || String(error));
    } finally {
      this.busy = false;
      this.render();
    }
  }

  static command(_event, target) {
    const { command, userId } = target.dataset;
    const id = userId || this.playerId;
    return this.run(async () => {
      const ids = [...this.selected];
      if (command !== 'play') return submit(command, { ids }, id);
      this.tableMotion.capture(this.element, ids);
      try {
        await submit('play', { ids }, id);
        this.tableOpen = true;
      } catch (error) {
        this.tableMotion.forget(ids);
        throw error;
      }
    });
  }

  static deal() {
    return this.run(async () => {
      const { dealt, failed } = await dealOpeningHands();
      if (dealt) ui.notifications.info(format('DealtHands', { count: dealt }));
      if (failed.length) ui.notifications.warn(failed.join(' · '));
    });
  }

  static async joker(_event, target) {
    if (this.jokerEditor) {
      this.jokerEditor.dialog?.bringToFront();
      return;
    }
    const { id, zone } = target.dataset;
    const playerId = game.user.isGM ? target.dataset.userId || this.playerId : game.user.id;
    const assignment = getAssignment(playerId);
    const card = assignment?.[zone]?.cards.get(id);
    if (!card || card.source?.id !== assignment.deckId) return;
    const { rank, suit, img } = cardData(card);
    const editor = this.jokerEditor = {};
    try {
      const content = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/joker.hbs`, {
        img,
        suits: Object.entries(DEFAULT_SUITS).map(([value, defaultElement]) => {
          const name = localize(`Suit.${value}`).replace(/^[♣♦♥♠]\s*/u, '');
          const element = assignment.suits?.[value] ?? defaultElement;
          const mapped = damageElementDisplay(element);
          return {
            value, icon: value.slice(0, -1), element, elementIcon: mapped.icon, selected: value === suit,
            tooltip: format('JokerSuitElement', { suit: name, element: mapped.name })
          };
        }),
        ranks: Array.from({ length: 7 }, (_, index) => ({ value: index + 1, selected: index + 1 === rank }))
      });
      const data = await DialogV2.input({ classes: ['fu-ace', 'fu-ace-dialog'], window: { title: localize('AssignJoker') },
        position: { width: 510 }, rejectClose: false,
        content,
        render: (_event, dialog) => {
          editor.dialog = dialog;
          const form = dialog.element.querySelector('.dialog-form');
          const confirm = form.querySelector('button[data-action="ok"]');
          const ghost = form.querySelector('.ace-card-ghost');
          const updateSelection = () => {
            const selected = form.querySelectorAll('input:checked').length;
            confirm.disabled = !(selected === 2 || (suit && selected === 0));
            const art = jokerArt(assignment.deck, form.elements.suit.value, Number(form.elements.rank.value));
            if (art) ghost.setAttribute('src', art);
            else ghost.removeAttribute('src');
            ghost.hidden = !art;
          };
          form.addEventListener('change', updateSelection);
          form.querySelector('.ace-joker-reset').addEventListener('click', () => {
            form.querySelectorAll('input:checked').forEach(input => { input.checked = false; });
            updateSelection();
          });
          updateSelection();
        }
      });
      if (data) await this.run(() => submit('joker', { id, zone, suit: data.suit || '', rank: Number(data.rank) || null }, playerId),
        { clearSelection: false });
    } finally {
      this.jokerEditor = undefined;
    }
  }

  static resolve(_event, target) {
    if (this.busy || this.zone !== 'table') return;
    const { type } = target.dataset;
    const playerId = this.playerId;
    const ids = [...this.selected];
    if (ids.length < 2) return;
    const character = cardCharacter(game.users.get(playerId), getAssignment(playerId));
    if (!character) return;
    return this.run(async () => {
      await submit('resolve', { type, zone: 'table', actorId: character.id, ids }, playerId);
      openChat();
    });
  }
}

function exampleCard([rank, suit]) {
  const file = suit ? `${suit}-0${rank}` : 'red-joker';
  return {
    img: `modules/${MODULE_ID}/assets/elemental/${file}.webp`,
    display: suit ? format('SetExampleCard', { rank, suit: localize(`Suit.${suit}`) }) : localize('SetExampleJoker')
  };
}

function setGuide() {
  return Object.entries(SET_EXAMPLES).map(([type, example]) => ({
    label: SET_NAMES[type],
    cost: example.length * 5,
    requirement: localize(`SetRequirement.${type}`),
    effect: localize(`SetRuleEffect.${type}`),
    cards: example.map(exampleCard)
  }));
}

function matchingSets(zones, options, skill) {
  const groups = new Map();
  for (const [zone, available] of Object.entries(zones)) {
    const cardsById = new Map(available.map(card => [card.id, card]));
    for (const { type, cardIds } of suggestSets(available, options)) {
      if (!groups.has(type)) {
        groups.set(type, {
          label: type === 'magic-pair' ? localize('MagicPairs') : SET_NAMES[type],
          cost: cardIds.length * 5,
          requirement: localize(`SetRequirement.${type}`),
          sources: new Map()
        });
      }
      const { sources } = groups.get(type);
      if (!sources.has(zone)) {
        sources.set(zone, { zone, label: localize(zone === 'hand' ? 'Hand' : 'SharedTable'), combos: [] });
      }
      const cards = cardIds.map(id => cardsById.get(id));
      sources.get(zone).combos.push({ ids: cardIds.join(','), cards, summary: effectSummary(getEffect(type, cards, skill)) });
    }
  }
  return Object.keys(SET_EXAMPLES).filter(type => groups.has(type)).map(type => {
    const group = groups.get(type);
    return { ...group, sources: [...group.sources.values()] };
  });
}
