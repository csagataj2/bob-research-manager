import {DEFAULT_OVERRIDES} from "./constants.mjs";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function invalid(key) {
  throw new Error(game.i18n.localize(key));
}

function checkOptionalString(object, key, messageKey, maxLength = 500) {
  if (!(key in object)) return;
  if (typeof object[key] !== "string" || object[key].length > maxLength) invalid(messageKey);
}

function checkOptionalPointValue(object, key) {
  if (!(key in object)) return;
  const value = object[key];
  if (!Number.isInteger(value) || value < 0 || value > 9999) {
    invalid("BOB_RESEARCH.Errors.OverridesBonusNumber");
  }
}

/**
 * Validate and strip an overrides JSON object down to supported fields.
 * @param {unknown} value
 */
export function sanitizeOverrides(value) {
  if (value === null || value === undefined) return foundry.utils.deepClone(DEFAULT_OVERRIDES);
  if (!isPlainObject(value)) invalid("BOB_RESEARCH.Errors.OverridesObject");

  const inputTopics = value.topics ?? {};
  if (!isPlainObject(inputTopics)) invalid("BOB_RESEARCH.Errors.OverridesTopics");

  const topics = {};
  for (const [topicId, topicValue] of Object.entries(inputTopics)) {
    if (!topicId || topicId.length > 200) invalid("BOB_RESEARCH.Errors.OverridesTopics");
    if (!isPlainObject(topicValue)) invalid("BOB_RESEARCH.Errors.OverridesTopic");
    const inputSources = topicValue.sources ?? {};
    if (!isPlainObject(inputSources)) invalid("BOB_RESEARCH.Errors.OverridesSources");

    const sources = {};
    for (const [sourceId, sourceValue] of Object.entries(inputSources)) {
      if (!sourceId || sourceId.length > 200) invalid("BOB_RESEARCH.Errors.OverridesSources");
      if (!isPlainObject(sourceValue)) invalid("BOB_RESEARCH.Errors.OverridesSource");

      const clean = {};
      checkOptionalString(sourceValue, "label", "BOB_RESEARCH.Errors.OverridesLabel");
      checkOptionalString(sourceValue, "where", "BOB_RESEARCH.Errors.OverridesWhere");
      checkOptionalString(sourceValue, "pageUuid", "BOB_RESEARCH.Errors.OverridesPage", 1000);
      checkOptionalString(sourceValue, "hash", "BOB_RESEARCH.Errors.OverridesHash", 200);
      if ("label" in sourceValue) clean.label = sourceValue.label;
      if ("where" in sourceValue) clean.where = sourceValue.where;
      if ("pageUuid" in sourceValue) clean.pageUuid = sourceValue.pageUuid;
      if ("hash" in sourceValue) clean.hash = sourceValue.hash;

      if ("maxPoints" in sourceValue) {
        const maxPoints = sourceValue.maxPoints;
        if (!Number.isInteger(maxPoints) || maxPoints < 0 || maxPoints > 9999) {
          invalid("BOB_RESEARCH.Errors.OverridesMaxPoints");
        }
        clean.maxPoints = maxPoints;
      }
      if (Object.keys(clean).length) sources[sourceId] = clean;
    }
    if (Object.keys(sources).length) topics[topicId] = {sources};
  }

  const inputBonusPools = value.bonusPools ?? {};
  if (!isPlainObject(inputBonusPools)) invalid("BOB_RESEARCH.Errors.OverridesBonusPools");
  const bonusPools = {};
  for (const [poolId, poolValue] of Object.entries(inputBonusPools)) {
    if (!poolId || poolId.length > 200) invalid("BOB_RESEARCH.Errors.OverridesBonusPools");
    if (!isPlainObject(poolValue)) invalid("BOB_RESEARCH.Errors.OverridesBonusPool");

    const clean = {};
    checkOptionalString(poolValue, "label", "BOB_RESEARCH.Errors.OverridesLabel");
    checkOptionalString(poolValue, "where", "BOB_RESEARCH.Errors.OverridesWhere");
    checkOptionalString(poolValue, "pageUuid", "BOB_RESEARCH.Errors.OverridesPage", 1000);
    checkOptionalString(poolValue, "hash", "BOB_RESEARCH.Errors.OverridesHash", 200);
    checkOptionalPointValue(poolValue, "maxPerDay");
    checkOptionalPointValue(poolValue, "rpPerCheck");
    if ("label" in poolValue) clean.label = poolValue.label;
    if ("where" in poolValue) clean.where = poolValue.where;
    if ("pageUuid" in poolValue) clean.pageUuid = poolValue.pageUuid;
    if ("hash" in poolValue) clean.hash = poolValue.hash;
    if ("maxPerDay" in poolValue) clean.maxPerDay = poolValue.maxPerDay;
    if ("rpPerCheck" in poolValue) clean.rpPerCheck = poolValue.rpPerCheck;

    if ("excludeTopics" in poolValue) {
      const exclusions = poolValue.excludeTopics;
      if (!Array.isArray(exclusions) || exclusions.length > 200
        || exclusions.some((item) => typeof item !== "string" || !item || item.length > 200)) {
        invalid("BOB_RESEARCH.Errors.OverridesExclusions");
      }
      clean.excludeTopics = [...new Set(exclusions)];
    }
    if (Object.keys(clean).length) bonusPools[poolId] = clean;
  }

  const result = {version: 1, topics};
  if (Object.keys(bonusPools).length) result.bonusPools = bonusPools;
  return result;
}
