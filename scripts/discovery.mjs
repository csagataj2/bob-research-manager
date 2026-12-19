import {BOB_MODULE_ID, MODULE_ID} from "./constants.mjs";

const UUID_TOKEN_PATTERN = /@UUID\[([^\]]+)\]\{([^}]+)\}/g;

/** @param {string} value */
export function normalizeText(value) {
  return String(value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {string} value */
export function normalizeKey(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** @param {string} value */
export function slugify(value) {
  return normalizeKey(value).replace(/\s+/g, "-") || "source";
}

/** @param {string} value */
function capitalizeFirst(value) {
  const text = normalizeText(value);
  return text ? `${text[0].toLocaleUpperCase()}${text.slice(1)}` : text;
}

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** @param {string} html */
function createTemplate(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template;
}

/** Convert journal text with module syntax to plain text for rule parsing. */
function journalText(page) {
  const raw = String(page?.text?.content ?? "").replace(UUID_TOKEN_PATTERN, (_match, _uuid, label) => label);
  return normalizeText(createTemplate(raw).content.textContent);
}

/** Extract a normalized Where label from the parenthetical after a Research Checks link. */
export function formatWhere(raw) {
  let text = normalizeText(raw);
  if (!text) return "";
  text = text.replace(/^area\s+/i, "");
  return capitalizeFirst(text);
}

/** Topic aliases used to resolve topic-specific Maximum RP clauses. */
export function topicAliases(topicName) {
  const normalized = normalizeKey(topicName);
  const aliases = new Set([normalized, normalized.replace(/^the /, "")]);
  const words = normalized.split(" ").filter(Boolean);
  if (words.length >= 2 && words.at(-1) === "arudora") aliases.add(words[0]);

  if (normalized === "the arudoras" || normalized === "arudoras") {
    aliases.add("the arudora family as a whole");
    aliases.add("arudora family as a whole");
    aliases.add("the arudora family");
    aliases.add("arudora family");
  }
  if (normalized === "the bastardhall curse") {
    aliases.add("bastardhall curse");
    aliases.add("the curse");
    aliases.add("curse");
  }
  return [...aliases];
}

/**
 * Read a Maximum RP clause for one topic.
 * @param {string} clause     Text following "Maximum RP" up to a semicolon.
 * @param {string} topicName  Topic display name.
 * @returns {number|null}
 */
export function parseMaxRPPointClause(clause, topicName) {
  const text = normalizeText(clause).toLowerCase();
  const pieces = [];
  const pattern = /(\d+)\s*(?:per\s+(?:topic|arudora))?\s*(?:\(([^)]*)\))?/gi;
  for (const match of text.matchAll(pattern)) {
    const value = Number(match[1]);
    if (!Number.isSafeInteger(value)) continue;
    const group = match[2];
    if (group === undefined) {
      pieces.push({value, topics: null});
    } else {
      const topics = new Set(
        group
          .split(/,|\bor\b/gi)
          .map(normalizeKey)
          .filter(Boolean)
      );
      pieces.push({value, topics});
    }
  }
  if (!pieces.length) return null;

  const aliases = new Set(topicAliases(topicName));
  for (const piece of pieces) {
    if (piece.topics === null) return piece.value;
    for (const topic of piece.topics) {
      if (aliases.has(topic)) return piece.value;
    }
  }
  return null;
}

/**
 * Find the Maximum RP value associated with a given source link in a journal page.
 * @param {string} sourceText Plain text of the source journal page.
 * @param {string} sourceLabel Link label from the Research Checks line.
 * @param {string} topicName Display name of the research topic.
 * @returns {number|null}
 */
export function deriveMaxRP(sourceText, sourceLabel, topicName) {
  const text = normalizeText(sourceText).toLowerCase();
  const clauses = [];
  const pattern = /maximum\s+rp\s+(\d[^;]*)/gi;
  for (const match of text.matchAll(pattern)) {
    clauses.push({index: match.index ?? 0, clause: match[1].trim()});
  }
  if (!clauses.length) return null;

  if (clauses.length === 1) {
    return parseMaxRPPointClause(clauses[0].clause, topicName);
  }

  const labelKey = normalizeKey(sourceLabel);
  const occurrences = [];
  if (labelKey) {
    const labelPattern = new RegExp(
      labelKey
        .split(" ")
        .map(escapeRegExp)
        .join("[^a-z0-9]+"),
      "gi"
    );
    for (const match of text.matchAll(labelPattern)) occurrences.push(match.index ?? 0);
  }

  const candidates = clauses.map(({index, clause}) => {
    let labelIndex = null;
    for (const occurrence of occurrences) {
      if (occurrence <= index && (labelIndex === null || occurrence > labelIndex)) labelIndex = occurrence;
    }
    return {
      index,
      labelIndex,
      value: parseMaxRPPointClause(clause, topicName)
    };
  });

  const withLabel = candidates
    .filter((candidate) => candidate.labelIndex !== null && candidate.value !== null)
    .sort((a, b) => a.index - a.labelIndex - (b.index - b.labelIndex));
  if (withLabel.length) return withLabel[0].value;

  const resolved = candidates.map((candidate) => candidate.value).filter((value) => value !== null);
  if (resolved.length && resolved.every((value) => value === resolved[0])) return resolved[0];
  return null;
}

/**
 * Parse the "Research Checks" sentence of a topic page into source definitions.
 * @param {JournalEntryPage} topicPage
 * @returns {{target: string, label: string, rawWhere: string}[]}
 */
export function parseResearchChecks(topicPage) {
  const template = createTemplate(topicPage?.text?.content ?? "");
  const heading = [...template.content.querySelectorAll("strong")]
    .find((element) => normalizeText(element.textContent) === "Research Checks");
  if (!heading) return [];

  const block = heading.parentElement ?? heading;
  const text = block.textContent ?? "";
  const matches = [...text.matchAll(UUID_TOKEN_PATTERN)];
  const results = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length ? (matches[index + 1].index ?? text.length) : text.length;
    const after = text.slice(start, end).replace(UUID_TOKEN_PATTERN, " ");
    const whereMatch = after.match(/\(([^)]+)\)/);
    results.push({
      target: match[1],
      label: normalizeText(match[2]),
      rawWhere: whereMatch ? normalizeText(whereMatch[1]) : ""
    });
  }
  return results;
}

/**
 * Resolve a topic-page link target to a page id and section hash.
 * @param {string} target
 * @param {JournalEntryPage} topicPage
 */
export function resolveSourceTarget(target, topicPage) {
  const [uuidPart, ...hashParts] = String(target).split("#");
  let uuid = uuidPart;
  if (uuid.startsWith(".")) {
    const entryId = topicPage?.parent?.id;
    if (!entryId) return null;
    uuid = `JournalEntry.${entryId}.JournalEntryPage.${uuid.slice(1)}`;
  }
  const parts = uuid.split(".");
  const pageId = parts.at(-1);
  if (!pageId) return null;
  return {
    uuid,
    pageId,
    hash: hashParts.join("#")
  };
}

/** Derive fallback thresholds from the topic journal HTML. */
function extractThresholds(topicPage) {
  const html = String(topicPage?.text?.content ?? "");
  const values = new Set();
  for (const match of html.matchAll(/data-threshold=["'](\d+)["']/gi)) {
    values.add(Number(match[1]));
  }
  return [...values].filter(Number.isInteger).sort((a, b) => a - b);
}

/** @param {JournalEntryPage|undefined} page @param {string} name @param {string} hash */
function pageAnchor(page, name, hash) {
  if (!page) return "";
  const anchor = page.toAnchor({
    name: name || page.name,
    ...(hash ? {dataset: {hash}} : {})
  });
  return anchor.outerHTML;
}

/**
 * Read installed Bastion journals and return normalized research topics and sources.
 * No Bastion data is stored in this module; it is all discovered at runtime.
 * @param {object} [overrides]
 */
export function discoverBastionResearch(overrides = {}) {
  const campaign = game.settings.get(BOB_MODULE_ID, "campaign");
  const research = campaign?.research;
  if (!research) throw new Error("Bastion campaign research data is unavailable.");

  const pageById = new Map();
  for (const entry of game.journal.contents) {
    for (const page of entry.pages.contents) pageById.set(page.id, page);
  }

  const topics = [];
  for (const [topicId, topicData] of Object.entries(research)) {
    const topicPage = pageById.get(topicData.pageId);
    const topicName = topicPage?.name ?? topicId;
    const thresholds = Array.isArray(topicData.thresholds)
      ? topicData.thresholds.map(Number).filter(Number.isInteger)
      : extractThresholds(topicPage);
    const topicOverrides = overrides?.topics?.[topicId]?.sources ?? {};
    const usedKeys = new Map();

    const sources = [];
    if (topicPage) {
      const checks = parseResearchChecks(topicPage);
      for (const check of checks) {
        const resolved = resolveSourceTarget(check.target, topicPage);
        const sourcePage = resolved ? pageById.get(resolved.pageId) : null;
        let baseKey = resolved?.pageId ?? slugify(check.label);
        const keyCount = usedKeys.get(baseKey) ?? 0;
        usedKeys.set(baseKey, keyCount + 1);
        if (keyCount > 0) baseKey = `${baseKey}-${keyCount + 1}`;
        const sourceKey = baseKey;

        const override = topicOverrides[sourceKey] ?? {};
        let locationPage = sourcePage;
        if (typeof override.pageUuid === "string" && override.pageUuid) {
          try {
            const document = globalThis.fromUuidSync?.(override.pageUuid);
            if (document?.documentName === "JournalEntryPage") locationPage = document;
          } catch(err) {
            console.warn(`${MODULE_ID} | Could not resolve override page`, override.pageUuid, err);
          }
        }

        const where = typeof override.where === "string"
          ? override.where
          : (formatWhere(check.rawWhere) || sourcePage?.name || "");
        const label = typeof override.label === "string"
          ? override.label
          : capitalizeFirst(check.label);

        let maxPoints = Number.isInteger(override.maxPoints) && override.maxPoints >= 0
          ? override.maxPoints
          : null;
        if (maxPoints === null) {
          maxPoints = sourcePage
            ? deriveMaxRP(journalText(sourcePage), check.label, topicName)
            : null;
        }
        if (!Number.isInteger(maxPoints) || maxPoints < 0) {
          console.warn(`${MODULE_ID} | Unable to read Maximum RP for`, topicId, check.label);
          maxPoints = 3;
        }

        const hash = typeof override.hash === "string"
          ? override.hash
          : (resolved?.hash || "research");
        const linkText = where || sourcePage?.name || label;
        const locationLink = locationPage
          ? pageAnchor(locationPage, linkText, hash)
          : "";

        sources.push({
          id: sourceKey,
          key: sourceKey,
          label,
          where,
          locationLink,
          maxPoints,
          sourcePageId: sourcePage?.id ?? null,
          sourcePageName: sourcePage?.name ?? null
        });
      }
    }

    const sourceMax = sources.reduce((total, source) => total + source.maxPoints, 0);
    const pageLinkAnchor = topicPage?.toAnchor({name: topicName});
    pageLinkAnchor?.setAttribute("aria-label", topicName);

    topics.push({
      id: topicId,
      name: topicName,
      pageId: topicPage?.id ?? topicData.pageId ?? null,
      page: topicPage ?? null,
      pageLink: pageLinkAnchor?.outerHTML ?? "",
      thresholds,
      prediscovered: Boolean(topicData.prediscovered),
      discoveredDefault: Boolean(topicData.discovered),
      sources,
      sourceMax
    });
  }

  return {topics, pageById};
}
