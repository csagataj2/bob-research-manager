import {MODULE_ID, SETTING_KEYS, TEMPLATE_PATHS} from "./constants.mjs";
import {sanitizeOverrides} from "./overrides.mjs";
import {readOverrides} from "./state.mjs";

const {Application, HandlebarsApplicationMixin} = foundry.applications.api;

/**
 * GM-facing JSON editor for per-world research source overrides.
 */
export class ResearchOverridesApp extends HandlebarsApplicationMixin(Application) {
  static DEFAULT_OPTIONS = {
    id: "bob-research-manager-settings",
    tag: "div",
    classes: ["bob-research-manager-settings-app", "themed", "theme-light"],
    window: {
      title: "BOB_RESEARCH.Settings.Title",
      icon: "fa-solid fa-sliders",
      resizable: true,
      contentClasses: ["bob-research-manager-settings"]
    },
    position: {width: 680, height: 620},
    actions: {
      save: ResearchOverridesApp.#onSave,
      reset: ResearchOverridesApp.#onReset
    }
  };

  static PARTS = {
    form: {template: TEMPLATE_PATHS.settings}
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const overrides = readOverrides();
    context.overridesJson = JSON.stringify(overrides, null, 2);
    return context;
  }

  get #textarea() {
    return this.element?.querySelector("textarea[name='overridesJson']");
  }

  static async #onSave() {
    const textarea = this.#textarea;
    if (!textarea) return;
    let parsed;
    try {
      parsed = JSON.parse(textarea.value || "{}");
    } catch(error) {
      ui.notifications.error(game.i18n.format("BOB_RESEARCH.Errors.InvalidJSON", {message: error.message}));
      return;
    }

    let sanitized;
    try {
      sanitized = sanitizeOverrides(parsed);
    } catch(error) {
      ui.notifications.error(error.message);
      return;
    }

    await game.settings.set(MODULE_ID, SETTING_KEYS.overrides, sanitized);
    textarea.value = JSON.stringify(sanitized, null, 2);
    ui.notifications.info(game.i18n.localize("BOB_RESEARCH.Notifications.OverridesSaved"));
    await this.close();
  }

  static async #onReset() {
    const empty = {version: 1, topics: {}};
    await game.settings.set(MODULE_ID, SETTING_KEYS.overrides, empty);
    const textarea = this.#textarea;
    if (textarea) textarea.value = JSON.stringify(empty, null, 2);
    ui.notifications.info(game.i18n.localize("BOB_RESEARCH.Notifications.OverridesReset"));
  }
}
