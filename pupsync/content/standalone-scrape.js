/**
 * SIAS schedule table scrape (uses the injected page-scrape.js reader).
 */
(function () {
  if (typeof globalThis.__PUPSYNC_STANDALONE__ === 'function') return;

  globalThis.__PUPSYNC_STANDALONE__ = function pupsyncStandaloneScrape() {
    const { ok, subjects, termHeader, termHeadingFound, error, tableCount } =
      globalThis.__PUPSYNC_SCRAPE_DOM__();
    return { ok, subjects, termHeader, termHeadingFound, error, tableCount };
  };
})();
