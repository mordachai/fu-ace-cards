import { MODULE_ID, cardData, characterOptions, getAssignment, settings } from './config.js';
import { DEFAULT_SUITS, findSets, getEffect, mpLimit, mulliganLimit, SET_NAMES, STATUS_IDS, suggestSets } from './rules.js';
import { submit } from './workflow.js';

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;
const base = HandlebarsApplicationMixin(ApplicationV2);
const template = name => `modules/${MODULE_ID}/templates/${name}.hbs`;
const integer = (value, max) => Math.min(max, Math.max(0, Math.trunc(Number(value) || 0)));
const option = (id, name, selected) => ({ id, name, selected: id === selected });
const byName = (a, b) => a.name.localeCompare(b.name);
const notify = error => ui.notifications.error(error.message || String(error));

function selectOptions(items, selected) {
  return items.map(({ id, name }) => option(id, name, selected));
}

export class SetupApp extends base {
  static DEFAULT_OPTIONS = {
    id: 'fu-ace-settings', classes: ['fu-ace'], tag: 'form',
    window: { title: 'FUACE.SetupTitle', resizable: true }, position: { width: 720, height: 'auto' },
    form: { handler: SetupApp.save, closeOnSubmit: true }
  };
  static PARTS = { form: { template: template('setup'), scrollable: ['.ace-assignments'] } };

  async _prepareContext() {
    const config = settings();
    const legacy = game.settings.get(MODULE_ID, 'deckMappings');
    const stacks = [...game.cards].sort(byName);
    const piles = stacks.filter(stack => stack.type === 'pile');
    const oldTables = piles.filter(stack => stack.name === 'Table');
    return {
      tables: selectOptions(piles, config.tableId || (oldTables.length === 1 ? oldTables[0].id : '')),
      players: [...game.users].filter(user => !user.isGM || config.players[user.id]).sort(byName).map(user => {
        const assignment = config.players[user.id] ?? (!config.tableId ? legacy[user.id] : undefined) ?? {};
        return {
          id: user.id, name: user.name, character: user.character?.name,
          decks: selectOptions(stacks.filter(stack => stack.type === 'deck'), assignment.deckId),
          hands: selectOptions(stacks.filter(stack => stack.type === 'hand'), assignment.handId),
          discards: selectOptions(piles, assignment.discardId),
          magic: assignment.magic ?? (assignment.deckId ? 1 : 0), mulligan: assignment.mulligan ?? 0,
          forbiddenRite: assignment.forbiddenRite,
          suits: Object.entries(assignment.suits ?? DEFAULT_SUITS).map(([suit, element]) => ({
            suit, elements: selectOptions(Object.values(DEFAULT_SUITS).map(value => ({ id: value, name: value })), element)
          }))
        };
      })
    };
  }

  static async save(_event, _form, formData) {
    if (!game.user.isGM) return;
    try {
      const fields = formData.object;
      const table = game.cards.get(fields.table);
      if (table?.type !== 'pile') throw new Error('Choose a shared pile for the table.');
      const players = {};
      const used = new Set([table.id]);
      for (const user of game.users) {
        const get = key => fields[`${user.id}-${key}`];
        const ids = ['deck', 'hand', 'discard'].map(get);
        if (!ids.some(Boolean)) continue;
        if (!ids.every(Boolean) || new Set(ids).size !== 3 || ids.some(id => used.has(id))) {
          throw new Error(`${user.name} needs three unique stacks that are assigned to nobody else.`);
        }
        const [deckId, handId, discardId] = ids;
        if (game.cards.get(deckId)?.type !== 'deck' || game.cards.get(handId)?.type !== 'hand' || game.cards.get(discardId)?.type !== 'pile') {
          throw new Error(`Check the stack types for ${user.name}.`);
        }
        const suits = Object.fromEntries(Object.keys(DEFAULT_SUITS).map(suit => [suit, get(suit)]));
        if (new Set(Object.values(suits)).size !== 4 || Object.values(suits).some(element => !Object.values(DEFAULT_SUITS).includes(element))) {
          throw new Error(`Choose a different element for each suit for ${user.name}.`);
        }
        players[user.id] = { deckId, handId, discardId, suits, magic: integer(get('magic'), 3),
          mulligan: integer(get('mulligan'), 2), forbiddenRite: get('forbiddenRite') === true };
        ids.forEach(id => used.add(id));
      }
      if (fields.permissions) {
        const { NONE, OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
        await table.update({ ownership: { default: OBSERVER } }, { recursive: false });
        for (const [userId, assignment] of Object.entries(players)) {
          await game.cards.get(assignment.deckId).update({ ownership: { default: NONE } }, { recursive: false });
          for (const id of [assignment.handId, assignment.discardId]) {
            await game.cards.get(id).update({ ownership: { default: NONE, [userId]: OBSERVER } }, { recursive: false });
          }
        }
      }
      await game.settings.set(MODULE_ID, 'configuration', { version: 1, tableId: table.id, players });
      ui.notifications.info('Ace of Cards setup saved.');
    } catch (error) {
      notify(error);
      throw error;
    }
  }
}

export class CardsApp extends base {
  static DEFAULT_OPTIONS = {
    id: 'fu-ace-panel', classes: ['fu-ace'],
    window: { title: 'FUACE.Title', icon: 'fa-solid fa-cards', resizable: true },
    position: { width: 630, height: 'auto' },
    actions: {
      select: CardsApp.select, suggest: CardsApp.suggest, command: CardsApp.command,
      joker: CardsApp.joker, resolve: CardsApp.resolve, setup: () => new SetupApp().render(true)
    }
  };
  static PARTS = { panel: { template: template('panel'), scrollable: ['.ace-panel'] } };

  userId;
  zone = 'hand';
  selected = new Set();
  busy = false;

  get playerId() {
    return game.user.isGM ? this.userId ?? Object.keys(settings().players)[0] : game.user.id;
  }

  async _prepareContext() {
    const user = game.users.get(this.playerId);
    const assignment = getAssignment(this.playerId);
    const table = game.cards.get(settings().tableId);
    const skill = characterOptions(user?.character, assignment ?? {});
    const canSeeHand = assignment?.hand?.testUserPermission(game.user, 'OBSERVER');
    const hand = (canSeeHand ? assignment.hand.cards.contents : []).map(card => this.viewCard(card, 'hand', true));
    const tableCards = (table?.testUserPermission(game.user, 'OBSERVER') ? table.cards.contents : []).map(card => this.viewCard(card, 'table', Boolean(assignment && card.source?.id === assignment.deckId)));
    const available = (this.zone === 'hand' ? hand : tableCards).filter(card => card.own);
    const ids = new Set(available.map(card => card.id));
    this.selected = new Set([...this.selected].filter(id => ids.has(id)));
    const chosen = available.filter(card => this.selected.has(card.id));
    const setOptions = { forbiddenRite: skill.forbiddenRite && skill.magic === 3 };
    const mp = user?.character?.system.resources?.mp?.value ?? 0;
    const affordable = count => count * 5 <= Math.min(mpLimit(skill.magic), mp);
    const choices = affordable(chosen.length) ? findSets(chosen, setOptions).map(type => ({ type, label: SET_NAMES[type] })) : [];
    if (!choices.length && chosen.length >= 2 && affordable(chosen.length) && chosen.every(card => !card.joker || card.rank)) {
      choices.push({ type: 'no-effect', label: 'without effect' });
    }
    const suggestions = suggestSets(available, setOptions).filter(set => affordable(set.cardIds.length)).map(set => ({
      ids: set.cardIds.join(','), label: `${SET_NAMES[set.type]} · ${set.cardIds.map(id => available.find(card => card.id === id).display).join(', ')}`
    }));
    return {
      gm: game.user.isGM, configured: canSeeHand, activeGM: Boolean(game.users.activeGM),
      players: selectOptions(Object.keys(settings().players).map(id => game.users.get(id)).filter(Boolean).sort(byName), this.playerId),
      hand, table: tableCards, choices, suggestions, canMove: chosen.length > 0, canMulligan: this.zone === 'hand' &&
        chosen.length > 0 && chosen.length <= mulliganLimit(skill.mulligan), onTable: this.zone === 'table',
      count: chosen.length, mp, busy: this.busy
    };
  }

  viewCard(card, zone, own) {
    const view = cardData(card);
    return { ...view, own, zone, selected: this.zone === zone && this.selected.has(card.id),
      display: view.joker && view.rank ? `Joker (${view.rank} ${view.suit})` : view.name };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelector('[name="player"]')?.addEventListener('change', event => {
      this.userId = event.target.value;
      this.selected.clear();
      this.render();
    });
  }

  static select(_event, target) {
    const { zone, id } = target.dataset;
    if (this.zone !== zone) this.selected.clear();
    this.zone = zone;
    if (this.selected.has(id)) this.selected.delete(id);
    else if (this.selected.size < 5) this.selected.add(id);
    this.render();
  }

  static suggest(_event, target) {
    this.selected = new Set(target.dataset.ids.split(','));
    this.render();
  }

  async run(action, payload) {
    if (this.busy) return;
    this.busy = true;
    try {
      await submit(action, payload, this.playerId);
      this.selected.clear();
    } catch (error) {
      notify(error);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  static command(_event, target) {
    return this.run(target.dataset.command, { ids: [...this.selected] });
  }

  static async joker(_event, target) {
    const { id, zone } = target.dataset;
    const rankOptions = Array.from({ length: 7 }, (_, index) => `<option value="${index + 1}">${index + 1}</option>`).join('');
    const suitOptions = Object.keys(DEFAULT_SUITS).map(suit => `<option value="${suit}">${suit}</option>`).join('');
    const data = await DialogV2.input({ window: { title: 'Assign Joker' }, rejectClose: false,
      content: `<label>Suit <select name="suit"><option value="">Clear assignment</option>${suitOptions}</select></label>
        <label>Rank <select name="rank">${rankOptions}</select></label>` });
    if (data) await this.run('joker', { id, zone, suit: data.suit, rank: Number(data.rank) });
  }

  static async resolve(_event, target) {
    const type = target.dataset.type;
    const assignment = getAssignment(this.playerId);
    const stack = assignment?.[this.zone];
    const cards = [...this.selected].map(id => stack?.cards.get(id)).filter(Boolean).map(cardData);
    const skill = characterOptions(game.users.get(this.playerId)?.character, assignment);
    const effect = getEffect(type, cards, skill);
    const options = effect.elements?.map(element => `<option value="${element}">${element}</option>`).join('');
    const choice = options ? `<label>Element <select name="element">${options}</select></label>` : '';
    const statuses = effect.kind === 'status' ? STATUS_IDS.map(id => `<label><input type="checkbox" name="${id}"> ${id}</label>`).join(' ') : '';
    const instruction = effect.targets ? `<p>Target the eligible ${effect.targets} you can see before confirming. The GM reviews the effect.</p>` : '';
    const data = await DialogV2.input({ window: { title: SET_NAMES[type] ?? 'Resolve without effect' }, rejectClose: false,
      content: `<p>Spend ${cards.length * 5} MP to resolve this set?</p>${instruction}${choice}${statuses}` });
    if (data) await this.run('resolve', { type, zone: this.zone, ids: [...this.selected], element: data.element,
      statuses: STATUS_IDS.filter(id => data[id]), sceneId: canvas.scene?.id,
      targets: [...game.user.targets].map(token => token.document.uuid) });
  }
}
