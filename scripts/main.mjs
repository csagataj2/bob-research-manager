import {
  BOB_MANAGER_ID,
  MODULE_ID,
  SETTING_KEYS,
  TEMPLATE_PATHS
} from "./constants.mjs";
import {discoverBastionResearch} from "./discovery.mjs";
import {ResearchHistoryReviewApp} from "./history-review-app.mjs";
import {sanitizeOverrides} from "./overrides.mjs";
import {ResearchOverridesApp} from "./settings-app.mjs";
import {
  buildViewModel,
  clampInt,
  eligibleBonusPools,
  legacyReviewSummary,
  migrateLegacyState,
  normalizeState,
  readOverrides,
  readRawState,
  topicFinalThreshold,
  writeState
} from "./state.mjs";

const {TextEditor} = foundry.applications.ux;

class ResearchManagerController {
  /** @type {WeakMap<Application, {abort: AbortController|null, baseHeight: number|null, renderToken: number}>} */
  #apps = new WeakMap();

  #warned = false;

  /**
   * Inject the enhanced Research panel after the Campaign Manager renders.
   * @param {Application} app
   */
  async attach(app) {
    if (app?.id !== BOB_MANAGER_ID || !app.element) return;
    const panel = this.#getResearchPanel(app.element);
    if (!panel) return;

    let entry = this.#apps.get(app);
    if (!entry) {
      entry = {abort: null, baseHeight: null, renderToken: 0};
      this.#apps.set(app, entry);
    }

    entry.abort?.abort();
    entry.abort = new AbortController();
    const {signal} = entry.abort;
    const root = app.element;

    if (!entry.baseHeight && !app.minimized) {
      const height = root.getBoundingClientRect().height;
      if (height > 0) entry.baseHeight = height;
    }

    root.addEventListener("click", (event) => this.#onClick(app, event), {capture: true, signal});
    root.addEventListener("change", (event) => this.#onChange(app, event), {capture: true, signal});
    root.addEventListener("keydown", (event) => this.#onKeydown(event), {capture: true, signal});

    await this.renderPanel(app);
    this.syncHeight(app);
  }

  /** Re-render the panel in an open Campaign Manager after settings change. */
  refreshOpenManager() {
    if (!game.user.isGM) return;
    const app = foundry.applications.instances.get(BOB_MANAGER_ID);
    if (!app?.rendered || !app.element?.isConnected) return;
    if (!this.#getResearchPanel(app.element)) return;
    if (!this.#apps.has(app)) {
      void this.attach(app);
      return;
    }
    void this.renderPanel(app).then(() => this.syncHeight(app));
  }

  /** @param {HTMLElement} root */
  #getResearchPanel(root) {
    return root.querySelector(".window-content .panel[data-tab='research']")
      ?? root.querySelector(".panel[data-tab='research']");
  }

  /** @param {Application} app */
  #getActiveTab(app) {
    const content = app.element?.querySelector(".window-content") ?? app.element;
    const direct = [...(content?.children ?? [])]
      .find((child) => child.matches(".panel.active[data-tab]"));
    if (direct) return direct.dataset.tab;
    return null;
  }

  /** Double the original Campaign Manager height only while Research is active. */
  syncHeight(app) {
    if (app?.id !== BOB_MANAGER_ID || !app.element?.isConnected || app.minimized) return;
    const entry = this.#apps.get(app);
    if (!entry) return;
    if (!entry.baseHeight) {
      const height = app.element.getBoundingClientRect().height;
      if (height > 0) entry.baseHeight = height;
    }
    if (!entry.baseHeight) return;

    const activeTab = this.#getActiveTab(app);
    const target = entry.baseHeight * (activeTab === "research" ? 2 : 1);
    const current = app.element.getBoundingClientRect().height;
    if (Math.abs(current - target) > 1) app.setPosition({height: target});
  }

  /** @param {Application} app */
  async renderPanel(app) {
    const panel = this.#getResearchPanel(app.element);
    if (!panel) return;
    const entry = this.#apps.get(app);
    if (!entry) return;
    const token = ++entry.renderToken;

    let discovery;
    try {
      discovery = discoverBastionResearch(readOverrides());
    } catch(error) {
      this.#warnFailure(error);
      return;
    }
    if (!discovery.topics.length || !discovery.topics.some((topic) => topic.sources.length)) {
      this.#warnFailure(new Error("No Bastion research topics or sources were discovered."));
      return;
    }

    const view = buildViewModel(discovery, readRawState());
    const review = legacyReviewSummary(discovery, view.state);
    let instructions;
    try {
      instructions = await TextEditor.implementation.enrichHTML(
        game.i18n.localize("BOB_RESEARCH.Instructions"),
        {async: true}
      );
    } catch(error) {
      console.warn(`${MODULE_ID} | Could not enrich instructions`, error);
      instructions = foundry.utils.escapeHTML(game.i18n.localize("BOB_RESEARCH.Instructions"));
    }
    if (token !== entry.renderToken || !app.element?.isConnected) return;

    let html;
    try {
      html = await foundry.applications.handlebars.renderTemplate(TEMPLATE_PATHS.panel, {
        instructions,
        topics: view.topics,
        review: {
          pending: review.pending,
          topics: review.topics,
          points: review.points,
          label: game.i18n.format("BOB_RESEARCH.Review.ToolbarButton", {points: review.points}),
          tooltip: game.i18n.format("BOB_RESEARCH.Review.ToolbarTooltip", {
            points: review.points,
            topics: review.topics
          })
        }
      });
    } catch(error) {
      this.#warnFailure(error);
      return;
    }
    if (token !== entry.renderToken || !app.element?.isConnected) return;

    const existingScroller = panel.querySelector(".brm-topics");
    const scrollTop = existingScroller?.scrollTop ?? 0;
    panel.innerHTML = html;
    const scroller = panel.querySelector(".brm-topics");
    if (scroller) scroller.scrollTop = scrollTop;
  }

  #warnFailure(error) {
    console.error(`${MODULE_ID} | Could not render the enhanced Research panel; keeping the original tab.`, error);
    if (this.#warned) return;
    this.#warned = true;
    ui.notifications.warn(game.i18n.localize("BOB_RESEARCH.Notifications.Fallback"));
  }

  /** @param {Application} app @param {PointerEvent} event */
  #onClick(app, event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const actionButton = target.closest("[data-brm-action]");
    if (actionButton) {
      event.preventDefault();
      event.stopPropagation();
      void this.#handleAction(app, actionButton);
      return;
    }

    if (target.closest("a[data-tab]")) {
      window.setTimeout(() => this.syncHeight(app), 0);
    }
  }

  /** @param {Application} app @param {Event} event */
  #onChange(app, event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const isSource = target.matches("input[data-brm-source-input]");
    const isBonus = target.matches("input[data-brm-bonus-input]");
    if (!isSource && !isBonus) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void (isBonus ? this.#handleBonusChange(target) : this.#handleSourceChange(target));
  }

  /** @param {KeyboardEvent} event */
  #onKeydown(event) {
    if (event.key !== "Enter") return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement)
      || !(target.matches("input[data-brm-source-input]") || target.matches("input[data-brm-bonus-input]"))) return;
    event.preventDefault();
    event.stopPropagation();
    target.blur();
  }

  /** @param {Application} app @param {HTMLElement} button */
  async #handleAction(app, button) {
    const action = button.dataset.brmAction;
    const topicId = button.closest("[data-brm-topic]")?.dataset.brmTopic;
    if (!action) return;

    if (action === "open-settings") {
      await new ResearchOverridesApp().render({force: true});
      return;
    }
    if (action === "open-history-review") {
      if (game.user.isGM) await new ResearchHistoryReviewApp().render({force: true});
      return;
    }
    if (!topicId) return;

    try {
      if (action === "toggle-discovered") {
        await this.#toggleDiscovered(topicId);
      } else if (action === "send-chat") {
        await this.#sendResultsToChat(topicId);
      }
    } catch(error) {
      console.error(`${MODULE_ID} | Research action failed`, action, error);
      ui.notifications.error(game.i18n.localize("BOB_RESEARCH.Notifications.ActionFailed"));
    } finally {
      this.refreshOpenManager();
    }
  }

  /** @param {HTMLInputElement} input */
  async #handleSourceChange(input) {
    const topicId = input.closest("[data-brm-topic]")?.dataset.brmTopic;
    const sourceId = input.dataset.brmSource;
    if (!topicId || !sourceId || sourceId === "__legacy__") return;

    try {
      const discovery = discoverBastionResearch(readOverrides());
      const topic = discovery.topics.find((entry) => entry.id === topicId);
      if (!topic) return;
      const state = normalizeState(discovery, readRawState());
      state.migrated = true;
      const topicState = state.topics[topicId];
      if (!topicState?.discovered) {
        input.value = "0";
        return;
      }

      let value;
      const source = topic.sources.find((entry) => entry.id === sourceId);
      if (!source) return;
      value = clampInt(input.value, 0, source.maxPoints);
      topicState.sources[sourceId] = value;
      input.value = String(value);

      const nextState = normalizeState(discovery, state);
      nextState.migrated = true;
      await writeState(nextState);
      this.refreshOpenManager();
    } catch(error) {
      console.error(`${MODULE_ID} | Could not save research points`, error);
      ui.notifications.error(game.i18n.localize("BOB_RESEARCH.Notifications.SaveFailed"));
    }
  }

  /** @param {HTMLInputElement} input */
  async #handleBonusChange(input) {
    const topicId = input.closest("[data-brm-topic]")?.dataset.brmTopic;
    const poolId = input.dataset.brmBonus;
    if (!topicId || !poolId) return;

    try {
      const discovery = discoverBastionResearch(readOverrides());
      const topic = discovery.topics.find((entry) => entry.id === topicId);
      if (!topic) return;
      const state = normalizeState(discovery, readRawState());
      state.migrated = true;
      const topicState = state.topics[topicId];
      if (!topicState?.discovered) {
        input.value = "0";
        return;
      }

      const eligiblePools = eligibleBonusPools(topic, discovery.bonusPools ?? []);
      if (!eligiblePools.some((pool) => pool.id === poolId)) return;
      const regularTotal = Object.values(topicState.sources).reduce((sum, value) => sum + value, 0);
      const otherBonus = eligiblePools.reduce((sum, pool) => (
        pool.id === poolId ? sum : sum + (topicState.bonus[pool.id] ?? 0)
      ), 0);
      const capacity = Math.max(0, topicFinalThreshold(topic) - regularTotal - topicState.legacy - otherBonus);
      const value = clampInt(input.value, 0, capacity);
      topicState.bonus[poolId] = value;

      const nextState = normalizeState(discovery, state);
      nextState.migrated = true;
      input.value = String(nextState.topics[topicId]?.bonus?.[poolId] ?? 0);
      await writeState(nextState);
      this.refreshOpenManager();
    } catch(error) {
      console.error(`${MODULE_ID} | Could not save bonus research points`, error);
      ui.notifications.error(game.i18n.localize("BOB_RESEARCH.Notifications.SaveFailed"));
    }
  }

  /** @param {string} topicId */
  async #toggleDiscovered(topicId) {
    const discovery = discoverBastionResearch(readOverrides());
    const topic = discovery.topics.find((entry) => entry.id === topicId);
    if (!topic || topic.prediscovered) return;

    const state = normalizeState(discovery, readRawState());
    state.migrated = true;
    const topicState = state.topics[topicId];
    if (!topicState) return;
    topicState.discovered = !topicState.discovered;
    if (!topicState.discovered) {
      for (const source of topic.sources) topicState.sources[source.id] = 0;
      topicState.bonus = {};
      for (const pool of eligibleBonusPools(topic, discovery.bonusPools ?? [])) topicState.bonus[pool.id] = 0;
      topicState.legacy = 0;
    }
    await writeState(state);
  }

  /** @param {string} topicId */
  async #sendResultsToChat(topicId) {
    const discovery = discoverBastionResearch(readOverrides());
    const topic = discovery.topics.find((entry) => entry.id === topicId);
    if (!topic?.page) {
      ui.notifications.warn(game.i18n.localize("BOB_RESEARCH.Notifications.NoResults"));
      return;
    }

    const view = buildViewModel(discovery, readRawState());
    const topicView = view.topics.find((entry) => entry.id === topicId);
    const thresholds = new Set(topicView?.markers.filter((marker) => marker.reached).map((marker) => marker.value) ?? []);
    if (!thresholds.size) return;

    const template = document.createElement("template");
    template.innerHTML = topic.page.text?.content ?? "";
    const paragraphs = [...template.content.querySelectorAll("p[data-threshold]")]
      .filter((paragraph) => thresholds.has(Number(paragraph.dataset.threshold)));
    if (!paragraphs.length) {
      ui.notifications.warn(game.i18n.localize("BOB_RESEARCH.Notifications.NoResults"));
      return;
    }

    const list = document.createElement("ol");
    list.className = "brm-result-list";
    for (const paragraph of paragraphs) {
      const item = document.createElement("li");
      const clone = paragraph.cloneNode(true);
      delete clone.dataset.threshold;
      const strong = clone.querySelector("strong");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "brm-result-toggle";
      button.dataset.brmChatToggle = "";
      button.setAttribute("aria-expanded", "false");
      const icon = document.createElement("i");
      icon.className = "fa-solid fa-caret-right";
      icon.inert = true;
      button.append(icon);
      if (strong) {
        button.append(document.createTextNode(strong.textContent ?? ""));
        strong.remove();
      }
      item.append(button, clone);
      list.append(item);
    }

    const content = `<h2>${this.#escapeHTML(topic.page.name)}</h2>\n${list.outerHTML}`;
    const flags = {[MODULE_ID]: {researchResults: true}};
    await ChatMessage.implementation.create({
      speaker: {user: game.user.id},
      content,
      flags
    });
  }

  #escapeHTML(value) {
    const element = document.createElement("div");
    element.textContent = String(value ?? "");
    return element.innerHTML;
  }
}

const controller = new ResearchManagerController();

function registerHooks() {
  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING_KEYS.state, {
      name: "BOB_RESEARCH.Settings.StateName",
      scope: "world",
      config: false,
      type: Object,
      default: {version: 1, migrated: false, topics: {}},
      onChange: () => controller.refreshOpenManager()
    });

    game.settings.register(MODULE_ID, SETTING_KEYS.overrides, {
      name: "BOB_RESEARCH.Settings.OverridesName",
      hint: "BOB_RESEARCH.Settings.OverridesHint",
      scope: "world",
      config: false,
      type: Object,
      default: {version: 1, topics: {}},
      onChange: () => controller.refreshOpenManager()
    });

    game.settings.registerMenu(MODULE_ID, "overrides", {
      name: "BOB_RESEARCH.Settings.MenuName",
      label: "BOB_RESEARCH.Settings.MenuLabel",
      hint: "BOB_RESEARCH.Settings.MenuHint",
      icon: "fa-solid fa-sliders",
      type: ResearchOverridesApp,
      restricted: true
    });

    const module = game.modules.get(MODULE_ID);
    if (module) module.api = api;
  });

  Hooks.once("ready", async () => {
    try {
      await foundry.applications.handlebars.loadTemplates([
        TEMPLATE_PATHS.panel,
        TEMPLATE_PATHS.settings,
        TEMPLATE_PATHS.historyReview
      ]);
    } catch(error) {
      console.error(`${MODULE_ID} | Could not load templates`, error);
    }

    let discovery = null;
    if (game.user.isGM) {
      try {
        discovery = discoverBastionResearch(readOverrides());
        if (discovery.topics.length) await migrateLegacyState(discovery);
      } catch(error) {
        console.error(`${MODULE_ID} | Could not migrate legacy research progress`, error);
      }
    }

    if (game.user.isActiveGM) {
      try {
        discovery ??= discoverBastionResearch(readOverrides());
        if (legacyReviewSummary(discovery, readRawState()).pending) {
          await new ResearchHistoryReviewApp().render({force: true});
        }
      } catch(error) {
        console.error(`${MODULE_ID} | Could not open the research origin review`, error);
      }
    }

    controller.refreshOpenManager();
  });

  Hooks.on("bobResearchManager.stateChanged", () => controller.refreshOpenManager());

  const onApplicationRender = (app) => {
    if (app?.id === BOB_MANAGER_ID) void controller.attach(app);
  };
  Hooks.on("renderApplicationV2", onApplicationRender);
  Hooks.on("renderApplication", onApplicationRender);

  Hooks.on("renderChatMessageHTML", (message, element) => {
    if (!message.flags?.[MODULE_ID]?.researchResults) return;
    element.classList.add("bob-research-manager-chat");
    if (element.dataset.brmChatBound) return;
    element.dataset.brmChatBound = "true";
    element.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("[data-brm-chat-toggle]") : null;
      if (!button || !element.contains(button)) return;
      const item = button.closest("li");
      if (!item) return;
      const expanded = item.classList.toggle("expanded");
      button.setAttribute("aria-expanded", String(expanded));
    });
  });
}

registerHooks();

const api = {
  openSettings: () => new ResearchOverridesApp().render({force: true}),
  openHistoryReview: () => {
    if (!game.user.isGM) {
      ui.notifications.warn(game.i18n.localize("BOB_RESEARCH.Review.GmOnly"));
      return null;
    }
    return new ResearchHistoryReviewApp().render({force: true});
  },
  refresh: () => controller.refreshOpenManager(),
  discover: () => discoverBastionResearch(readOverrides()),
  getState: () => readRawState(),
  getOverrides: () => readOverrides(),
  getLegacyReview: () => legacyReviewSummary(discoverBastionResearch(readOverrides()), readRawState()),
  setOverrides: async (value) => {
    const sanitized = sanitizeOverrides(value);
    await game.settings.set(MODULE_ID, SETTING_KEYS.overrides, sanitized);
    return sanitized;
  },
  buildView: () => buildViewModel(discoverBastionResearch(readOverrides()), readRawState())
};

globalThis.bobResearchManager = api;
