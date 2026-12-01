// Run 7E catalog integrity: deterministic parsing and classification.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { localFilename, readCatalogRows } from '../catalog-data.mjs';

const PLACEHOLDER_VALUES = new Set(['', '$1', 'i-forgot', 'idc about this one', '#', 'about:blank']);
const ASSET_EXT = /\.(swf|zip|nes|snes|smc|n64|z64|v64|gba|gbc|gb|nds|md|gen|sms|gg|pce|iso|cue|chd|7z|json)(?:[?#]|$)/i;

export function decodeEntities(value) {
  return String(value ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function attr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(tag);
  if (!m) return null;
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? '').trim();
}

export function isPlaceholderAsset(value) {
  const trimmed = String(value ?? '').trim();
  return PLACEHOLDER_VALUES.has(trimmed.toLowerCase()) || /\$\d/.test(trimmed) || /^javascript:/i.test(trimmed);
}

export function resolveAssetUrl(value, baseHref = null) {
  const raw = decodeEntities(value).trim();
  if (!raw || isPlaceholderAsset(raw)) return null;
  try {
    if (/^https?:\/\//i.test(raw)) return new URL(raw).href;
    if (/^\/\//.test(raw)) return new URL(`https:${raw}`).href;
    if (baseHref) {
      const base = /^https?:\/\//i.test(baseHref) ? baseHref : null;
      if (base) return new URL(raw, base).href;
    }
    if (raw.startsWith('/games/')) return `local:${raw}`;
    return `relative:${raw}`;
  } catch {
    return null;
  }
}

export function parseWrapper(html) {
  const tags = [...String(html).matchAll(/<(embed|param|base|object)\b[^>]*>/gi)].map((m) => m[0]);
  let embed = null;
  let param = null;
  let baseHref = null;
  let object = null;
  for (const tag of tags) {
    const name = tag.slice(1, tag.search(/\s|\/?>/i)).toLowerCase();
    if (name === 'embed' && !embed) embed = attr(tag, 'src');
    if (name === 'object' && !object) object = attr(tag, 'data');
    if (name === 'param' && attr(tag, 'name')?.toLowerCase() === 'movie' && !param) param = attr(tag, 'value');
    if (name === 'base' && !baseHref) baseHref = attr(tag, 'href');
  }
  const swfUrl = /(?:swfUrl|gameUrl)\s*:\s*(["'])([^"']*\.[^"']*)\1/i.exec(String(html))?.[2]?.trim() ?? null;
  const playerMatch = /player\.load\(\s*(["'])(.*?)\1\s*\)/i.exec(String(html));
  const playerTarget = playerMatch?.[2]?.trim() ?? null;
  const ejsUrls = [...String(html).matchAll(/EJS_gameUrl\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => decodeEntities(m[1] ?? m[2] ?? '').trim());
  const ejsNames = [...String(html).matchAll(/EJS_gameName\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => decodeEntities(m[1] ?? m[2] ?? '').trim());
  const unityMatch = /(?:UnityLoader\.instantiate|createUnityInstance)\s*\([^,]+,\s*["']([^"']+\.json)["']/i.exec(String(html));
  const unityData = /["']([^"']+\.data\.unityweb)["']/i.exec(String(html));
  let unityAsset = unityData?.[1] ?? null;
  if (unityAsset?.startsWith('/')) {
    const buildUrl = /(?:const|let|var)\s+buildUrl\s*=\s*["']([^"']+)["']/i.exec(String(html))?.[1]?.trim();
    if (buildUrl) unityAsset = `${buildUrl.replace(/\/$/, '')}${unityAsset}`;
  }
  const unityManifest = unityMatch?.[1] ?? unityAsset ?? null;
  const isUnityWrapper = /unityInstance|UnityLoader|createUnityInstance/i.test(String(html));
  const resolved = {
    player: resolveAssetUrl(playerTarget, baseHref),
    embed: resolveAssetUrl(embed, baseHref),
    object: resolveAssetUrl(object, baseHref),
    swfUrl: resolveAssetUrl(swfUrl, baseHref),
    param: resolveAssetUrl(param, baseHref),
    ejs: ejsUrls.map((url) => resolveAssetUrl(url, baseHref)).find(Boolean) ?? null,
    unity: resolveAssetUrl(unityManifest, baseHref),
  };
  const playerPlaceholder = playerTarget !== null && isPlaceholderAsset(playerTarget);
  let target = null;
  let source = null;
  if (!playerPlaceholder && resolved.player) {
    target = resolved.player;
    source = 'player';
  } else if (resolved.embed) {
    target = resolved.embed;
    source = 'embed';
  } else if (resolved.object) {
    target = resolved.object;
    source = 'object';
  } else if (isUnityWrapper && resolved.unity) {
    // Bundled SDK/ad code can contain an unrelated swfUrl; a Unity marker plus
    // a Unity build file is stronger evidence than that string.
    target = resolved.unity;
    source = 'unity';
  } else if (resolved.swfUrl) {
    target = resolved.swfUrl;
    source = 'swfUrl';
  } else if (resolved.param) {
    target = resolved.param;
    source = 'param';
  } else if (resolved.ejs) {
    target = resolved.ejs;
    source = 'ejs';
  } else if (resolved.unity) {
    target = resolved.unity;
    source = 'unity';
  }
  return {
    embed, object, swfUrl, param, baseHref, playerTarget, playerPlaceholder, ejsUrls, ejsNames, unityManifest,
    resolved, target, source,
    placeholderName: ejsNames.find((name) => name.toLowerCase() === 'i-forgot') ?? null,
    usesPlaceholderLoad: playerPlaceholder,
    invalidEmbedPlaceholder: embed !== null && isPlaceholderAsset(embed),
  };
}

export function normalizeAssetKey(url) {
  if (!url) return null;
  if (url.startsWith('local:')) return url;
  if (url.startsWith('relative:')) return url;
  try {
    const parsed = new URL(url);
    return `${parsed.host.toLowerCase()}${decodeURIComponent(parsed.pathname)}`;
  } catch {
    return url;
  }
}

export function normalizeText(value) {
  return String(value ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function basenameOf(url) {
  if (!url) return '';
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || ''); } catch { return url.split('/').pop() || ''; }
}

/**
 * Content hash embedded in an asset filename, if any.
 *
 * Unity builds name their data payload by content hash (e.g.
 * "959bf1c6…d4.data.unityweb"), and packaged ROMs often use one too. Two
 * entries that load the same hash from different mirrors are the same build,
 * which a full-URL comparison cannot see.
 */
export function contentHashOf(url) {
  if (!url) return null;
  const base = basenameOf(url).toLowerCase();
  const leading = /^([0-9a-f]{16,})\./.exec(base);
  if (leading) return leading[1];
  const embedded = /(?:^|[-_.])([0-9a-f]{20,})(?=[-_.]|$)/.exec(base);
  return embedded ? embedded[1] : null;
}

export function assetMatchesTitle(url, title, id = '') {
  const base = normalizeText(basenameOf(url).replace(/\.[a-z0-9]+$/i, ''));
  const titleText = normalizeText(title);
  const idText = normalizeText(id.replace(/^cl/i, ''));
  if (!base) return false;
  if (base.includes(titleText) || titleText.includes(base)) return true;
  const tokens = base.split(' ').filter((token) => token.length >= 3 && !/^\d+$/.test(token));
  return tokens.some((token) => titleText.includes(token) || idText.includes(token));
}

function readWrapper(root, path) {
  if (!path?.startsWith('/games/')) return null;
  const name = localFilename(path);
  if (!name) return null;
  const file = `${root}/public/games/${name}`;
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

export function categoryList(raw) {
  return [...new Set(String(raw).split(',').map((item) => item.trim().toLowerCase()).filter(Boolean))];
}

export function classifyCatalog(root = process.cwd()) {
  const rows = readCatalogRows();
  const entries = rows.map((row) => {
    const html = readWrapper(root, row.path);
    const parsed = html ? parseWrapper(html) : null;
    return { ...row, rawCategories: row.categories, categories: categoryList(row.categories), html: Boolean(html), parsed };
  });
  const byPath = new Map();
  const byAsset = new Map();
  const byHash = new Map();
  for (const entry of entries) {
    if (!byPath.has(entry.path)) byPath.set(entry.path, []);
    byPath.get(entry.path).push(entry);
    const key = normalizeAssetKey(entry.parsed?.target);
    if (key && !key.startsWith('relative:')) {
      if (!byAsset.has(key)) byAsset.set(key, []);
      byAsset.get(key).push(entry);
    }
    const hash = contentHashOf(entry.parsed?.target);
    if (hash) {
      if (!byHash.has(hash)) byHash.set(hash, []);
      byHash.get(hash).push(entry);
    }
  }
  const sharedBuilds = [...byHash.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([hash, group]) => ({
      contentHash: hash,
      ids: group.map((entry) => entry.id),
      titles: group.map((entry) => entry.title),
      targets: group.map((entry) => entry.parsed?.target ?? null),
      hosts: [...new Set(group.map((entry) => {
        try { return new URL(entry.parsed?.target).host.toLowerCase(); } catch { return 'local'; }
      }))],
    }))
    .sort((a, b) => b.ids.length - a.ids.length || a.contentHash.localeCompare(b.contentHash));
  const duplicatePaths = [...byPath.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([path, group]) => ({ path, ids: group.map((entry) => entry.id), titles: group.map((entry) => entry.title) }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const sharedAssets = [...byAsset.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => ({
      assetKey: key,
      target: group[0].parsed?.target ?? null,
      ids: group.map((entry) => entry.id),
      titles: group.map((entry) => entry.title),
      titleMatches: group.map((entry) => assetMatchesTitle(entry.parsed?.target, entry.title, entry.id)),
      suspicious: group.some((entry) => !assetMatchesTitle(entry.parsed?.target, entry.title, entry.id)),
    }))
    .sort((a, b) => b.ids.length - a.ids.length || a.assetKey.localeCompare(b.assetKey));
  const missing = entries.filter((entry) => entry.path.startsWith('/games/') && !entry.html).map((entry) => ({ id: entry.id, title: entry.title, path: entry.path }));
  const placeholders = entries.filter((entry) => entry.parsed?.usesPlaceholderLoad || entry.parsed?.placeholderName);
  const categoryCounts = {};
  const repeatedCategories = [];
  for (const entry of entries) {
    for (const category of entry.categories) categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
    const rawParts = String(entry.rawCategories).split(',').map((item) => item.trim()).filter(Boolean);
    if (new Set(rawParts).size !== rawParts.length) repeatedCategories.push({ id: entry.id, categories: rawParts });
  }
  const titleCounts = new Map();
  for (const entry of entries) {
    const key = normalizeText(entry.title);
    if (!titleCounts.has(key)) titleCounts.set(key, []);
    titleCounts.get(key).push(entry);
  }
  /**
   * Same title is not proof of a duplicate card. Classify every collision so
   * the repair step can act only on provable duplicates and leave distinct
   * versions, formats and platforms alone.
   */
  const duplicateTitles = [...titleCounts.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const assetKeys = group.map((entry) => normalizeAssetKey(entry.parsed?.target));
      const hashes = group.map((entry) => contentHashOf(entry.parsed?.target));
      const uniqueAssets = new Set(assetKeys.filter(Boolean));
      const uniqueHashes = new Set(hashes.filter(Boolean));
      let classification = 'distinct-build';
      let evidence = 'different launch assets';
      if (uniqueAssets.size === 1 && assetKeys.every(Boolean)) {
        classification = 'duplicate-asset';
        evidence = 'identical launch asset';
      } else if (uniqueHashes.size === 1 && hashes.every(Boolean)) {
        classification = 'duplicate-build-across-hosts';
        evidence = `identical build content hash ${[...uniqueHashes][0]}`;
      }
      return {
        ids: group.map((entry) => entry.id),
        titles: group.map((entry) => entry.title),
        paths: group.map((entry) => entry.path),
        assets: group.map((entry) => entry.parsed?.target ?? null),
        classification,
        evidence,
        duplicate: classification !== 'distinct-build',
      };
    })
    .sort((a, b) => a.ids[0].localeCompare(b.ids[0]));
  const ids = new Set(entries.map((entry) => entry.id));
  return {
    rows: entries.length,
    uniqueIds: ids.size,
    localWrappers: entries.filter((entry) => entry.html).length,
    externalOrMissing: entries.filter((entry) => !entry.html).length,
    missing,
    duplicatePaths,
    duplicateTitles,
    sharedAssets,
    sharedBuilds,
    categoryCounts: Object.fromEntries(Object.entries(categoryCounts).sort(([a], [b]) => a.localeCompare(b))),
    repeatedCategories,
    placeholderLoads: placeholders.filter((entry) => entry.parsed?.usesPlaceholderLoad).map((entry) => ({ id: entry.id, title: entry.title, target: entry.parsed?.target, source: entry.parsed?.source, embed: entry.parsed?.embed, param: entry.parsed?.param })),
    placeholderNames: placeholders.filter((entry) => entry.parsed?.placeholderName).map((entry) => entry.id),
    entries: entries.map((entry) => ({
      id: entry.id, title: entry.title, path: entry.path, categories: entry.categories,
      target: entry.parsed?.target ?? null, source: entry.parsed?.source ?? null,
      usesPlaceholderLoad: entry.parsed?.usesPlaceholderLoad ?? false,
      placeholderName: entry.parsed?.placeholderName ?? null,
      hasWrapper: entry.html,
    })),
  };
}

export function catalogFiles() {
  return readdirSync(new URL('../../src/data/raw/', import.meta.url)).filter((file) => file.endsWith('.txt') && file !== 'path-exceptions.txt').sort();
}
