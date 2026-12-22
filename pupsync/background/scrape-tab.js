/**
 * Scrape schedule from a tab via chrome.scripting (used by service worker).
 */
const SCRAPE_SCRIPT_FILES = [
  'shared/constants.js',
  'shared/utils.js',
  'content/page-scrape.js',
  'content/standalone-scrape.js'
];

function pickBestScrapeResult(results) {
  const main = results?.find((entry) => entry.frameId === 0)?.result;
  // Once the main frame exposes its schedule, a child frame cannot replace it.
  if (main?.ok || main?.error === 'No enlisted subjects yet' ||
      main?.error === 'Incomplete schedule rows') return main;

  const candidates = (results || []).map((entry) => entry.result)
    .filter((result) => result?.ok && result.subjects?.length);
  const candidate = candidates[0];
  if (!candidate) return null;

  const candidateTerm = PUPCalendarSync.buildTermKey(candidate.termHeader);
  const mainTerm = PUPCalendarSync.buildTermKey(main?.termHeader);
  if (candidates.length > 1 || (main?.termHeadingFound && !mainTerm) ||
      (mainTerm && mainTerm !== candidateTerm)) {
    // Subjects remain inspectable, while an ambiguous source disables Calendar actions.
    return { ...candidate, termHeader: null };
  }
  return candidate;
}

function pickBestError(results) {
  const main = results?.find((entry) => entry.frameId === 0)?.result;
  return main?.error ? main : (results || []).find((entry) => entry.result?.error)?.result;
}

async function runStandaloneScrape(target) {
  await chrome.scripting.executeScript({
    target,
    files: SCRAPE_SCRIPT_FILES
  });
  const results = await chrome.scripting.executeScript({
    target,
    func: () => {
      if (typeof globalThis.__PUPSYNC_STANDALONE__ === 'function') {
        return globalThis.__PUPSYNC_STANDALONE__();
      }
      return { ok: false, error: 'Standalone scrape not loaded' };
    }
  });
  return results;
}

async function scrapeTabSchedule(tabId) {
  const targets = [
    { tabId, allFrames: true },
    { tabId }
  ];

  let lastResults = [];
  for (const target of targets) {
    try {
      const results = await runStandaloneScrape(target);
      lastResults = results;
      const best = pickBestScrapeResult(results);
      if (best) return best;
    } catch {
      /* try next target */
    }
  }

  const err = pickBestError(lastResults);
  if (err?.error === 'Schedule table not found' && err.tableCount === 0) {
    return {
      ok: false,
      subjects: [],
      error: 'Content script not available'
    };
  }
  return (
    err || {
      ok: false,
      subjects: [],
      error: 'Schedule table not found'
    }
  );
}

const IDENTITY_SCRIPT_FILES = [
  'shared/constants.js',
  'shared/utils.js',
  'content/identity-scrape.js'
];

const IDENTITY_SALT_KEY = 'studentIdentitySalt';
let identitySaltPromise;

function getIdentitySalt() {
  // Share the initialization across simultaneous popup requests.
  identitySaltPromise ??= (async () => {
    const stored = (await chrome.storage.local.get(IDENTITY_SALT_KEY))[IDENTITY_SALT_KEY];
    if (typeof stored === 'string' && stored) return stored;
    const salt = crypto.randomUUID();
    await chrome.storage.local.set({ [IDENTITY_SALT_KEY]: salt });
    return salt;
  })().catch((err) => {
    identitySaltPromise = undefined;
    throw err;
  });
  return identitySaltPromise;
}

async function makeIdentityKey(hostname, studentNumber) {
  const salt = await getIdentitySalt();
  const input = new TextEncoder().encode(JSON.stringify([salt, hostname, studentNumber]));
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function readSiasHostname(tabId) {
  const url = (await chrome.tabs.get(tabId).catch(() => null))?.url;
  return PUPSYNC.isSiasHostUrl(url) ? new URL(url).hostname : null;
}

function agreedIdentity(results, hostname) {
  const identities = results
    .filter((entry) => entry?.result?.hostname === hostname)
    .map((entry) => entry.result.identity);
  const identified = identities.filter((identity) => identity?.ok);
  const first = identified[0];
  if (identities.some((identity) => identity?.ambiguous) ||
      identified.some((identity) => identity.studentNumber !== first.studentNumber ||
        identity.firstName !== first.firstName)) {
    return { ok: false, ambiguous: true, error: 'Conflicting student banners' };
  }
  return first || { ok: false, error: 'Student name not found' };
}

async function scrapeTabIdentity(tabId) {
  const hostname = await readSiasHostname(tabId);
  if (!hostname) return { ok: false, error: 'Student name not found' };
  const target = { tabId, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: IDENTITY_SCRIPT_FILES });
    const results = await chrome.scripting.executeScript({
      target,
      func: () => ({
        hostname: location.hostname,
        identity: globalThis.__PUPSYNC_SCRAPE_IDENTITY__?.()
      })
    });
    const identity = agreedIdentity(results || [], hostname);
    if (!identity.ok) return identity;
    return {
      ok: true,
      firstName: identity.firstName,
      identityKey: await makeIdentityKey(hostname, identity.studentNumber)
    };
  } catch {
    return { ok: false, error: 'Student identity unavailable' };
  }
}

async function scrapeTabGrades(tabId) {
  const hostname = await readSiasHostname(tabId);
  if (!hostname) return { ok: false, error: 'Grade tables not found' };
  const files = [...IDENTITY_SCRIPT_FILES, 'content/grades-scrape.js'];
  for (const target of [{ tabId, allFrames: true }, { tabId }]) {
    let results;
    try {
      await chrome.scripting.executeScript({ target, files });
      results = await chrome.scripting.executeScript({
        target,
        func: () => ({
          hostname: location.hostname,
          identity: globalThis.__PUPSYNC_SCRAPE_IDENTITY__?.(),
          grades: globalThis.__PUPSYNC_SCRAPE_GRADES__?.()
        })
      });
    } catch {
      continue;
    }

    const frames = (results || [])
      .map((entry) => entry?.result)
      .filter((frame) => frame?.hostname === hostname);
    const candidates = frames.filter((frame) => frame.grades?.ok && frame.grades.semesters?.length);
    if (!candidates.length) {
      return { ok: false, error: frames.find((frame) => frame.grades?.error)?.grades.error ||
        'Grade tables not found' };
    }

    // Identical tables rendered in two frames are one result. Conflicting
    // tables cannot safely be attributed to the current student.
    const contents = JSON.stringify(candidates[0].grades.semesters);
    if (candidates.some((frame) => frame.identity?.ambiguous ||
        JSON.stringify(frame.grades.semesters) !== contents)) {
      return { ok: false, error: 'Conflicting grade tables' };
    }
    const candidate = candidates.find((frame) => frame.identity?.ok) || candidates[0];
    const identity = agreedIdentity(results || [], hostname);
    if (identity.ambiguous) return identity;
    const identityKey = candidate.identity?.ok && identity.ok && target.allFrames
      ? await makeIdentityKey(hostname, identity.studentNumber).catch(() => null)
      : null;
    return { ...candidate.grades, identityKey };
  }
  return { ok: false, error: 'Grade tables not found' };
}
