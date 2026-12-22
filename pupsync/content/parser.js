/**
 * Content script: scrape SIAS schedule table and respond to popup messages.
 */
(function () {
  if (
    globalThis.__PUPSYNC_CS__ &&
    typeof globalThis.__PUPSYNC_GET_SCHEDULE__ === 'function'
  ) {
    return;
  }
  globalThis.__PUPSYNC_CS__ = true;

  async function runParse() {
    await SemesterConfig.load();
    return globalThis.__PUPSYNC_SCRAPE_DOM__();
  }

  globalThis.__PUPSYNC_GET_SCHEDULE__ = runParse;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === PUPSYNC.MESSAGE_TYPES.GET_SCHEDULE) {
      runParse().then(sendResponse);
      return true;
    }
    return false;
  });
})();
