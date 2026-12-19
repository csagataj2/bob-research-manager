import {BOB_MODULE_ID, DEFAULT_SETTINGS_STATE, MODULE_ID, SETTING_KEYS} from "./constants.mjs";

/** @param {unknown} value @param {number} min @param {number} max */
export function clampInt(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export function readRawState() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, SETTING_KEYS.state) ?? DEFAULT_SETTINGS_STATE);
}

export function readOverrides() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, SETTING_KEYS.overrides) ?? {version: 1, topics: {}});
}

/**
 * Normalize progress against the currently discovered sources and caps.
 * @param {object} discovery
 * @param {object} [rawState]
 */
export function normalizeState(discovery, rawState = readRawState()) {
  const normalized = {
    version: 1,
    migrated: Boolean(rawState?.migrated),
    topics: {}
  };

  for (const topic of discovery.topics) {
    const rawTopic = rawState?.topics?.[topic.id] ?? {};
    const discovered = typeof rawTopic.discovered === "boolean"
      ? rawTopic.discovered
      : Boolean(topic.discoveredDefault);
    const sourceState = rawTopic.sources && typeof rawTopic.sources === "object" ? rawTopic.sources : {};
    const sources = {};

    for (const source of topic.sources) {
      const value = discovered ? clampInt(sourceState[source.id] ?? 0, 0, source.maxPoints) : 0;
      sources[source.id] = value;
    }

    const rawLegacy = discovered ? clampInt(rawTopic.legacy ?? 0, 0, Number.MAX_SAFE_INTEGER) : 0;
    const legacyMax = Math.max(topic.sourceMax, rawLegacy);
    const legacy = clampInt(rawLegacy, 0, legacyMax);
    normalized.topics[topic.id] = {discovered, sources, legacy};
  }

  return normalized;
}

/** @param {object|null} state */
export async function writeState(state) {
  await game.settings.set(MODULE_ID, SETTING_KEYS.state, state);
}

/**
 * Preserve research progress from the original Bastion Campaign Manager once.
 * Source-level data from modified Bastion settings is aggregated into a legacy row.
 * @param {object} discovery
 */
export async function migrateLegacyState(discovery) {
  const current = readRawState();
  if (current?.migrated) return current;

  const campaign = game.settings.get(BOB_MODULE_ID, "campaign");
  const next = {
    version: 1,
    migrated: true,
    topics: {}
  };

  for (const topic of discovery.topics) {
    const oldTopic = campaign?.research?.[topic.id] ?? {};
    const discovered = typeof oldTopic.discovered === "boolean"
      ? oldTopic.discovered
      : Boolean(topic.discoveredDefault);

    let legacy = 0;
    if (discovered) {
      const oldSources = typeof oldTopic.sources?.toObject === "function"
        ? oldTopic.sources.toObject()
        : oldTopic.sources;
      if (oldSources && typeof oldSources === "object" && Object.keys(oldSources).length) {
        legacy = Object.values(oldSources).reduce((total, value) => {
          const number = Number(value);
          return total + (Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : 0);
        }, 0);
      }
      const points = Number(oldTopic.points);
      if (Number.isFinite(points)) legacy = Math.max(legacy, Math.max(0, Math.trunc(points)));
    }

    const sources = {};
    for (const source of topic.sources) sources[source.id] = 0;
    next.topics[topic.id] = {discovered, sources, legacy};
  }

  await writeState(next);
  return next;
}

/**
 * Summarize how many topics still contain unresolved legacy RP.
 * @param {object} discovery
 * @param {object} [rawState]
 */
export function legacyReviewSummary(discovery, rawState = readRawState()) {
  const state = normalizeState(discovery, rawState);
  let topics = 0;
  let points = 0;
  for (const topic of discovery.topics) {
    const legacy = state.topics[topic.id]?.legacy ?? 0;
    if (legacy <= 0) continue;
    topics += 1;
    points += legacy;
  }
  return {topics, points, pending: topics > 0};
}

/**
 * Return topics that still have unassigned legacy RP, with their normalized state.
 * @param {object} discovery
 * @param {object} [rawState]
 */
export function unresolvedLegacyTopics(discovery, rawState = readRawState()) {
  const state = normalizeState(discovery, rawState);
  return discovery.topics
    .filter((topic) => (state.topics[topic.id]?.legacy ?? 0) > 0)
    .map((topic) => ({topic, state: state.topics[topic.id]}));
}

function allocationError(code, details = {}) {
  const error = new Error(code);
  error.code = code;
  Object.assign(error, details);
  return error;
}

/**
 * Move points from a topic's unassigned legacy pool into its source rows.
 * The total points for the topic remain unchanged.
 * @param {object} discovery
 * @param {object} rawState
 * @param {string} topicId
 * @param {Record<string, number>} allocations Source id to amount to assign.
 */
export function applyLegacyAllocations(discovery, rawState, topicId, allocations = {}) {
  const state = normalizeState(discovery, rawState);
  const topic = discovery.topics.find((entry) => entry.id === topicId);
  const topicState = state.topics[topicId];
  if (!topic || !topicState) throw allocationError("unknown-topic");
  if (!topicState.discovered) throw allocationError("unavailable");

  let assigned = 0;
  const amounts = [];
  for (const source of topic.sources) {
    const raw = allocations?.[source.id] ?? 0;
    const amount = typeof raw === "number"
      ? raw
      : (typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN);
    if (!Number.isInteger(amount) || amount < 0) {
      throw allocationError("invalid-amount", {sourceId: source.id});
    }
    const current = topicState.sources[source.id] ?? 0;
    const capacity = Math.max(0, source.maxPoints - current);
    if (amount > capacity) {
      throw allocationError("over-capacity", {sourceId: source.id, capacity});
    }
    if (amount > 0) amounts.push([source.id, amount]);
    assigned += amount;
  }

  if (assigned > topicState.legacy) throw allocationError("over-legacy", {remaining: topicState.legacy});

  for (const [sourceId, amount] of amounts) {
    topicState.sources[sourceId] = (topicState.sources[sourceId] ?? 0) + amount;
  }
  topicState.legacy -= assigned;
  state.migrated = true;

  const total = Object.values(topicState.sources).reduce((sum, value) => sum + value, 0) + topicState.legacy;
  return {state, allocated: assigned, remaining: topicState.legacy, total};
}

/**
 * Build clamped view data for the Research panel.
 * @param {object} discovery
 * @param {object} rawState
 */
export function buildViewModel(discovery, rawState) {
  const state = normalizeState(discovery, rawState);
  const topics = discovery.topics.map((topic) => {
    const topicState = state.topics[topic.id];
    const discovered = topicState.discovered;

    const rows = topic.sources.map((source) => ({
      ...source,
      id: source.id,
      key: source.id,
      value: topicState.sources[source.id] ?? 0,
      inputId: `brm-${topic.id}-${source.id}`,
      disabled: !discovered,
      legacy: false
    }));

    let legacy = topicState.legacy;
    if (legacy > 0) {
      rows.push({
        id: "__legacy__",
        key: "__legacy__",
        label: game.i18n.localize("BOB_RESEARCH.Legacy.Label"),
        where: "",
        locationLink: "",
        value: legacy,
        maxPoints: legacyMax(topic.sourceMax, legacy),
        inputId: `brm-${topic.id}-__legacy__`,
        disabled: !discovered,
        legacy: true,
        tooltip: game.i18n.localize("BOB_RESEARCH.Legacy.Hint")
      });
    }

    const total = discovered
      ? rows.reduce((sum, row) => sum + row.value, 0)
      : 0;
    const maxPoints = Math.max(topic.sourceMax, total);
    const markers = topic.thresholds.map((value) => ({
      value,
      reached: discovered && value <= total
    }));
    const hasResults = discovered && topic.thresholds.some((value) => value <= total);

    return {
      id: topic.id,
      name: topic.name,
      pageLink: topic.pageLink,
      thresholds: topic.thresholds,
      prediscovered: topic.prediscovered,
      discovered,
      sources: rows,
      points: total,
      maxPoints,
      markers,
      hasResults,
      statusLabel: game.i18n.localize(
        topic.prediscovered
          ? "BOB_RESEARCH.Topic.Prediscovered"
          : (discovered ? "BOB_RESEARCH.Topic.Discovered" : "BOB_RESEARCH.Topic.Undiscovered")
      )
    };
  });

  return {state, topics};
}

function legacyMax(sourceMax, legacy) {
  return Math.max(sourceMax, legacy);
}
