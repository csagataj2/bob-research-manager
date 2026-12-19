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

  return {version: 1, topics};
}
