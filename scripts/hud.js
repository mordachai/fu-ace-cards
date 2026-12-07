import { SetupApp } from './apps.js';
import { MODULE_ID, assignmentData, cardData, characterOptions, getAssignment, hasStacks, settings } from './config.js';
import { canDealCards, cardCharacter, cardCharacters, ownsCharacter } from './projectfu.js';
import { DEFAULT_SUITS, findSets, getEffect, mpLimit, mulliganLimit, SET_NAMES, STATUS_IDS, suggestSets } from './rules.js';
import { dealOpeningHands, needsOpeningHand, pendingResolutionFor, submit } from './workflow.js';

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;
const localize = key => game.i18n.localize(`FUACE.${key}`);
const format = (key, data) => game.i18n.format(`FUACE.${key}`, data);

function effectSummary(type, cards, skill) {
  const { kind, amount, elements, resources, remove } = getEffect(type, cards, skill);
  switch (kind) {
    case 'damage': return format('EffectDamage', { amount, elements: elements.join(' / ') });
    case 'recover': return format('EffectRecover', { amount, resources: resources.join(' + ').toUpperCase() });
    case 'status': return localize(remove ? 'EffectRemove' : 'EffectApply');
    case 'attack': return localize('EffectAttack');
    default: return '';
  }
}

function fan(cards) {
  return cards.map((card, index) => {
    const offset = index - (cards.length - 1) / 2;
    return { ...card, spread: offset * 14, angle: offset * 8, drop: offset ** 2 * 3, lift: offset ** 2 * 4 };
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
    this.hotbarObserver?.disconnect();
    this.hotbarObserver = undefined;
    document.removeEventListener('pointerdown', this.dismissMenu);
    super._onClose(options);
  }

  async _prepareContext() {
    const config = settings();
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
    const limit = mpLimit(skill.magic);
    const paymentBlocks = count => {
      if (!ownedCharacter) {
        if (character) return [format('CharacterNotOwned', { player: user.name, character: character.name })];
        if (assignment.actorId) return [localize('LinkedCharacterMissing')];
        return [format(cardCharacters(user).length > 1 ? 'ChooseDeckCharacter' : 'NoCharacter', { player: user.name })];
      }
      const cost = count * 5;
      const blocks = [];
      if (cost > limit) {
        const required = [1, 2, 3].find(level => mpLimit(level) >= cost);
        blocks.push(format('SetSkillTooLow', { skill: skill.magic, limit, required }));
      }
      if (cost > mp) blocks.push(format('SetNotEnoughMP', { mp, cost, short: cost - mp }));
      return blocks;
    };
    const pendingMessage = configured ? pendingResolutionFor(playerId) : undefined;
    const pending = pendingMessage?.flags[MODULE_ID].operation;
    const pendingHint = pending && format(
      pending.state === 'awaiting-effect' ? 'PendingEffect' : 'PendingReview',
      { set: pending.label, player: user.name }
    );
    const jokerUnassigned = chosen.some(card => card.joker && (!card.suit || !card.rank));
    const choices = findSets(chosen, setOptions).map(type => ({
      type, label: SET_NAMES[type], detail: effectSummary(type, chosen, skill), primary: true
    }));
    const needsJoker = !choices.length && jokerUnassigned;
    const blockers = chosen.length >= 2 ? paymentBlocks(chosen.length) : [];
    if (needsJoker && chosen.length >= 2) blockers.unshift(localize('SetJokerFirst'));
    if (chosen.length >= 2 && !activeGM) blockers.push(localize('NoGM'));
    else if (chosen.length >= 2 && gm && activeGM.id !== game.user.id) blockers.push(localize('PanelReadOnly'));
    const selectionHint = chosen.length < 2 ? localize('SelectMoreCards') :
      !choices.length && !needsJoker ? localize('SelectionNoMatch') : '';
    if (!choices.length && chosen.length >= 2) {
      choices.push({ type: 'no-effect', label: localize(needsJoker ? 'SelectedSet' : 'WithoutEffect') });
    }

    const suggestions = this.menu === 'sets' ? zonesWithSets(zones, setOptions, paymentBlocks, skill) : [];
    const roster = gm ? this.roster(config, playerId, tableCards) : [];

    return {
      gm, configured, visibleTable, canAct, canManage, busy: this.busy,
      showDock: configured || roster.length > 0,
      status: !activeGM ? { label: 'FUACE.GMOffline', detail: 'FUACE.NoGM' } :
        gm && activeGM.id !== game.user.id ? { label: 'FUACE.ReadOnly', detail: 'FUACE.PanelReadOnly' } : undefined,
      roster, readyToDeal: roster.filter(player => player.ready).length, rosterOpen: this.menu === 'roster',
      setsOpen: configured && this.menu === 'sets', handOpen: configured && this.handOpen, tableOpen: this.isTableOpen,
      name: user?.name, character: character?.name, hand: fan(hand), table: tableCards,
      tableSelectionOwner: gm && this.zone === 'table' ? user?.name : undefined,
      choices, suggestions, canDeal, openingHand: canDeal && needsOpeningHand(assignment),
      handSelected: this.zone === 'hand' && chosen.length > 0, tableSelected: this.zone === 'table' && chosen.length > 0,
      onTable: this.zone === 'table', count: chosen.length, cost: chosen.length * 5, mp,
      canDraw: canDeal && hand.length + ownTable.length < 5 &&
        (assignment.deck.availableCards.length || assignment.discard.cards.some(card => card.source?.id === assignment.deckId)),
      canMulligan: this.zone === 'hand' && chosen.length > 0 && chosen.length <= mulliganLimit(skill.mulligan),
      canResolve: canAct && !pending && !blockers.length, blockers, selectionHint, pendingHint,
      pendingMessageId: pendingMessage?.id, showLinkSetup: canManage && !ownedCharacter && chosen.length >= 2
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
      display: view.joker && view.rank ? `Joker (${view.rank} ${view.suit})` : view.name };
  }

  _onRender(context, options) {
    super._onRender(context, options);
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
    ui.sidebar.changeTab('chat', 'primary');
    ui.sidebar.expand();
    requestAnimationFrame(() => {
      const message = [...ui.chat.element.querySelectorAll('.chat-message')].find(
        entry => entry.dataset.messageId === target.dataset.messageId
      );
      message?.scrollIntoView({ block: 'center' });
    });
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
    return this.run(() => submit(command, { ids: [...this.selected] }, id));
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
    const { rank, suit } = cardData(card);
    const rankOptions = Array.from({ length: 7 }, (_, index) => {
      const value = index + 1;
      return `<option value="${value}" ${value === rank ? 'selected' : ''}>${value}</option>`;
    }).join('');
    const suitOptions = Object.keys(DEFAULT_SUITS).map(value =>
      `<option value="${value}" ${value === suit ? 'selected' : ''}>${localize(`Suit.${value}`)}</option>`).join('');
    const editor = this.jokerEditor = {};
    try {
      const data = await DialogV2.input({ classes: ['fu-ace', 'fu-ace-dialog'], window: { title: localize('AssignJoker') }, rejectClose: false,
        render: (_event, dialog) => { editor.dialog = dialog; },
        content: `<label class="ace-dialog-field">${localize('JokerSuit')} <select name="suit"><option value="">${localize('JokerClear')}</option>${suitOptions}</select></label>
          <label class="ace-dialog-field">${localize('JokerRank')} <select name="rank">${rankOptions}</select></label>` });
      if (data) await this.run(() => submit('joker', { id, zone, suit: data.suit, rank: Number(data.rank) }, playerId),
        { clearSelection: false });
    } finally {
      this.jokerEditor = undefined;
    }
  }

  static async resolve(_event, target) {
    const { type } = target.dataset;
    const playerId = this.playerId;
    const zone = this.zone;
    const assignment = getAssignment(playerId);
    const cards = [...this.selected].map(id => assignment?.[zone]?.cards.get(id)).filter(Boolean).map(cardData);
    if (cards.length < 2) return;
    const character = cardCharacter(game.users.get(playerId), assignment);
    if (!character) return;
    const skill = characterOptions(character, assignment);
    const effect = getEffect(type, cards, skill);
    const statuses = effect.kind === 'status' ? `<div class="ace-dialog-statuses">${STATUS_IDS.map(id =>
      `<label><input type="checkbox" name="${id}"> ${localize(`Status.${id}`)}</label>`).join('')}</div>` : '';
    const detail = effectSummary(type, cards, skill);
    const instruction = effect.targets ? `<p>${localize(effect.targets === 'allies' ? 'TargetAllies' : 'TargetEnemies')}</p>` : '';
    const data = await DialogV2.input({ classes: ['fu-ace', 'fu-ace-dialog'], window: { title: SET_NAMES[type] ?? localize('WithoutEffect') }, rejectClose: false,
      ok: { label: localize('SendToChat'), icon: 'fa-solid fa-message' },
      content: `<p class="ace-dialog-cost"><strong>${format('MPCost', { cost: cards.length * 5 })}</strong>${detail}</p>${instruction}${statuses}` });
    if (data) await this.run(() => submit('resolve', { type, zone, actorId: character.id, ids: cards.map(card => card.id),
      statuses: STATUS_IDS.filter(id => data[id]), sceneId: canvas.scene?.id,
      targets: [...game.user.targets].map(token => token.document.uuid) }, playerId));
  }
}

function zonesWithSets(zones, options, paymentBlocks, skill) {
  return Object.entries(zones).map(([zone, available]) => ({
    zone, title: zone === 'hand' ? 'FUACE.Hand' : 'FUACE.SharedTable',
    sets: suggestSets(available, options).map(({ type, cardIds }) => {
      const cards = cardIds.map(id => available.find(card => card.id === id));
      return {
        ids: cardIds.join(','), label: SET_NAMES[type], cost: cards.length * 5,
        cards: cards.map(card => card.display).join(', '), detail: effectSummary(type, cards, skill),
        paymentBlocks: paymentBlocks(cards.length)
      };
    })
  })).filter(group => group.sets.length);
}
