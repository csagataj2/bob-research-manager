import {BOB_MODULE_ID, MODULE_ID} from "./constants.mjs";

const UUID_TOKEN_PATTERN = /@UUID\[([^\]]+)\]\{([^}]+)\}/g;
const CHECK_TOKEN_PATTERN = /@Check\[([^\]]+)\]/g;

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
function titleCase(value) {
  return normalizeText(String(value ?? "").replace(/[-_]+/g, " "))
    .split(" ")
    .filter(Boolean)
    .map((word) => `${word[0].toLocaleUpperCase()}${word.slice(1)}`)
    .join(" ");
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

/** Convert raw journal HTML with module syntax to normalized plain text. */
function journalTextFromHtml(html) {
  const raw = String(html ?? "")
    .replace(UUID_TOKEN_PATTERN, (_match, _uuid, label) => label)
    .replace(CHECK_TOKEN_PATTERN, " ");
  return normalizeText(createTemplate(raw).content.textContent);
}

/** Convert a journal page with module syntax to plain text for rule parsing. */
function journalText(page) {
  return journalTextFromHtml(page?.text?.content ?? "");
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
  const base = normalized.replace(/^the /, "");
  const aliases = new Set([normalized, base]);
  const words = base.split(" ").filter(Boolean);
  if (words.length >= 2) aliases.add(words[0]);

  // A plural collective name such as "the <name>s" can be referenced as a family.
  const collective = /^the ([a-z]+)s$/.exec(normalized);
  if (collective) {
    const stem = collective[1];
    aliases.add(`the ${stem} family as a whole`);
    aliases.add(`${stem} family as a whole`);
    aliases.add(`the ${stem} family`);
    aliases.add(`${stem} family`);
  }

  // A titled name such as "the <place> <noun>" can be shortened to its final noun.
  if (normalized.startsWith("the ") && words.length >= 2) {
    const head = words.at(-1);
    aliases.add(`the ${head}`);
    aliases.add(head);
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
  const pattern = /(\d+)\s*(?:per\s+[a-z][a-z'’-]*)?\s*(?:\(([^)]*)\))?/gi;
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

/** @param {string} raw @returns {{skill: string, dc: number|null, name: string, options: string}} */
function parseCheckData(raw) {
  const parts = String(raw ?? "").split("|").map((part) => part.trim());
  const skill = titleCase(normalizeKey(parts[0] ?? ""));
  const fields = {};
  for (const part of parts.slice(1)) {
    const index = part.indexOf(":");
    if (index <= 0) continue;
    fields[part.slice(0, index).trim().toLowerCase()] = part.slice(index + 1).trim();
  }
  const dc = Number(fields.dc);
  return {
    skill,
    dc: Number.isFinite(dc) ? dc : null,
    name: fields.name ?? "",
    options: fields.options ?? ""
  };
}

/** @param {{name: string, options: string}} check */
function isResearchCheck(check) {
  return check.name.toLowerCase() === "research"
    || check.options.toLowerCase().includes("action:research");
}

/** @param {string} html @param {{researchOnly?: boolean}} [options] */
function parseChecks(html, {researchOnly = false} = {}) {
  const checks = [];
  const source = String(html ?? "");
  for (const match of source.matchAll(/@Check\[([^\]]+)\]/g)) {
    const check = parseCheckData(match[1]);
    if (check.dc === null) continue;
    if (researchOnly && !isResearchCheck(check)) continue;
    checks.push(check);
  }
  return checks;
}

/** @param {{skill: string, dc: number}[]} checks */
function dedupeChecks(checks) {
  const seen = new Set();
  const results = [];
  for (const check of checks) {
    const key = `${check.skill}:${check.dc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(check);
  }
  return results;
}

/** @param {object[]} topics */
function buildTopicAliasEntries(topics) {
  const entries = [];
  for (const topic of topics) {
    const aliases = new Set(
      [topic.name, ...topicAliases(topic.name)]
        .map((alias) => normalizeText(alias).toLowerCase())
        .filter(Boolean)
    );
    for (const alias of aliases) entries.push({topicId: topic.id, alias});
  }
  entries.sort((a, b) => b.alias.length - a.alias.length);
  return entries;
}

/** @param {string} text @param {{topicId: string, alias: string}[]} aliasEntries */
function topicIdsInText(text, aliasEntries) {
  const normalized = ` ${normalizeText(text).toLowerCase()} `;
  const ids = new Set();
  for (const entry of aliasEntries) {
    if (ids.has(entry.topicId)) continue;
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(entry.alias)}(?:[^a-z0-9]|$)`, "i");
    if (pattern.test(normalized)) ids.add(entry.topicId);
  }
  return [...ids];
}

/** @param {string} text @param {{topicId: string, alias: string}[]} aliasEntries */
function findExcludedTopicIds(text, aliasEntries) {
  const ids = new Set();
  const normalized = normalizeText(text);
  const patterns = [
    /\bonly\s+the\s+topic\s+of\s+([^.;]+?)\s+can(?:'|’)?t\s+be\s+researched/gi,
    /\bwith\s+the\s+exception\s+of\s+([^.;]+)/gi,
    /\bexcept(?:\s+for)?\s+([^.;]+)/gi,
    /\bexcluding\s+([^.;]+)/gi,
    /\bnot\s+available\s+for\s+([^.;]+)/gi
  ];
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      for (const topicId of topicIdsInText(match[1], aliasEntries)) ids.add(topicId);
    }
  }
  return [...ids];
}

/** @param {string} value */
function chapterRank(value) {
  const match = /^\s*(\d+)\b/.exec(String(value ?? ""));
  return match ? Number(match[1]) : 100000;
}

/** @param {JournalEntryPage[]} pages */
function parseNightmareDetails(pageById, pageEntries) {
  const nightmares = [];
  for (const page of pageById.values()) {
    const content = String(page?.text?.content ?? "");
    if (!/resist\s+nightmare/i.test(journalTextFromHtml(content))) continue;
    const template = createTemplate(content);
    let title = "";
    let resistDc = null;
    let checks = [];

    for (const section of template.content.querySelectorAll("section.stats")) {
      const sectionHtml = section.innerHTML ?? "";
      const sectionText = journalTextFromHtml(sectionHtml);
      const headerText = normalizeText(section.querySelector("header")?.textContent ?? "");
      if (/resist\s+nightmare/i.test(sectionText)) {
        const index = sectionHtml.toLowerCase().indexOf("resist nightmare");
        const resistHtml = sectionHtml.slice(index, index + 500);
        const resistCheck = parseChecks(resistHtml).find((check) => !isResearchCheck(check))
          ?? parseChecks(resistHtml)[0];
        if (resistCheck) resistDc = resistCheck.dc;
      }
      const researchChecks = dedupeChecks(parseChecks(sectionHtml, {researchOnly: true}));
      if (researchChecks.length) {
        checks = researchChecks;
        title = headerText;
      }
    }
    if (!checks.length) continue;
    const meta = pageEntries.get(page.id);
    nightmares.push({
      pageId: page.id,
      pageName: page.name ?? "",
      chapter: meta?.parentName ?? page.parent?.name ?? "",
      title,
      resistDc,
      checks,
      order: meta?.order ?? 0
    });
  }
  nightmares.sort((a, b) => a.order - b.order);
  return nightmares.map(({order, ...nightmare}) => nightmare);
}

/** @param {object[]} topics */
function annotateSourceUsage(topics) {
  const usage = new Map();
  for (const topic of topics) {
    const seen = new Set();
    for (const source of topic.sources) {
      const id = source.sourcePageId ?? source.key;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      usage.set(id, (usage.get(id) ?? 0) + 1);
    }
  }
  for (const topic of topics) {
    for (const source of topic.sources) {
      const id = source.sourcePageId ?? source.key;
      source.sharedTopicCount = usage.get(id) ?? 1;
    }
  }
}

/**
 * Find global bonus research pools from journal text: repeatable per-day pools
 * and per-check exchange pools that can research any topic, with exceptions.
 */
function discoverBonusPools(pageById, pageEntries, topics, overrides) {
  const pools = [];
  const aliasEntries = buildTopicAliasEntries(topics);
  const regularSourcePageIds = new Set(
    topics
      .flatMap((topic) => topic.sources.map((source) => source.sourcePageId))
      .filter(Boolean)
  );

  const addPool = (pool, page) => {
    if (!pool || pools.some((entry) => entry.id === pool.id)) return;
    const override = overrides?.bonusPools?.[pool.id] ?? {};
    if (typeof override.label === "string" && override.label) pool.label = override.label;
    if (typeof override.where === "string") pool.where = override.where;
    if (Number.isInteger(override.maxPerDay)) pool.maxPerDay = override.maxPerDay;
    if (Number.isInteger(override.rpPerCheck)) pool.rpPerCheck = override.rpPerCheck;
    if (Array.isArray(override.excludeTopics)) pool.excludedTopicIds = [...new Set(override.excludeTopics)];

    let linkPage = page;
    if (typeof override.pageUuid === "string" && override.pageUuid) {
      try {
        const document = globalThis.fromUuidSync?.(override.pageUuid);
        if (document?.documentName === "JournalEntryPage") linkPage = document;
      } catch(error) {
        console.warn(`${MODULE_ID} | Could not resolve bonus-pool override page`, override.pageUuid, error);
      }
    }
    const hash = typeof override.hash === "string" ? override.hash : "";
    const linkText = pool.where || pool.label || page?.name || "";
    pool.locationLink = linkPage ? pageAnchor(linkPage, linkText, hash) : "";
    pools.push(pool);
  };

  for (const page of pageById.values()) {
    if (regularSourcePageIds.has(page.id)) continue;
    const template = createTemplate(page?.text?.content ?? "");
    for (const section of template.content.querySelectorAll("section.research")) {
      const sectionHtml = section.innerHTML ?? "";
      const sectionText = journalTextFromHtml(sectionHtml);
      const headerText = normalizeText(section.querySelector("header")?.textContent ?? "");
      const anyTopic = /any\s+research\s+topic/i.test(headerText)
        || /any\s+and\s+all\s+of\s+the\s+research\s+topics/i.test(sectionText);
      if (!anyTopic) continue;
      const daily = sectionText.match(/maximum\s+rp\s+(\d+)\s+per\s+day/i);
      if (!daily) continue;
      const hours = sectionText.match(/\btakes?\s+(\d+)\s+hours?\b/i)
        ?? sectionText.match(/\b(\d+)\s+hours?\s+per\s+(?:check|attempt)\b/i);
      addPool({
        id: `bonus:${page.id}`,
        kind: "daily",
        label: page.name || "Bonus",
        where: pageEntries.get(page.id)?.parentName || page.name || "",
        pageId: page.id,
        pageName: page.name ?? "",
        maxPerDay: Number(daily[1]),
        rpPerCheck: null,
        checks: dedupeChecks(parseChecks(sectionHtml, {researchOnly: true})),
        hoursPerCheck: hours ? Number(hours[1]) : null,
        risk: /(?:curse\s+effect|stupefied)/i.test(sectionText),
        excludedTopicIds: findExcludedTopicIds(sectionText, aliasEntries),
        locationLink: ""
      }, page);
    }
  }

  for (const page of pageById.values()) {
    const content = String(page?.text?.content ?? "");
    const pageText = journalTextFromHtml(content);
    if (!/equivalent\s+to\s+\d+\s+research\s+points?\s+on\s+any\s+of\s+the\s+research\s+topics/i.test(pageText)) continue;
    const template = createTemplate(content);
    let detected = null;
    for (const strong of template.content.querySelectorAll("strong")) {
      const label = normalizeText(strong.textContent).replace(/[:：]\s*$/, "").trim();
      if (!label) continue;
      const block = strong.parentElement ?? strong;
      const blockText = journalTextFromHtml(block.innerHTML ?? "");
      const match = blockText.match(/equivalent\s+to\s+(\d+)\s+research\s+points?\s+on\s+any\s+of\s+the\s+research\s+topics/i);
      if (match) {
        detected = {label, rpPerCheck: Number(match[1])};
        break;
      }
    }
    if (!detected) continue;
    const dcMatch = pageText.match(/\bDC\s+(\d+)\s+(?:skill\s+check|check)\b[^.]*\bsimple\b/i)
      ?? pageText.match(/\bsimple\b[^.]{0,80}?\bDC\s+(\d+)\b/i);
    addPool({
      id: `bonus:${page.id}:${slugify(detected.label)}`,
      kind: "trade",
      label: detected.label,
      where: page.name || "",
      pageId: page.id,
      pageName: page.name ?? "",
      maxPerDay: null,
      rpPerCheck: detected.rpPerCheck,
      checks: dcMatch ? [{skill: "Skill check", dc: Number(dcMatch[1])}] : [],
      hoursPerCheck: null,
      risk: false,
      excludedTopicIds: findExcludedTopicIds(pageText, aliasEntries),
      locationLink: ""
    }, page);
  }

  return pools;
}

/** Find journal notes triggered by reaching a topic RP threshold. */
function discoverWorldHints(topics, pageById, pageEntries) {
  const hintsByTopic = new Map(topics.map((topic) => [topic.id, []]));
  const aliasEntries = buildTopicAliasEntries(topics);
  const topicPageIds = new Set(topics.map((topic) => topic.pageId).filter(Boolean));
  const triggerPattern = /\b(?:at\s+least|achieved|achieving|accumulated(?:\s+at\s+least)?|accumulate|accumulating)\s+(\d+)\s+(?:research\s+points?|rp)\b/gi;

  for (const page of pageById.values()) {
    if (topicPageIds.has(page.id)) continue;
    const text = journalText(page);
    if (!text) continue;
    const seen = new Set();
    for (const match of text.matchAll(triggerPattern)) {
      const threshold = Number(match[1]);
      if (!Number.isSafeInteger(threshold) || threshold <= 0) continue;
      const remaining = text.slice(match.index + match[0].length, match.index + match[0].length + 140);
      const after = ` ${remaining.toLowerCase()} `;
      let best = null;
      for (const entry of aliasEntries) {
        const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(entry.alias)}(?=[^a-z0-9]|$)`, "i");
        const found = pattern.exec(after);
        if (!found) continue;
        if (!best || found.index < best.index || (found.index === best.index && entry.alias.length > best.alias.length)) {
          best = {index: found.index, ...entry};
        }
      }
      if (!best || best.index > 95) continue;
      const key = `${best.topicId}:${threshold}:${page.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const meta = pageEntries.get(page.id);
      hintsByTopic.get(best.topicId)?.push({
        threshold,
        pageId: page.id,
        pageName: page.name ?? "",
        pageLink: pageAnchor(page, page.name ?? ""),
        order: meta?.order ?? 0
      });
    }
  }

  for (const [topicId, hints] of hintsByTopic) {
    hints.sort((a, b) => a.threshold - b.threshold || a.order - b.order);
    hintsByTopic.set(topicId, hints.map(({order, ...hint}) => hint));
  }
  return hintsByTopic;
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
  const pageEntries = new Map();
  let entryOrder = 0;
  for (const entry of game.journal.contents) {
    let pageOrder = 0;
    for (const page of entry.pages.contents) {
      pageById.set(page.id, page);
      pageEntries.set(page.id, {
        parentName: entry.name ?? "",
        order: chapterRank(entry.name) * 100000000 + entryOrder * 100000 + pageOrder++
      });
    }
    entryOrder += 1;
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
          } catch(error) {
            console.warn(`${MODULE_ID} | Could not resolve override page`, override.pageUuid, error);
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

  const nightmares = parseNightmareDetails(pageById, pageEntries);
  if (nightmares.length) {
    const nightmareLabels = new Set(
      nightmares.map((nightmare) => normalizeKey(nightmare.pageName)).filter(Boolean)
    );
    for (const topic of topics) {
      for (const source of topic.sources) {
        if (nightmareLabels.has(normalizeKey(source.label))) source.nightmares = nightmares;
      }
    }
  }

  annotateSourceUsage(topics);
  const bonusPools = discoverBonusPools(pageById, pageEntries, topics, overrides);
  const hintsByTopic = discoverWorldHints(topics, pageById, pageEntries);
  for (const topic of topics) topic.hints = hintsByTopic.get(topic.id) ?? [];

  return {topics, pageById, bonusPools};
}
