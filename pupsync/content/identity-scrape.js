/**
 * Find SIAS student banner: "LAST, FIRST … (YYYY-#####-XX-#)".
 */
(function () {
  if (typeof globalThis.__PUPSYNC_SCRAPE_IDENTITY__ === 'function') return;

  function scrapeIdentity() {
    const parse = globalThis.PUPUtils?.parseSiasStudentName;
    if (typeof parse !== 'function') {
      return { ok: false, error: 'Parser not loaded' };
    }

    const nodes = document.querySelectorAll(
      'h1, h2, h3, h4, p, div, span, td, strong, b, label'
    );
    const containers = new WeakSet();
    let identity = null;
    for (const el of Array.from(nodes).reverse()) {
      if (containers.has(el)) continue;
      const text = (el.textContent || '').trim();
      if (!/\(\d{4}-\d{5}-[A-Za-z]{2}-\d\)$/.test(text)) continue;
      const parsed = parse(text);
      if (!parsed) continue;
      if (identity && (parsed.studentNumber !== identity.studentNumber ||
          parsed.firstName !== identity.firstName || parsed.lastName !== identity.lastName)) {
        return { ok: false, ambiguous: true, error: 'Conflicting student banners' };
      }
      identity = parsed;
      // A wrapper can concatenate a heading or another label with this banner.
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        containers.add(parent);
      }
    }
    // The worker derives an opaque key from the number and discards the source.
    return identity
      ? { ok: true, firstName: identity.firstName, studentNumber: identity.studentNumber }
      : { ok: false, error: 'Student name not found' };
  }

  globalThis.__PUPSYNC_SCRAPE_IDENTITY__ = scrapeIdentity;
})();
