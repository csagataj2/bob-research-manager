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

/** Highest reward threshold for a topic, falling back to its source total. */
export function topicFinalThreshold(topic) {
  const thresholds = Array.isArray(topic?.thresholds)
    ? topic.thresholds.map(Number).filter(Number.isInteger)
    : [];
  if (thresholds.length) return Math.max(...thresholds);
  return Number.isFinite(Number(topic?.sourceMax)) ? Math.max(0, Number(topic.sourceMax)) : 0;
}

/** Bonus pools that apply to a topic (excluded topics are skipped). */
export function eligibleBonusPools(topic, bonusPools = []) {
  const topicId = topic?.id;
  return (Array.isArray(bonusPools) ? bonusPools : [])
    .filter((pool) => pool && !(pool.excludedTopicIds ?? []).includes(topicId));
}

/** @param {{skill?: string, dc?: number}[]} checks */
function formatCheckList(checks) {
  const seen = new Set();
  const parts = [];
  for (const check of checks ?? []) {
    const dc = Number(check?.dc);
    if (!Number.isFinite(dc)) continue;
    const skill = String(check?.skill ?? "").trim();
    const text = `DC ${dc}${skill ? ` ${skill}` : ""}`;
    if (seen.has(text)) continue;
    seen.add(text);
    parts.push(text);
  }
  return parts.join(", ");
}

/** Build a tooltip from extracted source-rule metadata without copying journal prose. */
function sourceTooltip(source) {
  const parts = [];
  if (Number(source.sharedTopicCount) > 1) {
    parts.push(game.i18n.format("BOB_RESEARCH.Tooltips.SharedPool", {
      points: source.maxPoints,
      topics: source.sharedTopicCount
    }));
  }
  if (Array.isArray(source.nightmares) && source.nightmares.length) {
    const entries = source.nightmares.map((nightmare) => {
      const checks = formatCheckList(nightmare.checks);
      const chapter = nightmare.chapter || nightmare.pageName || "";
      if (Number.isFinite(Number(nightmare.resistDc))) {
        return game.i18n.format("BOB_RESEARCH.Tooltips.NightmareEntryResist", {
          chapter,
          checks,
          resist: nightmare.resistDc
        });
      }
      return game.i18n.format("BOB_RESEARCH.Tooltips.NightmareEntry", {chapter, checks});
    }).join("; ");
    parts.push(game.i18n.format("BOB_RESEARCH.Tooltips.NightmareEntries", {entries}));
  }
  return parts.join(" ");
}

/** Build a tooltip for a bonus research pool from extracted facts. */
function bonusTooltip(pool, topicsById) {
  const parts = [];
  if (Number.isInteger(pool.maxPerDay)) {
    parts.push(game.i18n.format("BOB_RESEARCH.Bonus.Daily", {points: pool.maxPerDay}));
  }
  if (Number.isInteger(pool.rpPerCheck)) {
    parts.push(game.i18n.format("BOB_RESEARCH.Bonus.PerCheck", {points: pool.rpPerCheck}));
  }
  const checks = formatCheckList(pool.checks);
  if (checks) parts.push(game.i18n.format("BOB_RESEARCH.Tooltips.Checks", {checks}));
  if (Number.isInteger(pool.hoursPerCheck) && pool.hoursPerCheck > 0) {
    parts.push(pool.hoursPerCheck === 1
      ? game.i18n.localize("BOB_RESEARCH.Bonus.HourOne")
      : game.i18n.format("BOB_RESEARCH.Bonus.HoursMany", {hours: pool.hoursPerCheck}));
  }
  if (pool.risk) parts.push(game.i18n.localize("BOB_RESEARCH.Bonus.Risk"));
  const excluded = (pool.excludedTopicIds ?? [])
    .map((topicId) => topicsById.get(topicId)?.name ?? topicId)
    .filter(Boolean);
  if (excluded.length) {
    parts.push(game.i18n.format("BOB_RESEARCH.Tooltips.CannotResearch", {topics: excluded.join(", ")}));
  }
  return parts.join(" ");
}

/**
 * Normalize progress against the currently discovered sources and caps.
 * @param {object} discovery
 * @param {object} [rawState]
 */
export function normalizeState(discovery, rawState = readRawState()) {
  const bonusPools = Array.isArray(discovery.bonusPools) ? discovery.bonusPools : [];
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

    const bonusState = rawTopic.bonus && typeof rawTopic.bonus === "object" ? rawTopic.bonus : {};
    const bonus = {};
    let remainingBonus = 0;
    if (discovered) {
      const regularTotal = Object.values(sources).reduce((sum, value) => sum + value, 0);
      remainingBonus = Math.max(0, topicFinalThreshold(topic) - regularTotal - legacy);
    }
    for (const pool of eligibleBonusPools(topic, bonusPools)) {
      const value = Math.min(
        clampInt(bonusState[pool.id] ?? 0, 0, Number.MAX_SAFE_INTEGER),
        remainingBonus
      );
      bonus[pool.id] = value;
      remainingBonus -= value;
    }

    normalized.topics[topic.id] = {discovered, sources, bonus, legacy};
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
    const bonus = {};
    for (const pool of eligibleBonusPools(topic, discovery.bonusPools)) bonus[pool.id] = 0;
    next.topics[topic.id] = {discovered, sources, bonus, legacy};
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

  const sourceTotal = Object.values(topicState.sources).reduce((sum, value) => sum + value, 0);
  const bonusTotal = Object.values(topicState.bonus ?? {}).reduce((sum, value) => sum + value, 0);
  const total = sourceTotal + bonusTotal + topicState.legacy;
  return {state, allocated: assigned, remaining: topicState.legacy, total};
}

/**
 * Build clamped view data for the Research panel.
 * @param {object} discovery
 * @param {object} rawState
 */
export function buildViewModel(discovery, rawState) {
  const state = normalizeState(discovery, rawState);
  const bonusPools = Array.isArray(discovery.bonusPools) ? discovery.bonusPools : [];
  const topicsById = new Map(discovery.topics.map((topic) => [topic.id, topic]));

  const topics = discovery.topics.map((topic) => {
    const topicState = state.topics[topic.id];
    const discovered = topicState.discovered;
    const finalThreshold = topicFinalThreshold(topic);
    const sourcePossible = topic.sourceMax;

    const rows = topic.sources.map((source) => ({
      ...source,
      id: source.id,
      key: source.id,
      value: topicState.sources[source.id] ?? 0,
      inputId: `brm-${topic.id}-${source.id}`,
      disabled: !discovered,
      legacy: false,
      tooltip: sourceTooltip(source)
    }));
    const regularTotal = rows.reduce((sum, row) => sum + row.value, 0);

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

    const eligiblePools = eligibleBonusPools(topic, bonusPools);
    const poolValues = topicState.bonus ?? {};
    const allowedBonusTotal = discovered
      ? Math.max(0, finalThreshold - (regularTotal + legacy))
      : 0;
    const bonusTotal = eligiblePools.reduce((sum, pool) => sum + (poolValues[pool.id] ?? 0), 0);
    const remainingBonus = Math.max(0, allowedBonusTotal - bonusTotal);
    const bonusRows = eligiblePools.map((pool) => {
      const value = poolValues[pool.id] ?? 0;
      const maxInput = discovered ? value + remainingBonus : 0;
      return {
        ...pool,
        key: pool.id,
        inputId: `brm-bonus-${topic.id}-${String(pool.id).replace(/[^a-zA-Z0-9_-]/g, "-")}`,
        value,
        maxInput,
        limitLabel: game.i18n.format("BOB_RESEARCH.Bonus.Limit", {max: maxInput}),
        assignAriaLabel: game.i18n.format("BOB_RESEARCH.Bonus.AssignLabel", {
          source: pool.label,
          max: maxInput
        }),
        disabled: !discovered || (maxInput <= 0 && value === 0),
        tooltip: bonusTooltip(pool, topicsById)
      };
    });

    const total = discovered ? regularTotal + bonusTotal + legacy : 0;
    const aboveThreshold = Math.max(0, total - finalThreshold);
    const markers = topic.thresholds.map((value) => ({
      value,
      reached: discovered && value <= total
    }));
    const hints = (topic.hints ?? []).map((hint) => ({
      ...hint,
      reached: discovered && hint.threshold <= total,
      tooltip: game.i18n.format("BOB_RESEARCH.WorldHints.Tooltip", {
        threshold: hint.threshold,
        page: hint.pageName
      })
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
      maxPoints: finalThreshold,
      finalThreshold,
      sourcePossible,
      aboveThreshold,
      markers,
      hints,
      hasResults,
      totalTooltip: game.i18n.format("BOB_RESEARCH.Topic.TotalTooltip", {threshold: finalThreshold}),
      possibleTooltip: game.i18n.localize("BOB_RESEARCH.Topic.PossibleTooltip"),
      surplusTooltip: aboveThreshold
        ? game.i18n.format("BOB_RESEARCH.Topic.SurplusTooltip", {
          points: aboveThreshold,
          threshold: finalThreshold
        })
        : "",
      bonus: {
        available: eligiblePools.length > 0,
        pools: bonusRows,
        total: bonusTotal,
        remaining: remainingBonus,
        expanded: eligiblePools.length > 0
          && (bonusTotal > 0 || sourcePossible < finalThreshold)
      },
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
