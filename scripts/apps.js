import { MODULE_ID, characterOptions, settings } from './config.js';
import { DEFAULT_SUITS } from './rules.js';
import { bundledDecks, previewDeck, provisionWorld, setupState } from './setup.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const base = HandlebarsApplicationMixin(ApplicationV2);
const template = name => `modules/${MODULE_ID}/templates/${name}.hbs`;
const integer = (value, max) => Math.min(max, Math.max(0, Math.trunc(Number(value) || 0)));
const option = (id, name, selected) => ({ id, name, selected: id === selected });
const notify = error => ui.notifications.error(error.message || String(error));

function selectOptions(items, selected) {
  return items.map(({ id, name }) => option(id, name, selected));
}

export class SetupApp extends base {
  static DEFAULT_OPTIONS = {
    id: 'fu-ace-settings', classes: ['fu-ace', 'fu-ace-setup'], tag: 'form',
    window: { title: 'FUACE.SetupTitle', icon: 'fa-solid fa-cards', resizable: true },
    position: { width: 660, height: 'auto' }, form: { handler: SetupApp.save }
  };

  static PARTS = { form: { template: template('setup'), scrollable: ['.ace-setup-body'] } };

  async _prepareContext() {
    const { table, players } = setupState();
    const needsDeck = players.some(player => player.needsDeck);
    const decks = needsDeck ? (await bundledDecks()).map(previewDeck) : [];
    const selected = decks.find(deck => deck.id === settings().starterDeckId)?.id ?? decks[0]?.id;
    const elements = Object.values(DEFAULT_SUITS).map(value => ({ id: value, name: value }));
    return {
      decks: decks.map(deck => ({ ...deck, selected: deck.id === selected })),
      activeGM: game.users.activeGM?.id === game.user.id,
      needsDeck, ready: Boolean(table) && players.every(({ assigned, stacks }) =>
        assigned && Object.values(stacks).every(Boolean)),
      players: players.map(({ user, actor, candidates, assignment, stacks, assigned }) => {
        const auto = characterOptions(actor, {});
        return {
          id: user.id, name: user.name, character: actor?.name, actorId: actor?.id,
          chooseCharacter: candidates.length > 1, characters: selectOptions(candidates, actor?.id),
          img: actor?.img || user.avatar || 'icons/svg/mystery-man.svg', assigned, deck: stacks.deck?.name,
          complete: assigned && actor && Object.values(stacks).every(Boolean),
          magic: assignment.magic, mulligan: assignment.mulligan, auto,
          rites: [
            option('', game.i18n.localize(auto.forbiddenRite ? 'FUACE.AutoYes' : 'FUACE.AutoNo'), String(assignment.forbiddenRite ?? '')),
            option('true', game.i18n.localize('FUACE.Yes'), String(assignment.forbiddenRite)),
            option('false', game.i18n.localize('FUACE.No'), String(assignment.forbiddenRite))
          ],
          suits: Object.entries(DEFAULT_SUITS).map(([suit, element]) => ({
            suit, elements: selectOptions(elements, assignment.suits?.[suit] ?? element)
          }))
        };
      })
    };
  }

  static async save(_event, form, formData) {
    const button = form.querySelector('button[type="submit"]');
    if (!game.user.isGM || button.disabled) return;
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      const fields = formData.object;
      const selections = new Map();
      for (const { user, actor, assigned } of setupState().players) {
        const get = key => fields[`${user.id}-${key}`];
        if (!assigned && !get('include')) continue;
        const suits = Object.fromEntries(Object.keys(DEFAULT_SUITS).map(suit => [suit, get(suit)]));
        const elements = Object.values(DEFAULT_SUITS);
        if (new Set(Object.values(suits)).size !== elements.length || Object.values(suits).some(element => !elements.includes(element))) {
          throw new Error(game.i18n.format('FUACE.SetupSuits', { player: user.name }));
        }
        const skill = (key, max) => get(key) == null || get(key) === '' ? null : integer(get(key), max);
        const actorId = get('actor');
        if (!actorId) throw new Error(game.i18n.format('FUACE.SetupChooseCharacterFor', { player: user.name }));
        selections.set(user.id, actorId === actor?.id ? { actorId, suits, magic: skill('magic', 3), mulligan: skill('mulligan', 2),
          forbiddenRite: get('forbiddenRite') ? get('forbiddenRite') === 'true' : null } : { actorId });
      }
      await provisionWorld({ deckId: fields.deck, selections });
      ui.notifications.info(game.i18n.localize('FUACE.SetupDone'));
      await this.close();
    } catch (error) {
      notify(error);
    } finally {
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  }
}
