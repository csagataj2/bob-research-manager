import {TEMPLATE_PATHS} from "./constants.mjs";
import {discoverBastionResearch} from "./discovery.mjs";
import {
  applyLegacyAllocations,
  normalizeState,
  readOverrides,
  readRawState,
  unresolvedLegacyTopics,
  writeState
} from "./state.mjs";

const {Application, HandlebarsApplicationMixin} = foundry.applications.api;

function errorMessage(error) {
  const key = {
    "invalid-amount": "BOB_RESEARCH.Review.Errors.InvalidAmount",
    "over-capacity": "BOB_RESEARCH.Review.Errors.OverCapacity",
    "over-legacy": "BOB_RESEARCH.Review.Errors.OverLegacy",
    "unknown-topic": "BOB_RESEARCH.Review.Errors.UnknownTopic",
    "unavailable": "BOB_RESEARCH.Review.Errors.Unavailable"
  }[error?.code];
  return game.i18n.localize(key ?? "BOB_RESEARCH.Notifications.ActionFailed");
}

/**
 * GM-only wizard that assigns preserved legacy RP to their sources.
 * The RP total is never changed; amounts move out of the unassigned pool.
 */
export class ResearchHistoryReviewApp extends HandlebarsApplicationMixin(Application) {
  static DEFAULT_OPTIONS = {
    id: "bob-research-manager-history-review",
    tag: "div",
    classes: ["bob-research-manager-review-app", "themed", "theme-light"],
    window: {
      title: "BOB_RESEARCH.Review.Title",
      icon: "fa-solid fa-clock-rotate-left",
      resizable: true,
      contentClasses: ["bob-research-manager-review"]
    },
    position: {width: 780, height: 680},
    actions: {
      next: ResearchHistoryReviewApp.#onNext,
      later: ResearchHistoryReviewApp.#onLater
    }
  };

  static PARTS = {
    form: {template: TEMPLATE_PATHS.historyReview}
  };

  /** @type {string[]|null} */
  #queue = null;

  #index = 0;

  #busy = false;

  /** @type {AbortController|null} */
  #inputAbort = null;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    if (!game.user?.isGM) {
      context.loadError = true;
      context.loadErrorText = game.i18n.localize("BOB_RESEARCH.Review.GmOnly");
      context.empty = true;
      return context;
    }

    let discovery;
    try {
      discovery = discoverBastionResearch(readOverrides());
    } catch(error) {
      console.error("bob-research-manager | Could not load research history review data", error);
      context.loadError = true;
      context.loadErrorText = game.i18n.localize("BOB_RESEARCH.Review.LoadFailed");
      context.empty = true;
      return context;
    }

    if (this.#queue === null) {
      this.#queue = unresolvedLegacyTopics(discovery, readRawState()).map(({topic}) => topic.id);
      this.#index = 0;
    }

    const state = normalizeState(discovery, readRawState());
    while (this.#index < this.#queue.length) {
      const topicId = this.#queue[this.#index];
      const hasLegacy = (state.topics[topicId]?.legacy ?? 0) > 0;
      if (discovery.topics.some((topic) => topic.id === topicId) && hasLegacy) break;
      this.#index += 1;
    }

    if (this.#index >= this.#queue.length) {
      context.empty = true;
      return context;
    }

    const topicId = this.#queue[this.#index];
    const topic = discovery.topics.find((entry) => entry.id === topicId);
    const topicState = state.topics[topicId];
    const sources = topic.sources.map((source) => {
      const current = topicState.sources[source.id] ?? 0;
      const capacity = Math.max(0, source.maxPoints - current);
      return {
        ...source,
        current,
        capacity,
        capacityLabel: game.i18n.format("BOB_RESEARCH.Review.Capacity", {capacity}),
        assignAriaLabel: game.i18n.format("BOB_RESEARCH.Review.AssignLabel", {
          source: source.label,
          capacity
        }),
        inputId: `brm-review-${topic.id}-${source.id}`
      };
    });
    const preservedTotal = sources.reduce((sum, source) => sum + source.current, 0) + topicState.legacy;
    const capacityTotal = sources.reduce((sum, source) => sum + source.capacity, 0);
    const remainingInQueue = unresolvedLegacyTopics(discovery, state);
    const totalPoints = remainingInQueue.reduce((sum, entry) => sum + entry.state.legacy, 0);
    const markers = topic.thresholds.map((value) => ({
      value,
      reached: value <= preservedTotal
    }));

    context.step = this.#index + 1;
    context.totalSteps = this.#queue.length;
    context.stepLabel = game.i18n.format("BOB_RESEARCH.Review.Step", {
      current: context.step,
      total: context.totalSteps
    });
    context.intro = game.i18n.format("BOB_RESEARCH.Review.Intro", {
      topics: remainingInQueue.length,
      points: totalPoints
    });
    context.isLast = !this.#queue
      .slice(this.#index + 1)
      .some((id) => (state.topics[id]?.legacy ?? 0) > 0);
    const capacityShortfall = Math.max(0, topicState.legacy - capacityTotal);
    if (capacityShortfall > 0) {
      context.capacityWarning = game.i18n.format("BOB_RESEARCH.Review.CapacityWarning", {
        legacy: topicState.legacy,
        capacity: capacityTotal
      });
    }
    context.topic = {
      id: topic.id,
      name: topic.name,
      pageLink: topic.pageLink,
      points: preservedTotal,
      legacy: topicState.legacy,
      sources,
      markers,
      capacityTotal,
      capacityShortfall
    };
    return context;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#inputAbort?.abort();
    this.#inputAbort = null;
    if (context.empty) return;

    const root = this.element?.querySelector(".brm-history-review");
    if (!root) return;
    this.#inputAbort = new AbortController();
    root.addEventListener("input", (event) => {
      if (!(event.target instanceof HTMLInputElement)) return;
      if (!event.target.matches("input[data-brm-allocation]")) return;
      this.#refreshAllocationSummary();
    }, {signal: this.#inputAbort.signal});
    this.#refreshAllocationSummary();
  }

  #refreshAllocationSummary() {
    const root = this.element?.querySelector(".brm-history-review");
    if (!root) return;
    const legacy = Number(root.dataset.brmLegacy) || 0;
    let assigned = 0;
    let invalid = false;

    for (const input of root.querySelectorAll("input[data-brm-allocation]")) {
      const raw = input.value.trim();
      const value = raw === "" ? 0 : Number(raw);
      const max = Number(input.max) || 0;
      const bad = !Number.isInteger(value) || value < 0 || value > max;
      input.classList.toggle("invalid", bad);
      input.setAttribute("aria-invalid", bad ? "true" : "false");
      if (bad) invalid = true;
      else assigned += value;
    }

    const remaining = legacy - assigned;
    const overLegacy = assigned > legacy;
    const remainingEl = root.querySelector("[data-brm-remaining]");
    if (remainingEl) remainingEl.textContent = String(remaining);
    const summary = root.querySelector(".brm-review-summary");
    summary?.classList.toggle("invalid", invalid || overLegacy);

    const errorEl = root.querySelector("[data-brm-allocation-error]");
    if (errorEl) {
      if (invalid) errorEl.textContent = game.i18n.localize("BOB_RESEARCH.Review.Errors.InvalidAmount");
      else if (overLegacy) errorEl.textContent = game.i18n.localize("BOB_RESEARCH.Review.Errors.OverLegacy");
      else errorEl.textContent = "";
    }

    for (const button of this.element.querySelectorAll(".brm-review-actions button[data-action]")) {
      if (button.dataset.action === "next") button.disabled = this.#busy || invalid || overLegacy;
      else button.disabled = this.#busy;
    }
  }

  #setBusy(busy) {
    this.#busy = busy;
    if (busy) {
      for (const button of this.element?.querySelectorAll(".brm-review-actions button[data-action]") ?? []) {
        button.disabled = true;
      }
      return;
    }
    if (this.element?.isConnected) this.#refreshAllocationSummary();
  }

  static async #onNext() {
    if (this.#busy) return;
    if (!game.user?.isGM) {
      ui.notifications.warn(game.i18n.localize("BOB_RESEARCH.Review.GmOnly"));
      return;
    }

    const root = this.element?.querySelector(".brm-history-review");
    if (!root) {
      await this.close();
      return;
    }
    const topicId = root.dataset.brmTopic;
    const allocations = {};
    let invalid = false;

    for (const input of root.querySelectorAll("input[data-brm-allocation]")) {
      const raw = input.value.trim();
      const value = raw === "" ? 0 : Number(raw);
      const max = Number(input.max) || 0;
      if (!Number.isInteger(value) || value < 0 || value > max) {
        invalid = true;
        break;
      }
      allocations[input.dataset.sourceId] = value;
    }
    if (invalid) {
      ui.notifications.error(game.i18n.localize("BOB_RESEARCH.Review.Errors.InvalidAmount"));
      return;
    }

    this.#setBusy(true);
    try {
      let discovery;
      let result;
      try {
        discovery = discoverBastionResearch(readOverrides());
        result = applyLegacyAllocations(discovery, readRawState(), topicId, allocations);
      } catch(error) {
        console.error("bob-research-manager | Could not assign research origins", error);
        ui.notifications.error(errorMessage(error));
        return;
      }

      if (result.allocated > 0) {
        try {
          await writeState(result.state);
        } catch(error) {
          console.error("bob-research-manager | Could not save research origin allocations", error);
          ui.notifications.error(game.i18n.localize("BOB_RESEARCH.Notifications.SaveFailed"));
          return;
        }
        Hooks.callAll("bobResearchManager.stateChanged", result.state);
      }

      if (!this.element?.isConnected) return;

      this.#index += 1;
      if (this.#index >= (this.#queue?.length ?? 0)) {
        await this.#finishReview(discovery);
        return;
      }
      await this.render();
    } finally {
      this.#setBusy(false);
    }
  }

  async #finishReview(discovery) {
    let pending = [];
    try {
      pending = unresolvedLegacyTopics(discovery, readRawState());
    } catch(error) {
      console.warn("bob-research-manager | Could not count remaining unassigned research RP", error);
    }

    if (pending.length) {
      const points = pending.reduce((sum, entry) => sum + entry.state.legacy, 0);
      ui.notifications.warn(game.i18n.format("BOB_RESEARCH.Review.RemainingNotice", {
        topics: pending.length,
        points
      }));
    } else {
      ui.notifications.info(game.i18n.localize("BOB_RESEARCH.Review.Complete"));
    }
    await this.close();
  }

  static async #onLater() {
    if (this.#busy) return;
    await this.close();
  }
}
