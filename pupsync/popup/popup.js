/**
 * PUPSync popup — state machine, color picker, preview, import.
 */
(function () {
  const state = {
    subjects: [],
    sourceTabId: null,
    sourceSnapshot: null,
    activeOperation: null,
    removableIds: [],
    previewSnapshot: null,
    checkGeneration: 0,
    subjectColors: {},
    subjectChipLabels: {},
    subjectCalendarTitles: {},
    subjectScheduleOverrides: {},
    semesterStart: '',
    semesterEnd: '',
    previewOpen: false,
    scheduleView: 'grid',
    currentView: 'a',
    term: null,
    noClassDates: [],
    gridRenderToken: 0,
    firstName: null,
    identityKey: null,
    gradesStanding: null,
    gradesYears: [],
    chipEditCode: null,
    chipEditMeetingIndex: 0,
    openSchedEditors: new Set(),
    /** { [termKey]: { [eventKey]: eventId } } */
    syncedByTerm: {},
    /** { [termKey]: number } events Remove PUPSync classes would delete, from Google. */
    removableByTerm: {},
    descriptionTemplate: PUPSYNC.DEFAULT_DESCRIPTION_TEMPLATE,
    lastSyncedTerm: '',
    lastSyncedSemesterEnd: '',
    pageKind: 'other',
    lastParse: null,
    lastImportError: '',
    lastCalendarSync: null
  };

  const els = {
    headerBadge: document.getElementById('header-badge'),
    stateA: document.getElementById('state-a'),
    stateB: document.getElementById('state-b'),
    stateC: document.getElementById('state-c'),
    stateD: document.getElementById('state-d'),
    stateE: document.getElementById('state-e'),
    gwaValue: document.getElementById('gwa-value'),
    gwaUnits: document.getElementById('gwa-units'),
    gwaMedal: document.getElementById('gwa-medal'),
    gwaStanding: document.getElementById('gwa-standing'),
    gwaWarnings: document.getElementById('gwa-warnings'),
    gwaSems: document.getElementById('gwa-sems'),
    btnExportGwa: document.getElementById('btn-export-gwa'),
    subjectList: document.getElementById('subject-list'),
    subjectListPanel: document.getElementById('subject-list-panel'),
    subjectListDim: document.getElementById('subject-list-dim'),
    scheduleGridPanel: document.getElementById('schedule-grid-panel'),
    scheduleGridScroll: document.getElementById('schedule-grid-scroll'),
    chipEditPopover: document.getElementById('chip-edit-popover'),
    chipEditTitle: document.getElementById('chip-edit-title'),
    chipEditResetBtn: document.getElementById('chip-edit-reset-btn'),
    chipEditDay: document.getElementById('chip-edit-day'),
    chipEditTimeStart: document.getElementById('chip-edit-time-start'),
    chipEditTimeEnd: document.getElementById('chip-edit-time-end'),
    chipEditInput: document.getElementById('chip-edit-input'),
    chipEditColorSlot: document.getElementById('chip-edit-color-slot'),
    chipEditSave: document.getElementById('chip-edit-save'),
    chipEditCancel: document.getElementById('chip-edit-cancel'),
    viewGrid: document.getElementById('view-grid'),
    viewList: document.getElementById('view-list'),
    semMore: document.getElementById('sem-more'),
    semesterStart: document.getElementById('semester-start'),
    semesterEnd: document.getElementById('semester-end'),
    descTemplate: document.getElementById('desc-template'),
    descReset: document.getElementById('desc-reset'),
    previewPanel: document.getElementById('preview-panel'),
    previewHeader: document.getElementById('preview-header'),
    previewList: document.getElementById('preview-list'),
    btnImport: document.getElementById('btn-import'),
    btnExport: document.getElementById('btn-export'),
    btnPreview: document.getElementById('btn-preview'),
    importError: document.getElementById('import-error'),
    btnSkipped: document.getElementById('btn-skipped'),
    btnReloadSias: document.getElementById('btn-reload-sias'),
    progressLabel: document.getElementById('progress-label'),
    progressFill: document.getElementById('progress-fill'),
    progressTrack: document.getElementById('progress-track'),
    importResultStatus: document.getElementById('import-result-status'),
    successText: document.getElementById('success-text'),
    successTitle: document.getElementById('success-title'),
    siasLink: document.getElementById('sias-link'),
    gradesLink: document.getElementById('grades-link'),
    landingGreeting: document.getElementById('landing-greeting'),
    btnAgain: document.getElementById('btn-again'),
    undoRow: document.getElementById('undo-row'),
    newSemHint: document.getElementById('new-sem-hint'),
    newSemBanner: document.getElementById('new-sem-banner'),
    newSemText: document.getElementById('new-sem-text'),
    btnNewSemImport: document.getElementById('btn-new-sem-import'),
    btnNewSemDismiss: document.getElementById('btn-new-sem-dismiss'),
    reviewAsk: document.getElementById('review-ask'),
    reviewLink: document.getElementById('review-link'),
    reviewDismiss: document.getElementById('review-dismiss'),
    autoOpenToggle: document.getElementById('auto-open-toggle'),
    btnReport: document.getElementById('btn-report'),
    reportPanel: document.getElementById('report-panel'),
    reportText: document.getElementById('report-text'),
    btnCopyReport: document.getElementById('btn-copy-report'),
    btnOpenReport: document.getElementById('btn-open-report'),
    reportStatus: document.getElementById('report-status'),
    btnUndo: document.getElementById('btn-undo'),
    btnUndoLast: document.getElementById('btn-undo-last'),
    undoConfirm: document.getElementById('undo-confirm'),
    undoConfirmText: document.getElementById('undo-confirm-text'),
    btnUndoYes: document.getElementById('btn-undo-yes'),
    btnUndoNo: document.getElementById('btn-undo-no'),
    undoStatus: document.getElementById('undo-status'),
    termDetected: document.getElementById('term-detected'),
    legacyWarning: document.getElementById('legacy-warning'),
    stateAHint: document.getElementById('state-a-hint'),
    homeOverview: document.getElementById('home-overview'),
    homeOvGwaValue: document.getElementById('home-ov-gwa-value'),
    homeOvLatin: document.getElementById('home-ov-latin'),
    homeOvRows: document.getElementById('home-ov-rows'),
    homeOvCounts: document.getElementById('home-ov-counts'),
    homeOvSource: document.getElementById('home-ov-source'),
    landingNotice: document.getElementById('landing-notice'),
    landingNoticeTitle: document.getElementById('landing-notice-title'),
    landingNoticeBody: document.getElementById('landing-notice-body'),
    siasLinkDesc: document.getElementById('sias-link-desc')
  };

  /**
   * Popup UI state that survives a close/reopen: which <details> the user drilled
   * into, scroll position, schedule view, and disclosure toggles. A misclick closes
   * the popup, so reopening should land where they left off.
   * session storage clears on browser restart; falls back to local in the dev harness.
   */
  const UI_STATE_KEY = 'popupUiState';
  const uiStore = chrome.storage.session || chrome.storage.local;
  const ui = {
    openDetails: [],
    scroll: {},
    scheduleView: null,
    previewOpen: false
  };
  let scrollSaveTimer = null;
  /** Ignore scroll events until the restore pass runs, so render-time 0 does not clobber. */
  let uiRestored = false;

  async function loadUiState() {
    try {
      const data = await uiStore.get(UI_STATE_KEY);
      const stored = data?.[UI_STATE_KEY];
      if (!stored || typeof stored !== 'object') return;
      if (Array.isArray(stored.openDetails)) {
        ui.openDetails = stored.openDetails.filter(k => typeof k === 'string');
      }
      if (stored.scheduleView === 'grid' || stored.scheduleView === 'list') {
        ui.scheduleView = stored.scheduleView;
      }
      ui.previewOpen = stored.previewOpen === true;
      for (const view of ['a', 'b', 'c', 'd', 'e']) {
        const top = stored.scroll?.[view];
        if (Number.isFinite(top) && top >= 0) ui.scroll[view] = top;
      }
    } catch {
      /* first run or storage unavailable — defaults are fine */
    }
  }

  function saveUiState() {
    // A toolbar popup can disappear without a blur or unload event.
    uiStore.set({ [UI_STATE_KEY]: { ...ui } }).catch(() => {});
  }

  function captureOpenDetails() {
    ui.openDetails = Array.from(
      document.querySelectorAll('details[data-uikey][open]')
    ).map((d) => d.dataset.uikey);
    saveUiState();
  }

  function restoreOpenDetails() {
    const want = new Set(ui.openDetails || []);
    document.querySelectorAll('details[data-uikey]').forEach((d) => {
      d.open = want.has(d.dataset.uikey);
    });
  }

  function restoreScroll() {
    const top = ui.scroll?.[state.currentView] || 0;
    requestAnimationFrame(() => {
      if (top) {
        (document.scrollingElement || document.documentElement).scrollTop = top;
      }
      uiRestored = true;
    });
  }

  const STATE_A_HINT_DEFAULT =
    'Pick one, then click PUPSync again.';

  function renderLandingGreeting() {
    if (!els.landingGreeting) return;
    els.landingGreeting.textContent = state.firstName
      ? `Hi ${state.firstName}!`
      : 'Hi!';
  }

  function setLandingLinks(tabUrl) {
    let host = 'sis2.pup.edu.ph';
    try {
      if (tabUrl && PUPSYNC.isSiasHostUrl(tabUrl)) {
        host = new URL(tabUrl).hostname;
      }
    } catch {
      /* keep default */
    }
    if (els.siasLink) {
      els.siasLink.href = PUPUtils.siasPathUrlForHost(
        host,
        PUPSYNC.SIAS_SCHEDULE_PATH
      );
    }
    if (els.gradesLink) {
      els.gradesLink.href = PUPUtils.siasPathUrlForHost(
        host,
        PUPSYNC.SIAS_GRADES_PATH
      );
    }
  }

  /**
   * If the active tab is already on SIAS, navigate it in place.
   * Otherwise open a new tab so we don't hijack unrelated pages.
   */
  async function openSiasUrl(url) {
    if (!url) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id != null && PUPSYNC.isSiasHostUrl(tab.url)) {
      await chrome.tabs.update(tab.id, { url });
    } else {
      await chrome.tabs.create({ url });
    }
    // Dev preview reloads via mock tabs API — don't close the preview window.
    if (!window.__PUPSYNC_DEV__) window.close();
  }

  /** Unknown semester: reload the SIAS tab so the page can finish loading, then close. */
  async function reloadSiasTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null || !PUPSYNC.isSiasHostUrl(tab.url)) return;
    await chrome.tabs.reload(tab.id);
    if (!window.__PUPSYNC_DEV__) window.close();
  }

  function onLandingNavClick(e) {
    if (e.defaultPrevented || e.currentTarget.getAttribute('aria-disabled') === 'true') {
      e.preventDefault();
      return;
    }
    // Modified clicks keep browser default (open in new tab / window).
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    void openSiasUrl(e.currentTarget.href);
  }

  async function readIdentityFromTab(tabId) {
    if (!tabId) return null;
    try {
      const result = await chrome.runtime.sendMessage({
        type: PUPSYNC.MESSAGE_TYPES.SCRAPE_IDENTITY,
        tabId
      });
      const { firstName, identityKey } = result || {};
      if (result?.ok && typeof firstName === 'string' && firstName &&
          typeof identityKey === 'string' && /^[0-9a-f]{64}$/.test(identityKey)) {
        return { firstName, identityKey };
      }
    } catch {
      /* Identity is unverified if the tab or worker cannot be reached. */
    }
    return null;
  }

  function studentStorageKey(field) {
    // Cached values from older versions have no verifiable owner.
    return state.identityKey ? `${field}:${state.identityKey}` : null;
  }

  function clearStudentIdentity() {
    state.firstName = null;
    state.identityKey = null;
    state.lastCalendarSync = null;
    state.lastSyncedTerm = '';
    state.lastSyncedSemesterEnd = '';
    renderLandingGreeting();
  }

  async function refreshIdentityFromTab(tabId) {
    const identity = await readIdentityFromTab(tabId);
    state.firstName = identity?.firstName || null;
    state.identityKey = identity?.identityKey || null;
    const key = studentStorageKey(PUPSYNC.STORAGE_KEYS.LAST_CALENDAR_SYNC);
    if (key) {
      const record = (await chrome.storage.local.get(key).catch(() => ({})))[key];
      state.lastSyncedTerm = record?.termKey || '';
      state.lastCalendarSync = record?.timestamp || null;
      state.lastSyncedSemesterEnd = record?.semesterEnd || '';
    }
    renderLandingGreeting();
  }

  async function verifyCurrentIdentity(tabId) {
    const identity = await readIdentityFromTab(tabId);
    return (identity?.identityKey || null) === state.identityKey;
  }

  async function recordStudentSync(termKey, timestamp) {
    state.lastSyncedTerm = termKey;
    state.lastCalendarSync = timestamp;
    state.lastSyncedSemesterEnd = termKey ? state.semesterEnd : '';
    const key = studentStorageKey(PUPSYNC.STORAGE_KEYS.LAST_CALENDAR_SYNC);
    if (!key) return;
    if (termKey && timestamp) {
      const semesterEnd = state.lastSyncedSemesterEnd;
      await chrome.storage.local.set({ [key]: { termKey, timestamp, semesterEnd } }).catch(() => {});
    } else {
      await chrome.storage.local.remove(key).catch(() => {});
    }
  }

  const SIAS_LINK_DESC_DEFAULT = 'To Google Calendar';

  /**
   * Blocking-state banner above the landing actions. Passing null clears it.
   * The only notice today is empty enlistment, where "Import schedule" leads back to
   * the page the student is already on — so the notice also makes that action inert
   * instead of leaving a button that silently does nothing when clicked.
   */
  function setLandingNotice(notice) {
    const inert = !!notice;
    if (els.landingNotice) {
      els.landingNotice.hidden = !inert;
      if (els.landingNoticeTitle) {
        els.landingNoticeTitle.textContent = notice?.title || '';
      }
      if (els.landingNoticeBody) {
        els.landingNoticeBody.textContent = notice?.body || '';
      }
    }
    if (els.siasLink) {
      els.siasLink.classList.toggle('is-inert', inert);
      els.siasLink.setAttribute('aria-disabled', String(inert));
      if (inert) els.siasLink.setAttribute('tabindex', '-1');
      else els.siasLink.removeAttribute('tabindex');
    }
    if (els.siasLinkDesc) {
      els.siasLinkDesc.textContent = inert
        ? 'Nothing to import yet'
        : SIAS_LINK_DESC_DEFAULT;
    }
    // The notice carries the explanation; a duplicate footnote below just adds noise.
    if (els.stateAHint) els.stateAHint.hidden = inert;
  }

  /** Last imported sem has ended: nudge toward importing the new one. */
  function renderNewSemHint() {
    if (!els.newSemHint) return;
    const end = state.lastSyncedSemesterEnd;
    const today = new Date().toISOString().slice(0, 10);
    els.newSemHint.hidden = !(state.lastSyncedTerm && end && end < today);
  }

  /** On the schedule page with a term we have not synced, after syncing an older one. */
  async function renderNewSemBanner() {
    if (!els.newSemBanner) return;
    const key = currentTermKey();
    const dismissalKey = schedulePreferenceKey(PUPSYNC.STORAGE_KEYS.NEW_SEM_DISMISSED);
    const dismissed = dismissalKey
      ? (await chrome.storage.local.get(dismissalKey).catch(() => ({})))[dismissalKey] === true
      : false;
    const show =
      !!state.lastSyncedTerm &&
      !!key &&
      key !== state.lastSyncedTerm &&
      !Object.keys(syncedMapForTerm()).length &&
      !dismissed;
    els.newSemBanner.hidden = !show;
    if (show) {
      els.newSemText.textContent = `New sem. Import ${termLabelForCopy()}? Last sem's classes stay.`;
    }
  }

  function showStateA(hint, notice) {
    if (els.stateAHint) {
      els.stateAHint.textContent = hint || STATE_A_HINT_DEFAULT;
    }
    renderNewSemHint();
    setLandingNotice(notice || null);
    renderLandingGreeting();
    showView('a');
  }

  /**
   * The schedule page loaded fine, the table is just empty — nothing is enlisted yet.
   * The term is already on the scrape payload even on this path, so name it.
   * displayLabel, not shortLabel: shortLabel drops the word "Semester" for badge use.
   */
  function emptyEnlistmentNotice(result) {
    const term =
      result?.term ||
      (result?.termHeader
        ? SemesterConfig.buildTermInfo(result.termHeader) ||
          PUPUtils.buildTermInfo(result.termHeader)
        : null);
    const label = term?.displayLabel || term?.shortLabel || '';
    return {
      title: 'No enlisted subjects yet',
      body: label
        ? `${label} has no classes posted yet. They'll show here once enlistment posts them. No need to refresh.`
        : "No classes posted yet. They'll show here once enlistment posts them. No need to refresh."
    };
  }

  function hideHomeOverview() {
    if (els.homeOverview) els.homeOverview.hidden = true;
  }

  function latinLineFromCache(cache) {
    if (!cache) return '';
    if (cache.tier) return `On track: ${cache.tier} (estimate)`;
    if (cache.qualifiesTier && cache.disqualified) {
      return `GWA fits ${cache.qualifiesTier}. Open Grades for details.`;
    }
    if (cache.gwa != null) return 'Open Grades for honors details';
    return '';
  }

  function renderHomeOverviewCard(cache) {
    if (!els.homeOverview) return;
    const gwa = cache?.gwa;
    if (gwa == null || !Number.isFinite(Number(gwa))) {
      hideHomeOverview();
      return;
    }

    els.homeOverview.hidden = false;
    if (els.homeOvGwaValue) {
      els.homeOvGwaValue.textContent = Number(gwa).toFixed(2);
    }

    const latin = latinLineFromCache(cache);
    if (els.homeOvLatin) {
      if (latin) {
        els.homeOvLatin.hidden = false;
        els.homeOvLatin.textContent = latin;
      } else {
        els.homeOvLatin.hidden = true;
        els.homeOvLatin.textContent = '';
      }
    }

    const rows = [];
    const units =
      cache.unitsCounted != null
        ? cache.unitsCounted
        : cache.unitsEarned != null
          ? cache.unitsEarned
        : cache.totalUnits != null
          ? String(cache.totalUnits)
          : null;
    if (units) {
      rows.push(
        `<div class="home-ov-row"><span class="k">Units counted in GWA</span><span class="v">${escapeHtml(String(units))}</span></div>`
      );
    }
    if (cache.subjectsAsOf) {
      rows.push(
        `<div class="home-ov-row"><span class="k">Subjects as of</span><span class="v">${escapeHtml(cache.subjectsAsOf)}</span></div>`
      );
    }
    if (els.homeOvRows) {
      els.homeOvRows.hidden = rows.length === 0;
      els.homeOvRows.innerHTML = rows.join('');
    }

    const hasCounts =
      cache.enrolled != null || cache.dropped != null || cache.failed != null;
    if (els.homeOvCounts) {
      if (hasCounts) {
        els.homeOvCounts.hidden = false;
        els.homeOvCounts.innerHTML = `
            <div class="home-ov-count"><div class="n">${cache.enrolled != null ? cache.enrolled : '–'}</div><div class="t">Subjects</div></div>
            <div class="home-ov-count"><div class="n">${cache.dropped != null ? cache.dropped : '–'}</div><div class="t">Dropped</div></div>
            <div class="home-ov-count"><div class="n">${cache.failed != null ? cache.failed : '–'}</div><div class="t">Failed</div></div>`;
      } else {
        els.homeOvCounts.hidden = true;
        els.homeOvCounts.innerHTML = '';
      }
    }

    if (els.homeOvSource) {
      const syncTime = cache.savedAt
        ? PUPUtils.formatLastSyncTime(cache.savedAt)
        : null;
      if (syncTime) {
        els.homeOvSource.textContent = `Updated ${syncTime}`;
        try {
          const d = new Date(cache.savedAt);
          if (!isNaN(d.getTime())) {
            els.homeOvSource.title = `Last grades sync: ${d.toLocaleString()}`;
          }
        } catch {
          /* ignore */
        }
      } else {
        els.homeOvSource.textContent =
          'From your last Grades visit';
        els.homeOvSource.removeAttribute('title');
      }
    }
  }

  async function readLastGradesCache() {
    const key = studentStorageKey(PUPSYNC.STORAGE_KEYS.LAST_GRADES);
    if (!key) return null;
    try {
      const data = await chrome.storage.local.get(key);
      return data[key] || null;
    } catch {
      return null;
    }
  }

  async function writeLastGradesCache(snapshot) {
    const key = studentStorageKey(PUPSYNC.STORAGE_KEYS.LAST_GRADES);
    if (!key || !snapshot) return;
    try {
      await chrome.storage.local.set({
        [key]: { ...snapshot, savedAt: new Date().toISOString() }
      });
    } catch {
      /* Live grades can still be displayed. */
    }
  }

  async function showHomeHub(tabId) {
    hideHomeOverview();
    const cache = await readLastGradesCache();
    if (state.identityKey && !(await verifyCurrentIdentity(tabId))) {
      clearStudentIdentity();
    }
    showStateA();
    if (state.identityKey && cache?.gwa != null) renderHomeOverviewCard(cache);
    restoreScroll();
  }

  function showView(view) {
    if (state.currentView === 'd' && view !== 'd') {
      els.importResultStatus.textContent = '';
    }
    state.currentView = view;
    updatePopupWidth();
    els.stateA.hidden = view !== 'a';
    els.stateB.hidden = view !== 'b';
    els.stateC.hidden = view !== 'c';
    els.stateD.hidden = view !== 'd';
    if (els.stateE) els.stateE.hidden = view !== 'e';
    const count = PUPUtils.subjectCountText(state.subjects.length);
    const subjectBadge = state.term?.shortLabel ? `${count} · ${state.term.shortLabel}` : count;
    const badges = {
      a: 'Welcome',
      b: subjectBadge,
      c: 'Importing…',
      d: 'Done',
      e: 'GWA'
    };
    els.headerBadge.textContent = badges[view] || 'PUPSync';
  }

  async function loadStorage() {
    const key = PUPSYNC.STORAGE_KEYS.AUTO_OPEN_ENABLED;
    const data = await chrome.storage.local.get(key);
    if (els.autoOpenToggle) els.autoOpenToggle.checked = data[key] !== false;
    renderLandingGreeting();
    renderTermLabel();
    updateSyncButtonLabel();
  }

  function schedulePreferenceKey(field) {
    const termKey = currentTermKey();
    return termKey ? studentStorageKey(`${field}:${termKey}`) : null;
  }

  async function saveSchedulePreference(field, value) {
    const key = schedulePreferenceKey(field);
    if (key) await chrome.storage.local.set({ [key]: value }).catch(() => {});
  }

  async function loadSchedulePreferences() {
    const fields = {
      subjectColors: PUPSYNC.STORAGE_KEYS.SUBJECT_COLORS,
      subjectChipLabels: PUPSYNC.STORAGE_KEYS.SUBJECT_CHIP_LABELS,
      subjectCalendarTitles: PUPSYNC.STORAGE_KEYS.SUBJECT_CALENDAR_TITLES,
      subjectScheduleOverrides: PUPSYNC.STORAGE_KEYS.SUBJECT_SCHEDULE_OVERRIDES,
      descriptionTemplate: PUPSYNC.STORAGE_KEYS.EVENT_DESCRIPTION_TEMPLATE,
      semesterStart: PUPSYNC.STORAGE_KEYS.SEMESTER_START,
      semesterEnd: PUPSYNC.STORAGE_KEYS.SEMESTER_END
    };
    if (state.identityKey && !(await verifyCurrentIdentity(state.sourceTabId))) {
      clearStudentIdentity();
    }
    if (state.identityKey && currentTermKey()) {
      const keys = Object.fromEntries(Object.entries(fields).map(([field, key]) =>
        [field, schedulePreferenceKey(key)]
      ));
      const data = await chrome.storage.local.get(Object.values(keys)).catch(() => ({}));
      for (const [field, key] of Object.entries(keys)) {
        if (data[key] != null) state[field] = data[key];
      }
    }
    els.semesterStart.value = state.semesterStart;
    els.semesterEnd.value = state.semesterEnd;
    if (els.descTemplate) els.descTemplate.value = state.descriptionTemplate;
  }

  function saveColors() {
    return saveSchedulePreference(PUPSYNC.STORAGE_KEYS.SUBJECT_COLORS, state.subjectColors);
  }

  function saveChipLabels() {
    return saveSchedulePreference(PUPSYNC.STORAGE_KEYS.SUBJECT_CHIP_LABELS, state.subjectChipLabels);
  }

  function saveCalendarTitles() {
    return saveSchedulePreference(PUPSYNC.STORAGE_KEYS.SUBJECT_CALENDAR_TITLES, state.subjectCalendarTitles);
  }

  function saveScheduleOverrides() {
    return saveSchedulePreference(
      PUPSYNC.STORAGE_KEYS.SUBJECT_SCHEDULE_OVERRIDES,
      state.subjectScheduleOverrides
    );
  }

  /** Stable key for the current term, shared with the service worker. '' when unknown. */
  function currentTermKey() {
    return PUPCalendarSync.buildTermKey(state.term);
  }

  /** Synced events for the current term only. */
  function syncedMapForTerm() {
    return state.syncedByTerm[currentTermKey()] || {};
  }

  /** Subjects with schedule & calendarTitle overrides applied (import + preview). */
  function subjectsForCalendar() {
    const active = state.subjects.filter((s) => !s.excluded && !s.parseError);
    const withOverrides = PUPUtils.applyAllScheduleOverrides(
      active,
      state.subjectScheduleOverrides
    );
    return withOverrides.map((s) => {
      const custom = String(
        state.subjectCalendarTitles[PUPUtils.subjectKey(s)] || ''
      ).trim();
      if (!custom) return s;
      return { ...s, calendarTitle: custom };
    });
  }

  async function saveSemester() {
    state.semesterStart = els.semesterStart.value;
    state.semesterEnd = els.semesterEnd.value;
    const startKey = schedulePreferenceKey(PUPSYNC.STORAGE_KEYS.SEMESTER_START);
    const endKey = schedulePreferenceKey(PUPSYNC.STORAGE_KEYS.SEMESTER_END);
    if (startKey && endKey) {
      await chrome.storage.local.set({
        [startKey]: state.semesterStart,
        [endKey]: state.semesterEnd
      }).catch(() => {});
    }
  }

  /**
   * No readable semester: sync and undo would be refused, so say so up front,
   * hide the guessed dates and turn off Import, Preview and Remove.
   */
  function applyTermGate() {
    const unknown = !currentTermKey();
    if (els.btnImport) {
      els.btnImport.disabled = unknown;
      // Reload is the one primary while the semester is unreadable.
      els.btnImport.hidden = unknown;
    }
    if (els.btnReloadSias) els.btnReloadSias.hidden = !unknown;
    if (els.btnPreview) {
      els.btnPreview.disabled = unknown;
      els.btnPreview.hidden = unknown;
    }
    if (els.btnUndo) els.btnUndo.disabled = unknown;
    if (els.semMore) {
      els.semMore.hidden = unknown;
      if (unknown) els.semMore.open = false;
    }
    if (unknown && state.previewOpen) setPreviewOpen(false);
    syncSecondaryRow();
    return unknown;
  }

  /** No empty strip: hide the Preview / Remove line when both are hidden. */
  function syncSecondaryRow() {
    const row = els.btnPreview?.closest('.secondary-row');
    if (!row) return;
    row.hidden = Boolean(els.btnPreview.hidden && (!els.undoRow || els.undoRow.hidden));
  }

  function renderTermLabel() {
    if (!els.termDetected) return;
    const unknown = applyTermGate();
    els.termDetected.classList.toggle('term-unknown', unknown);
    if (unknown) {
      // Shown in the error tone above the actions, not in the term line.
      els.termDetected.hidden = true;
      els.termDetected.textContent = '';
      showTermError();
      return;
    }
    if (els.importError?.dataset.kind === 'term') clearImportError();
    const start = state.semesterStart || els.semesterStart?.value || '';
    const end = state.semesterEnd || els.semesterEnd?.value || '';
    const range = start && end ? `${start} to ${end}` : '';
    const n = state.noClassDates?.length || 0;
    const exclusion =
      state.term?.schoolYearCode != null
        ? n
          ? ` · ${n} no-class days`
          : ' · no holidays listed'
        : '';
    if (state.term?.displayLabel) {
      els.termDetected.hidden = false;
      els.termDetected.textContent = range
        ? `${range}${exclusion}`
        : `${state.term.displayLabel}${exclusion}`;
    } else if (range) {
      els.termDetected.hidden = false;
      els.termDetected.textContent = `Semester · ${range}`;
    } else {
      els.termDetected.hidden = true;
      els.termDetected.textContent = '';
    }
    if (['builtin', 'csv-rule'].includes(state.term?.dateSource)) {
      els.termDetected.textContent += ' · Estimated dates. Check before importing.';
    }
  }

  function refreshNoClassDates(term) {
    const t = term || state.term;
    if (!t?.schoolYearCode) {
      state.noClassDates = [];
      return;
    }
    state.noClassDates = SemesterConfig.lookupNoClassDates(
      t.schoolYearCode,
      t.semester
    );
    if (!state.noClassDates.length) {
      console.warn(
        '[PUPSync] No no-class dates for',
        t.schoolYearCode,
        t.semester
      );
    }
  }

  function clearImportError() {
    if (!els.importError) return;
    els.importError.hidden = true;
    els.importError.textContent = '';
    delete els.importError.dataset.kind;
    // An unreadable semester stays on screen until the page gives one.
    if (state.subjects?.length && !currentTermKey()) showTermError();
  }

  const TERM_ERROR_TITLE = 'Semester not found.';
  const TERM_ERROR_TEXT = 'Refresh your SIAS schedule (F5) and open PUPSync again.';

  function showTermError() {
    showImportError(TERM_ERROR_TEXT, TERM_ERROR_TITLE);
    if (els.importError) els.importError.dataset.kind = 'term';
  }

  const ERROR_ICON =
    '<svg class="import-error-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.5 2.5 20h19L12 3.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.1" fill="currentColor"/></svg>';

  /** Inline error above the actions: outlined triangle, optional bold title, then the message. */
  function showImportError(message, title = '') {
    if (!els.importError) {
      alert(title ? `${title} ${message}` : message);
      return;
    }
    els.importError.hidden = false;
    delete els.importError.dataset.kind;
    els.importError.innerHTML = `${ERROR_ICON}<span class="import-error-text">${
      title ? `<strong>${escapeHtml(title)}</strong> ` : ''
    }${escapeHtml(String(message || ''))}</span>`;
  }

  async function applyTerm(term) {
    if (!term?.semesterStart || !term?.semesterEnd) return;
    state.term = term;
    state.semesterStart = term.semesterStart;
    state.semesterEnd = term.semesterEnd;
    els.semesterStart.value = term.semesterStart;
    els.semesterEnd.value = term.semesterEnd;
    refreshNoClassDates(term);
    renderTermLabel();
  }

  function getActiveSubjects() {
    const active = state.subjects.filter((s) => !s.excluded && !s.parseError);
    return PUPUtils.applyAllScheduleOverrides(
      active,
      state.subjectScheduleOverrides
    );
  }

  function getColorLabel(code) {
    return state.subjectColors[code] || PUPSYNC.DEFAULT_COLOR_LABEL;
  }

  function colorSeed() {
    return (
      state.term?.shortLabel ||
      state.term?.schoolYearCode ||
      'pupsync'
    );
  }

  function ensureAutoColors() {
    const next = PUPUtils.autoAssignSubjectColors(
      state.subjects,
      state.subjectColors,
      colorSeed()
    );
    const changed =
      Object.keys(next).length !== Object.keys(state.subjectColors).length ||
      Object.keys(next).some((k) => next[k] !== state.subjectColors[k]);
    state.subjectColors = next;
    return changed;
  }

  function updatePopupWidth() {
    // Chrome extension popups do not shrink after they grow. Once the week grid
    // widens the window, keep popup-wide for List (and import/success) in this
    // open so content fills the frame instead of a blank right column.
    const onGrid = state.scheduleView === 'grid';
    const onScheduleFlow =
      state.currentView === 'b' ||
      state.currentView === 'c' ||
      state.currentView === 'd';

    if (onScheduleFlow && onGrid) {
      state.popupLockedWide = true;
    }

    const wide = onScheduleFlow && (onGrid || !!state.popupLockedWide);
    document.body.classList.toggle('popup-wide', wide);
  }

  function setPreviewOpen(open) {
    // The preview is built from the semester dates, so not without a semester.
    if (open && !currentTermKey()) open = false;
    state.previewOpen = open;
    els.previewPanel.hidden = !open;
    if (open) renderPreview();
    els.btnPreview.textContent = open ? 'Hide preview' : 'Preview';
    els.btnPreview.setAttribute('aria-expanded', String(open));
  }

  /** Reapply the disclosures the user had open before the popup closed. */
  function restoreScheduleDisclosures() {
    if (ui.previewOpen) setPreviewOpen(true);
    restoreOpenDetails();
    // Saved state never reopens dates or the preview for an unreadable semester.
    applyTermGate();
    restoreScroll();
  }

  function setScheduleView(view) {
    state.scheduleView = view;
    ui.scheduleView = view;
    saveUiState();
    const isGrid = view === 'grid';
    if (!isGrid) hideChipEditPopover();
    if (els.scheduleGridPanel) els.scheduleGridPanel.hidden = !isGrid;
    if (els.subjectListPanel) els.subjectListPanel.hidden = isGrid;
    if (els.viewGrid) {
      els.viewGrid.classList.toggle('active', isGrid);
      els.viewGrid.setAttribute('aria-selected', String(isGrid));
    }
    if (els.viewList) {
      els.viewList.classList.toggle('active', !isGrid);
      els.viewList.setAttribute('aria-selected', String(!isGrid));
    }
    updatePopupWidth();
    if (isGrid) renderScheduleGrid();
  }

  /** Match the on-screen week panel — never bake a taller bitmap than the viewport. */
  function gridExportSize() {
    const el = els.scheduleGridScroll;
    const rect =
      state.scheduleView === 'grid' ? el?.getBoundingClientRect() : null;
    const width = Math.round(Math.max(rect?.width || 0, 600));
    const height = Math.round(Math.max(rect?.height || 0, 280));
    return { width, height };
  }

  function buildWeekModelForPanel() {
    const subjects = getActiveSubjects();
    const { width: exportW, height: exportH } = gridExportSize();
    const chrome = PUPGridImage.exportChromeHeight();
    const chipOpts = {
      subjectChipLabels: state.subjectChipLabels,
      subjectScheduleOverrides: state.subjectScheduleOverrides
    };
    const probe = PUPUtils.buildWeekGridModel(subjects, state.subjectColors, {
      pxPerMin: 1,
      ...chipOpts
    });
    const pxPerMin = Math.max(
      0.4,
      (exportH - chrome) / Math.max(probe.spanMin, 60)
    );
    const model = PUPUtils.buildWeekGridModel(subjects, state.subjectColors, {
      pxPerMin,
      ...chipOpts
    });
    return {
      model,
      width: exportW,
      height: chrome + model.totalHeight
    };
  }

  async function renderScheduleGrid() {
    if (!els.scheduleGridScroll) return;
    const token = ++state.gridRenderToken;
    els.scheduleGridScroll.classList.add('is-rendering');
    if (els.chipEditPopover?.hidden !== false) hideChipEditPopover();

    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r))
    );

    try {
      const { model, width, height } = buildWeekModelForPanel();
      if (token !== state.gridRenderToken) return;
      const n = new Set(model.blocks.map((b) => b.subjectKey)).size;
      PUPGridImage.mountWeekGrid(els.scheduleGridScroll, model, {
        width,
        height,
        ariaLabel: `Schedule for ${n} subject${n === 1 ? '' : 's'}`
      });
      wireWeekGridChipEditing();
    } catch (err) {
      console.error('[PUPSync] week grid failed', err);
      if (token === state.gridRenderToken) {
        els.scheduleGridScroll.replaceChildren();
        els.scheduleGridScroll.setAttribute(
          'aria-label',
          'Could not render schedule preview'
        );
      }
    } finally {
      if (token === state.gridRenderToken) {
        els.scheduleGridScroll.classList.remove('is-rendering');
      }
    }
  }

  function subjectForKey(key) {
    return state.subjects.find((s) => (PUPUtils.subjectKey(s)) === key);
  }

  function gridBlockFor(key, meetingIdx) {
    const svg = els.scheduleGridScroll?.querySelector('svg');
    const byKey = svg?.querySelector(
      `g.schedule-block[data-subject-key="${CSS.escape(key)}"][data-meeting-index="${meetingIdx}"]`
    );
    if (byKey) return byKey;
    const subject = subjectForKey(key);
    return svg?.querySelector(
      `g.schedule-block[data-code="${CSS.escape(subject?.subjectCode || key)}"][data-meeting-index="${meetingIdx}"]`
    );
  }

  function hideChipEditPopover(restoreFocus = false) {
    if (!els.chipEditPopover) return;
    const key = state.chipEditCode;
    const meetingIdx = state.chipEditMeetingIndex ?? 0;
    els.chipEditPopover.hidden = true;
    state.chipEditCode = null;
    if (restoreFocus) gridBlockFor(key, meetingIdx)?.focus();
  }

  async function commitChipEditFromPopover(save) {
    const code = state.chipEditCode;
    if (!els.chipEditInput) {
      hideChipEditPopover();
      return;
    }
    if (save && code) {
      const maxLen = PUPSYNC.CHIP_LABEL_MAX_LENGTH || 12;
      const next = els.chipEditInput.value.trim().slice(0, maxLen);
      const day = els.chipEditDay.value;
      const start = els.chipEditTimeStart.value;
      const end = els.chipEditTimeEnd.value;
      if (!start || !end || PUPUtils.timeToMinutes(start) >= PUPUtils.timeToMinutes(end)) {
        els.chipEditTimeEnd.setCustomValidity('End time must be after start time.');
        els.chipEditTimeEnd.reportValidity();
        els.chipEditTimeEnd.focus();
        return false;
      }
      els.chipEditTimeEnd.setCustomValidity('');
      const subject = subjectForKey(code);
      if (!subject) return false;
      const meetingIdx = state.chipEditMeetingIndex ?? 0;
      const overrides = state.subjectScheduleOverrides[code] || {};
      const rawM = PUPUtils.getSubjectMeetings(subject)[meetingIdx];
      const matchesRaw = rawM?.day === day && rawM?.time?.start === start && rawM?.time?.end === end;
      PUPUtils.setMeetingOverride(subject, overrides, meetingIdx, matchesRaw ? null : { day, start, end });
      if (Object.keys(overrides).length) state.subjectScheduleOverrides[code] = overrides;
      else delete state.subjectScheduleOverrides[code];
      if (next) state.subjectChipLabels[code] = next;
      else delete state.subjectChipLabels[code];
      await Promise.all([saveChipLabels(), saveScheduleOverrides()]);
      document
        .querySelectorAll('.chip-label-input')
        .forEach((input) => {
          const row = input.closest('.subject-row');
          if ((row?.dataset.subjectKey || row?.dataset.code) === code) input.value = next;
        });
    }
    hideChipEditPopover();
    if (save && code) {
      await renderSubjects();
    }
    gridBlockFor(code, state.chipEditMeetingIndex ?? 0)?.focus();
    return true;
  }

  /**
   * Repaint a subject's blocks in place. A full renderScheduleGrid() would
   * remount the SVG and close the popover the user is still picking in.
   */
  function paintBlocksInPlace(code, hex) {
    const foreground = PUPGridImage.textColorForHex(hex);
    els.scheduleGridScroll
      ?.querySelectorAll(`g.schedule-block[data-subject-key="${CSS.escape(code)}"]`)
      .forEach((block) => {
        block.querySelector('rect')?.setAttribute('fill', hex);
        block.querySelectorAll('text').forEach((line) => line.setAttribute('fill', foreground));
      });
  }

  /** Write a color from any surface: state, storage, grid, list chip, preview. */
  async function setSubjectColor(code, value, { repaintInPlace = false } = {}) {
    state.subjectColors[code] = value;
    await saveColors();
    if (repaintInPlace) paintBlocksInPlace(code, PUPUtils.resolveColor(value).hex);
    else renderScheduleGrid();
    document.querySelectorAll('.subject-row').forEach((row) => {
      if ((row.dataset.subjectKey || row.dataset.code) !== code) return;
      const field = row.querySelector('.color-field');
      if (field) updateColorChip(field, value);
    });
    if (state.previewOpen) renderPreview();
  }

  function wireChipEditColor() {
    if (!els.chipEditColorSlot) return;
    els.chipEditColorSlot.innerHTML = buildColorPanelHtml(
      PUPSYNC.DEFAULT_COLOR_LABEL
    );
    wireColorPanel(els.chipEditColorSlot, (value) => {
      const code = state.chipEditCode;
      if (code) setSubjectColor(code, value, { repaintInPlace: true });
    });
  }

  function positionChipEditPopover(anchorEl) {
    if (!els.chipEditPopover || !els.scheduleGridPanel) return;
    const panelRect = els.scheduleGridPanel.getBoundingClientRect();
    const rect = (
      anchorEl?.querySelector?.('rect') || anchorEl
    )?.getBoundingClientRect?.();
    if (rect) {
      const width = Math.min(
        Math.max(rect.width, 240),
        Math.max(panelRect.width - 16, 120)
      );
      const left = Math.max(
        8,
        Math.min(rect.left - panelRect.left, panelRect.width - width - 8)
      );
      els.chipEditPopover.style.left = `${left}px`;
      els.chipEditPopover.style.width = `${width}px`;
      els.chipEditPopover.style.top = `${Math.max(8, rect.top - panelRect.top)}px`;
      els.chipEditPopover.hidden = false;
      const height = els.chipEditPopover.offsetHeight;
      const top = Math.max(
        8,
        Math.min(rect.top - panelRect.top, panelRect.height - height - 8)
      );
      els.chipEditPopover.style.top = `${top}px`;
    } else {
      els.chipEditPopover.style.left = '12px';
      els.chipEditPopover.style.top = '12px';
      els.chipEditPopover.style.width = '240px';
    }
  }

  function openChipEditPopover(code, currentLabel, anchorEl, meetingIndex = 0) {
    if (!els.chipEditPopover || !els.chipEditInput || !els.scheduleGridPanel) {
      return;
    }
    const maxLen = PUPSYNC.CHIP_LABEL_MAX_LENGTH || 12;
    state.chipEditCode = code;
    state.chipEditMeetingIndex = Number(meetingIndex) || 0;

    const subject = subjectForKey(code);
    const rawMeetings = PUPUtils.getSubjectMeetings(subject);
    const rawM = rawMeetings[state.chipEditMeetingIndex] || rawMeetings[0];

    const override = PUPUtils.meetingOverride(
      subject, state.subjectScheduleOverrides[code], state.chipEditMeetingIndex
    );
    const currDay = override?.day || rawM?.day || 'Monday';
    const currStart = override?.start || rawM?.time?.start || '07:30';
    const currEnd = override?.end || rawM?.time?.end || '10:30';

    if (els.chipEditTitle) {
      const typeLabel = rawM?.type || 'Class';
      els.chipEditTitle.textContent = `${subject?.subjectCode || code} · ${typeLabel}`;
    }
    if (els.chipEditDay) els.chipEditDay.value = currDay;
    if (els.chipEditTimeStart) els.chipEditTimeStart.value = currStart;
    if (els.chipEditTimeEnd) els.chipEditTimeEnd.value = currEnd;
    if (els.chipEditResetBtn) {
      els.chipEditResetBtn.hidden = !override;
    }

    els.chipEditInput.maxLength = maxLen;
    els.chipEditInput.value = (
      state.subjectChipLabels[code] ||
      currentLabel ||
      ''
    ).slice(0, maxLen);

    els.chipEditColorSlot
      ?.querySelector('.color-panel')
      ?.__setValue?.(state.subjectColors[code]);

    positionChipEditPopover(anchorEl);
    els.chipEditPopover.hidden = false;
    els.chipEditDay.focus();
  }

  function resetMeetingScheduleFromPopover() {
    const code = state.chipEditCode;
    const meetingIdx = state.chipEditMeetingIndex ?? 0;
    if (!code) return;
    const subject = subjectForKey(code);
    const rawMeetings = PUPUtils.getSubjectMeetings(subject);
    const rawM = rawMeetings[meetingIdx] || rawMeetings[0];

    if (rawM) {
      if (els.chipEditDay) els.chipEditDay.value = rawM.day;
      if (els.chipEditTimeStart) {
        els.chipEditTimeStart.value = rawM.time?.start || '';
      }
      if (els.chipEditTimeEnd) {
        els.chipEditTimeEnd.value = rawM.time?.end || '';
      }
    }
    if (els.chipEditResetBtn) els.chipEditResetBtn.hidden = true;

    els.chipEditDay.focus();
  }

  function wireWeekGridChipEditing() {
    const svg = els.scheduleGridScroll?.querySelector('svg');
    svg?.querySelectorAll('g.schedule-block').forEach((g) => {
      const activate = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!els.chipEditPopover.hidden && !(await commitChipEditFromPopover(true))) return;
        const code = g.getAttribute('data-subject-key') || g.getAttribute('data-code');
        const meetingIndex = parseInt(
          g.getAttribute('data-meeting-index') || '0',
          10
        );
        if (!code) return;
        openChipEditPopover(
          code,
          g.getAttribute('data-label') || '',
          gridBlockFor(code, meetingIndex) || g,
          meetingIndex
        );
      };
      g.addEventListener('click', (e) => { void activate(e); });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') void activate(e);
      });
    });
  }

  function buildPreviewEvents() {
    return PUPUtils.buildCalendarEvents(
      subjectsForCalendar(),
      state.semesterStart,
      state.semesterEnd,
      state.subjectColors,
      state.noClassDates,
      { descriptionTemplate: state.descriptionTemplate }
    );
  }

  async function saveDescriptionTemplate(value) {
    state.descriptionTemplate = PUPUtils.normalizeDescriptionTemplate(value);
    await saveSchedulePreference(
      PUPSYNC.STORAGE_KEYS.EVENT_DESCRIPTION_TEMPLATE,
      state.descriptionTemplate
    );
    if (state.previewOpen) renderPreview();
  }

  function updateSyncButtonLabel() {
    if (!els.btnImport) return;
    const active = getActiveSubjects();
    const syncedMap = syncedMapForTerm();
    const hasAnySynced = active.some((s) => {
      const code = PUPCalendarSync.normalizeSubjectCode(s.subjectCode);
      return Object.keys(syncedMap).some((k) => k.startsWith(`${code}__`));
    });
    els.btnImport.textContent = hasAnySynced
      ? 'Update Calendar'
      : 'Import to Calendar';
    applyTermGate();
    renderUndoRow();
  }

  /** Warn only: PUPSync never touches these untagged older events. */
  function renderLegacyWarning(count) {
    if (!els.legacyWarning) return;
    const text = PUPUtils.legacyWarningText(count);
    els.legacyWarning.hidden = !text;
    els.legacyWarning.textContent = text;
  }

  function termLabelForCopy() {
    return state.term?.shortLabel || 'this semester';
  }

  /**
   * How many events undo would delete for this term, as last counted from
   * Google, or null if not counted yet. The local map is not used for this:
   * it also holds v0.2.3 events that undo leaves alone until they are adopted.
   */
  function removableCountForTerm() {
    const n = state.removableByTerm[currentTermKey()];
    return typeof n === 'number' ? n : null;
  }

  function renderUndoRow() {
    if (!els.undoRow) return;
    const known = removableCountForTerm();
    const hasAny = known != null ? known > 0 : Object.keys(syncedMapForTerm()).length > 0;
    els.undoRow.hidden = !hasAny || !els.undoConfirm.hidden;
    syncSecondaryRow();
  }

  // Both removal flows freeze the exact targets shown for review. A fresh
  // Calendar listing in the worker must still match them before any writes.
  let removalReview = null;
  function openUndoConfirm(drops = null, fromResult = false) {
    if (removalReview || state.activeOperation || !currentTermKey()) return;
    const ids = drops ? drops.map(event => event.id) : [...state.removableIds];
    if (!ids.length) {
      showImportError('The Calendar list changed. Reopen PUPSync to check it again.');
      return;
    }
    removalReview = { ids, termKey: currentTermKey(), drops, fromResult };
    els.undoConfirmText.textContent = drops
      ? `${ids.length} Calendar event${ids.length === 1 ? ' is' : 's are'} missing from ${termLabelForCopy()}. Only remove these if you dropped the classes. If SIAS is loading, cancel and reopen PUPSync.`
      : PUPUtils.undoConfirmText(ids.length, termLabelForCopy());
    const list = document.getElementById('removal-targets');
    list.hidden = !drops;
    list.replaceChildren(...(drops || []).map(event => {
      const row = document.createElement('li');
      row.textContent = event.summary || event.subjectCode;
      return row;
    }));
    els.btnUndoYes.textContent = drops ? 'Remove and sync' : 'Remove all';
    els.undoStatus.hidden = true;
    els.undoConfirm.hidden = false;
    els.undoRow.hidden = true;
    syncSecondaryRow();
    setConfirming(true);
    els.btnUndoNo.focus();
  }

  function closeUndoConfirm(restore = true) {
    const review = removalReview;
    removalReview = null;
    els.undoConfirm.hidden = true;
    setConfirming(false);
    renderUndoRow();
    if (!restore || !review) return;
    if (review.fromResult) {
      showView('d');
      els.btnUndoLast.focus();
    } else {
      (review.drops ? els.btnImport : els.btnUndo).focus();
    }
  }

  /** While the remove confirm is open, Remove is the only filled button. */
  function setConfirming(on) {
    els.undoConfirm.closest('.actions')?.classList.toggle('is-confirming', on);
  }

  async function removeTermEvents() {
    const review = removalReview;
    if (!review || review.termKey !== currentTermKey() || els.btnUndoYes.disabled) return;
    if (review.drops) {
      closeUndoConfirm(false);
      await startImport(review.ids);
      return;
    }
    els.btnUndoYes.disabled = true;
    els.btnUndoNo.disabled = true;
    if (!(await sourceStillMatches())) {
      els.btnUndoYes.disabled = els.btnUndoNo.disabled = false;
      closeUndoConfirm(false);
      els.btnImport.focus();
      return;
    }
    ++state.checkGeneration;
    els.btnUndoYes.textContent = 'Removing…';
    chrome.runtime.sendMessage(
      {
        type: PUPSYNC.MESSAGE_TYPES.REMOVE_TERM_EVENTS,
        confirmedIds: review.ids,
        term: state.term,
        semesterStart: state.semesterStart,
        semesterEnd: state.semesterEnd
      },
      (res) => {
        els.btnUndoYes.disabled = false;
        els.btnUndoNo.disabled = false;
        closeUndoConfirm(false);
        els.btnImport.focus();
        els.undoStatus.hidden = false;
        els.undoStatus.classList.remove('is-ok');
        if (chrome.runtime.lastError || !res?.ok || (res.termKey && res.termKey !== review.termKey)) {
          checkProactiveCalendarSync();
          els.undoStatus.textContent = `Couldn't remove classes: ${
            chrome.runtime.lastError?.message || res?.error || 'unknown error'
          }`;
          renderUndoRow();
          return;
        }
        const n = (res.removed || 0) + (res.alreadyGone || 0);
        let done = n
          ? `Removed ${n} class event${n === 1 ? '' : 's'}.`
          : 'No PUPSync classes for this sem.';
        if (res.storageWarning) done += ' ' + res.storageWarning;
        state.removableIds = [];
        state.previewSnapshot = PUPCalendarSync.previewSnapshot({ matched: {}, adoptable: {}, duplicates: [], ambiguous: [] });
        if (state.lastSyncedTerm === review.termKey) void recordStudentSync('', null);
        els.undoStatus.classList.add('is-ok');
        els.undoStatus.innerHTML = `<svg class="undo-status-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${escapeHtml(done)}</span>`;
        const next = { ...state.syncedByTerm };
        delete next[currentTermKey()];
        state.syncedByTerm = next;
        state.removableByTerm = { ...state.removableByTerm, [currentTermKey()]: 0 };
        updateSyncButtonLabel();
        if (state.previewOpen) renderPreview();
      }
    );
  }

  function renderPreview() {
    const invalid = PUPUtils.calendarInputError(getActiveSubjects(), state.semesterStart, state.semesterEnd);
    const plan = invalid ? { error: invalid } : PUPCalendarSync.previewTerm(
      buildPreviewEvents(), state.previewSnapshot, state.subjects, currentTermKey()
    );
    els.previewList.replaceChildren();
    if (plan.error || !plan.events.length) {
      els.previewHeader.textContent = plan.error || 'No meetings in the selected date range.';
      return;
    }
    const { events, statuses } = plan;
    const totals = [...new Set(statuses)].map(status =>
      statuses.filter(value => value === status).length + ' ' + status.toLowerCase()
    );
    const details = plan.held ? 'Missing classes will be kept until you verify the schedule.'
      : plan.drops?.length ? 'Confirm removal before syncing: ' + plan.drops.join(', ') : '';
    els.previewHeader.textContent = [
      `${events.length} ${events.length === 1 ? 'event' : 'events'}`,
      totals.join(', '), details
    ].filter(Boolean).join(' · ');
    for (const [i, ev] of events.entries()) {
      const status = statuses[i];
      const pill = status === 'Update' ? 'pill-update' : status === 'New' ? 'pill-new' : '';
      const statusBadge = `<span class="preview-status-pill ${pill}">${status}</span>`;

      const row = document.createElement('div');
      row.className = 'preview-item';
      row.innerHTML = `
        <span class="preview-dot" style="background:${ev.colorHex}"></span>
        <span class="preview-code-day">${escapeHtml(ev.subjectCode)} · ${escapeHtml(ev.day)}</span>
        <span class="preview-type">${ev.type === 'Lecture' ? 'Lec' : 'Lab'}</span>
        ${statusBadge}
        <span class="preview-time">${escapeHtml(ev.startDisplay)}</span>
      `;
      els.previewList.appendChild(row);
    }
    els.btnPreview.textContent = state.previewOpen
      ? 'Hide preview'
      : 'Preview';
  }

  function closeAllColorMenus() {
    document.querySelectorAll('.color-field').forEach((field) => {
      const menu = field.querySelector('.color-menu');
      const chip = field.querySelector('.color-chip');
      const wasInside = menu?.contains(document.activeElement);
      if (menu) {
        menu.hidden = true;
        menu.classList.remove('open-up');
      }
      if (chip) chip.setAttribute('aria-expanded', 'false');
      if (wasInside) chip?.focus();
      field.classList.remove('is-open');
      const row = field.closest('.subject-row');
      if (row) row.classList.remove('has-open-color-menu');
    });
  }

  /**
   * Extra colors beyond the 11 Google presets: 10 hues x 4 shades, plus a
   * neutral column. Built once - the values never change.
   */
  const COLOR_RAMP = (() => {
    const shades = [78, 62, 46, 30];
    const swatches = [];
    for (const l of shades) {
      for (let i = 0; i < 10; i++) {
        swatches.push(PUPUtils.hslToHex(i * 36, 65, l));
      }
      swatches.push(PUPUtils.hslToHex(0, 0, l));
    }
    return swatches;
  })();
  const RAMP_COLUMNS = 11;

  function swatchHtml(hex, title, selected) {
    return `<button type="button" class="swatch${selected ? ' selected' : ''}" role="option" aria-selected="${selected}" tabindex="-1" data-value="${hex}" style="background:${hex}" title="${title}" aria-label="${title}"></button>`;
  }

  /**
   * Shared color panel: preset dots, a shade ramp, and a hex box.
   * Deliberately no <input type="color"> and no sliders - the OS chooser steals
   * focus and closes the popup, and dragging a slider in a 320px popup is worse
   * than tapping a swatch.
   */
  function buildColorPanelHtml(value) {
    const current = PUPUtils.resolveColor(value);
    const raw = String(value || '').trim();
    const isPreset = !!PUPSYNC.COLOR_BY_LABEL[raw];
    const presets = PUPSYNC.COLORS.map((c) =>
      swatchHtml(c.hex, c.label, isPreset && c.label === raw)
    ).join('');
    const ramp = COLOR_RAMP.map((hex) =>
      swatchHtml(hex, hex, !isPreset && hex === current.hex)
    ).join('');
    return `
      <div class="color-panel" role="listbox" aria-label="Class color">
        <p class="color-panel-label">Presets</p>
        <div class="swatch-grid swatch-grid-presets" role="group" aria-label="Preset colors">${presets}</div>
        <p class="color-panel-label">More colors</p>
        <div class="swatch-grid swatch-grid-ramp" role="group" aria-label="More colors">${ramp}</div>
      </div>`;
  }

  /**
   * Wire a .color-panel to one apply(value) callback. `value` is a preset label
   * when a preset swatch is tapped, otherwise a #RRGGBB hex.
   */
  function wireColorPanel(root, apply) {
    const panel = root.querySelector('.color-panel');
    if (!panel) return;
    const swatches = [...panel.querySelectorAll('.swatch')];
    const focusSwatch = (sw) => {
      swatches.forEach((item) => { item.tabIndex = item === sw ? 0 : -1; });
      sw?.focus();
    };
    panel.__focusSelected = () => focusSwatch(
      swatches.find((sw) => sw.classList.contains('selected')) || swatches[0]
    );

    const markSelected = (value) => {
      const current = PUPUtils.resolveColor(value);
      const raw = String(value || '').trim();
      const isPreset = !!PUPSYNC.COLOR_BY_LABEL[raw];
      panel.querySelectorAll('.swatch').forEach((sw) => {
        const inPresets = !!sw.closest('.swatch-grid-presets');
        const on = isPreset
          ? inPresets && PUPSYNC.COLOR_BY_LABEL[raw]?.hex === sw.dataset.value
          : !inPresets && sw.dataset.value === current.hex;
        sw.classList.toggle('selected', on);
        sw.setAttribute('aria-selected', String(on));
      });
      const active = swatches.find((sw) => sw.classList.contains('selected')) || swatches[0];
      swatches.forEach((sw) => { sw.tabIndex = sw === active ? 0 : -1; });
    };

    // One delegated handler for all 55 swatches.
    panel.addEventListener('click', (e) => {
      e.stopPropagation();
      const sw = e.target.closest('.swatch');
      if (!sw) return;
      const hex = sw.dataset.value;
      const preset = PUPSYNC.COLORS.find(
        (c) => c.hex === hex && sw.closest('.swatch-grid-presets')
      );
      const value = preset ? preset.label : hex;
      markSelected(value);
      focusSwatch(sw);
      apply(value);
    });

    panel.addEventListener('keydown', (e) => {
      const sw = e.target.closest('.swatch');
      if (!sw) return;
      const idx = swatches.indexOf(sw);
      let next = idx;
      if (e.key === 'ArrowRight') next = Math.min(swatches.length - 1, idx + 1);
      else if (e.key === 'ArrowLeft') next = Math.max(0, idx - 1);
      else if (e.key === 'ArrowDown') next = Math.min(swatches.length - 1, idx + (idx < 11 ? 6 : 8));
      else if (e.key === 'ArrowUp') next = Math.max(0, idx - (idx < 11 ? 6 : 8));
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = swatches.length - 1;
      else return;
      e.preventDefault();
      focusSwatch(swatches[next]);
    });

    // Lets callers push an external color change back into the panel.
    panel.__setValue = markSelected;
  }

  function buildColorFieldHtml(label, interactive) {
    const current = PUPUtils.resolveColor(label);
    if (!interactive) {
      return `
        <div class="color-field">
          <span class="color-chip color-chip-static" title="${current.label}" aria-hidden="true">
            <span class="color-chip-dot" style="background:${current.hex}"></span>
          </span>
        </div>`;
    }
    return `
      <div class="color-field">
        <button type="button" class="color-chip" aria-haspopup="listbox" aria-expanded="false" aria-label="Color: ${current.label}" title="${current.label}">
          <span class="color-chip-dot" style="background:${current.hex}"></span>
          <span class="color-chip-chevron" aria-hidden="true">▾</span>
        </button>
        <div class="color-menu" hidden>
          ${buildColorPanelHtml(label)}
          <p class="color-custom-note">Google Calendar uses the closest preset for custom colors.</p>
        </div>
      </div>`;
  }

  function updateColorChip(field, label) {
    const color = PUPUtils.resolveColor(label);
    const dot = field.querySelector('.color-chip-dot');
    const chip = field.querySelector('.color-chip');
    if (dot) dot.style.background = color.hex;
    if (chip) {
      chip.title = color.label;
      chip.setAttribute('aria-label', `Color: ${color.label}`);
    }
    field.querySelector('.color-panel')?.__setValue?.(label);
  }

  function wireColorField(field, subject) {
    const chip = field.querySelector('.color-chip');
    const menu = field.querySelector('.color-menu');
    if (!chip || !menu) return;

    const applyColor = (value) => setSubjectColor(PUPUtils.subjectKey(subject), value);

    // Menu stays open while picking, so the grid updates under the panel.
    wireColorPanel(field, applyColor);

    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = menu.hidden;
      closeAllColorMenus();
      if (willOpen) {
        menu.hidden = false;
        chip.setAttribute('aria-expanded', 'true');
        menu.querySelector('.color-panel')?.__focusSelected?.();
        field.classList.add('is-open');
        const row = field.closest('.subject-row');
        if (row) row.classList.add('has-open-color-menu');

        // Check if menu should flip upwards when near bottom of scroll container
        const fieldRect = field.getBoundingClientRect();
        const container = field.closest('.subjects') || document.body;
        const containerRect = container.getBoundingClientRect();
        const spaceBelow = containerRect.bottom - fieldRect.bottom;
        const spaceAbove = fieldRect.top - containerRect.top;

        if (spaceBelow < 215 && spaceAbove > spaceBelow) {
          menu.classList.add('open-up');
        } else {
          menu.classList.remove('open-up');
        }
      }
    });

  }

  function buildSubjectSchedEditorHtml(subject, interactive) {
    if (subject.parseError || !interactive) return '';
    const rawSubject = subject;
    const rawMeetings = PUPUtils.getSubjectMeetings(rawSubject);
    if (!rawMeetings.length) return '';

    const daysList = [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday'
    ];

    const slotsHtml = rawMeetings
      .map((rawM, idx) => {
        const override =
          PUPUtils.meetingOverride(subject, state.subjectScheduleOverrides[PUPUtils.subjectKey(subject)], idx);
        const currDay = override?.day || rawM.day || 'Monday';
        const currStart = override?.start || rawM.time?.start || '07:30';
        const currEnd = override?.end || rawM.time?.end || '10:30';
        const isSlotOverridden = !!override;
        const typeLabel = rawM.type || 'Session';
        const slotTitle =
          rawMeetings.length > 1
            ? `${typeLabel} (Slot ${idx + 1})`
            : `${typeLabel}`;

        const optionsHtml = daysList
          .map(
            (d) =>
              `<option value="${d}" ${d === currDay ? 'selected' : ''}>${d}</option>`
          )
          .join('');

        return `
          <div class="sched-editor-slot" data-meeting-index="${idx}">
            <div class="sched-slot-header">
              <span class="sched-slot-title">${escapeHtml(slotTitle)}</span>
              ${isSlotOverridden ? `<span class="sched-slot-pill">Edited</span>` : ''}
            </div>
            <div class="sched-slot-controls">
              <label class="sched-slot-field sched-slot-day">
                <span class="sched-slot-caption">Day</span>
                <select class="sched-slot-select" data-code="${escapeHtml(subject.subjectCode)}" data-meeting-index="${idx}" aria-label="Day for ${escapeHtml(subject.subjectCode)} ${escapeHtml(slotTitle)}">
                  ${optionsHtml}
                </select>
              </label>
              <div class="sched-slot-time-group">
                <label class="sched-slot-field">
                  <span class="sched-slot-caption">Start</span>
                  <input type="time" class="sched-slot-time-input sched-slot-start" data-code="${escapeHtml(subject.subjectCode)}" data-meeting-index="${idx}" value="${currStart}" aria-label="Start time for ${escapeHtml(subject.subjectCode)} ${escapeHtml(slotTitle)}" />
                </label>
                <span class="sched-slot-time-sep" aria-hidden="true">–</span>
                <label class="sched-slot-field">
                  <span class="sched-slot-caption">End</span>
                  <input type="time" class="sched-slot-time-input sched-slot-end" data-code="${escapeHtml(subject.subjectCode)}" data-meeting-index="${idx}" value="${currEnd}" aria-label="End time for ${escapeHtml(subject.subjectCode)} ${escapeHtml(slotTitle)}" />
                </label>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="subject-sched-editor" data-code="${escapeHtml(subject.subjectCode)}">
        <div class="sched-editor-head">
          <span class="sched-editor-head-label">Schedule</span>
        </div>
        <div class="sched-editor-slots">
          ${slotsHtml}
        </div>
      </div>
    `;
  }

  /** '' when the subject imports; 'parse' or 'no-times' when it adds nothing. */
  function skipReason(subject) {
    if (subject.parseError) return 'parse';
    const resolved = PUPUtils.applySubjectScheduleOverrides(
      subject,
      state.subjectScheduleOverrides[PUPUtils.subjectKey(subject)]
    );
    return PUPUtils.hasClassTimes(resolved) ? '' : 'no-times';
  }

  /** Skipped on import: muted row, reason chip, unticked and disabled, no inputs. */
  const SKIP_ICON_PARSE =
    '<svg class="skip-icon is-parse" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M12 3.5 2.5 20h19L12 3.5Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 10v4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.2" fill="currentColor"/></svg>';
  const SKIP_ICON_NO_MEETING =
    '<svg class="skip-icon is-no-meeting" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 21 21 3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  /** "N classes skipped, see List" under the week grid, only when some rows add nothing. */
  function renderSkippedNote() {
    if (!els.btnSkipped) return;
    const n = state.subjects.filter((s) => skipReason(s)).length;
    els.btnSkipped.hidden = n === 0;
    els.btnSkipped.textContent = `${n} ${n === 1 ? 'class' : 'classes'} skipped, see List`;
  }

  function renderSkippedRow(subject, container, reason, index) {
    const row = document.createElement('div');
    row.setAttribute('role', 'listitem');
    row.className = `subject-row is-skipped ${reason === 'parse' ? 'is-parse-error' : 'is-no-meeting'}`;
    row.dataset.code = subject.subjectCode;
    const code = escapeHtml(subject.subjectCode);
    const chip = reason === 'parse' ? "Can't read schedule" : 'No class times, nothing to add';
    const icon = reason === 'parse' ? SKIP_ICON_PARSE : SKIP_ICON_NO_MEETING;
    const why = reason === 'parse' ? 'schedule could not be read' : 'has no class times';
    row.innerHTML = `
      <div class="subject-top">
        <input type="checkbox" disabled aria-label="${code}, skipped: ${why}">
        <div class="subject-info">
          <div class="subject-code-line">
            <span class="subject-code">${code}</span>
            <span class="skip-chip">${icon}${chip}</span>
          </div>
          <div class="subject-desc">${escapeHtml(subject.description || '')}</div>
        </div>
      </div>
    `;
    container.appendChild(row);
  }

  function renderSubjectRow(subject, container, interactive, index = 0) {
    const reason = skipReason(subject);
    if (reason) {
      renderSkippedRow(subject, container, reason, index);
      return;
    }
    const row = document.createElement('div');
    row.setAttribute('role', 'listitem');
    row.className = 'subject-row' + (subject.excluded ? ' is-excluded' : '');
    row.dataset.code = subject.subjectCode;

    const subjectKey = PUPUtils.subjectKey(subject);
    row.dataset.subjectKey = subjectKey;
    const colorLabel = getColorLabel(subjectKey);
    const resolvedSubject = PUPUtils.applySubjectScheduleOverrides(
      subject, state.subjectScheduleOverrides[subjectKey]
    );
    const hasOverride = !!resolvedSubject.hasScheduleOverride;
    const tag = PUPUtils.scheduleTag(resolvedSubject);
    const colorField = buildColorFieldHtml(colorLabel, interactive);
    const maxLen = PUPSYNC.CHIP_LABEL_MAX_LENGTH || 12;
    const calMax = PUPSYNC.CALENDAR_TITLE_MAX_LENGTH || 100;
    const chipValue = escapeHtml(
      state.subjectChipLabels[subjectKey] || ''
    );
    const calStored = state.subjectCalendarTitles[subjectKey] || '';
    const calValue = escapeHtml(calStored);
    const calPlaceholder = escapeHtml(subject.description || '');
    const code = escapeHtml(subject.subjectCode);
    const chipField = interactive
      ? `<label class="chip-label-field">
            <span class="chip-label-caption">Grid label</span>
            <input type="text" class="chip-label-input" maxlength="${maxLen}" value="${chipValue}" placeholder="e.g. Web Dev" aria-label="Week grid label for ${code}" />
          </label>`
      : '';
    const calField = interactive
      ? `<label class="cal-title-field">
            <span class="chip-label-caption">Calendar title</span>
            <input type="text" class="cal-title-input" maxlength="${calMax}" value="${calValue}" placeholder="${calPlaceholder}" aria-label="Calendar event title for ${code}" />
          </label>`
      : '';

    const isOpen = interactive && state.openSchedEditors.has(subjectKey);
    const editPanel = isOpen
      ? `<div class="subject-edit">
          ${calField}
          ${chipField}
          ${buildSubjectSchedEditorHtml(subject, interactive)}
          <button type="button" class="btn-reset-subject-sched" data-code="${code}" title="Back to SIAS time" ${hasOverride ? '' : 'hidden'}>Reset</button>
        </div>`
      : '';
    const editBtn = interactive
      ? `<button type="button" class="btn-toggle-sched-editor ${isOpen ? 'open' : ''}" data-code="${code}" aria-expanded="${String(isOpen)}" aria-label="${isOpen ? 'Done editing' : 'Edit'} ${code}">
          <span class="sched-toggle-label">${isOpen ? 'Done' : 'Edit'}</span>
        </button>`
      : '';

    row.innerHTML = `
      <div class="subject-top">
        <input type="checkbox" ${subject.excluded ? '' : 'checked'} ${interactive ? '' : 'disabled'} aria-label="Include ${code}">
        <div class="subject-info">
          <div class="subject-code-line">
            <span class="subject-code">${code}</span>
            <span class="schedule-tag ${hasOverride ? 'is-overridden' : ''}">${scheduleTagHtml(tag)}</span>
            <span class="tag-override-pill" ${hasOverride ? '' : 'hidden'}>Edited</span>
          </div>
          <div class="subject-desc">${escapeHtml(calStored || subject.description || '')}</div>
        </div>
        ${colorField}
        ${editBtn}
      </div>
      ${editPanel}
    `;

    if (interactive) {
      const cb = row.querySelector('input[type="checkbox"]');
      cb.addEventListener('change', () => {
        subject.excluded = !cb.checked;
        row.classList.toggle('is-excluded', subject.excluded);
        renderScheduleGrid();
        updateSyncButtonLabel();
        if (state.previewOpen) renderPreview();
      });
      const field = row.querySelector('.color-field');
      if (field) wireColorField(field, subject);

      const toggleSchedBtn = row.querySelector('.btn-toggle-sched-editor');
      if (toggleSchedBtn) {
        toggleSchedBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const opening = !state.openSchedEditors.has(subjectKey);
          if (opening) state.openSchedEditors.add(subjectKey);
          else state.openSchedEditors.delete(subjectKey);
          renderSubjects();
          const sel = `.subject-row[data-subject-key="${CSS.escape(subjectKey)}"]`;
          const again = els.subjectList.querySelector(sel);
          const target = opening
            ? again?.querySelector('.cal-title-input')
            : again?.querySelector('.btn-toggle-sched-editor');
          target?.focus();
        });
      }

      const resetSchedBtn = row.querySelector('.btn-reset-subject-sched');
      if (resetSchedBtn) {
        resetSchedBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          delete state.subjectScheduleOverrides[subjectKey];
          await saveScheduleOverrides();
          renderSubjects();
          els.subjectList.querySelector(
            `.subject-row[data-subject-key="${CSS.escape(subjectKey)}"] .sched-slot-select`
          )?.focus();
          if (state.previewOpen) renderPreview();
        });
      }

      const onSchedSlotChange = async (e) => {
        const slotEl = e.target.closest('.sched-editor-slot');
        if (!slotEl) return;
        const meetingIdx = parseInt(slotEl.dataset.meetingIndex || '0', 10);
        const code = subjectKey;

        const daySelect = slotEl.querySelector('.sched-slot-select');
        const startInput = slotEl.querySelector('.sched-slot-start');
        const endInput = slotEl.querySelector('.sched-slot-end');

        const day = daySelect?.value;
        const start = startInput?.value;
        const end = endInput?.value;

        if (!day || !start || !end) {
          endInput.classList.add('is-invalid');
          endInput.setCustomValidity('Enter both start and end times.');
          return;
        }
        const startM = PUPUtils.timeToMinutes(start);
        const endM = PUPUtils.timeToMinutes(end);
        if (startM >= endM) {
          endInput.setCustomValidity('End time must be after start time.');
          endInput.classList.add('is-invalid');
          return;
        }
        endInput.classList.remove('is-invalid');
        endInput.setCustomValidity('');

        const rawSubject = subject;
        const rawMeetings = PUPUtils.getSubjectMeetings(rawSubject);
        const rawM = rawMeetings[meetingIdx] || rawMeetings[0];

        const isMatchRaw =
          rawM &&
          rawM.day === day &&
          rawM.time?.start === start &&
          rawM.time?.end === end;

        const overrides = state.subjectScheduleOverrides[code] || {};
        PUPUtils.setMeetingOverride(rawSubject, overrides, meetingIdx,
          isMatchRaw ? null : { day, start, end });
        if (Object.keys(overrides).length) state.subjectScheduleOverrides[code] = overrides;
        else delete state.subjectScheduleOverrides[code];

        // Keep the active input mounted so Tab moves to the next field.
        const resolved = PUPUtils.applySubjectScheduleOverrides(rawSubject, overrides);
        const tag = row.querySelector('.schedule-tag');
        tag.innerHTML = scheduleTagHtml(PUPUtils.scheduleTag(resolved));
        tag.classList.toggle('is-overridden', !!resolved.hasScheduleOverride);
        row.querySelector('.tag-override-pill').hidden = !resolved.hasScheduleOverride;
        resetSchedBtn.hidden = !resolved.hasScheduleOverride;
        await saveScheduleOverrides();
        if (state.previewOpen) renderPreview();
      };

      row.querySelectorAll('.sched-slot-select, .sched-slot-start, .sched-slot-end').forEach((el) => {
        el.addEventListener('change', onSchedSlotChange);
      });

      const chipInput = row.querySelector('.chip-label-input');
      chipInput?.addEventListener('input', () => {
        const next = chipInput.value.trim().slice(0, maxLen);
        if (next) state.subjectChipLabels[subjectKey] = next;
        else delete state.subjectChipLabels[subjectKey];
        void saveChipLabels();
      });
      const calInput = row.querySelector('.cal-title-input');
      calInput?.addEventListener('input', () => {
        const next = calInput.value.trim().slice(0, calMax);
        if (next && next !== String(subject.description || '').trim()) {
          state.subjectCalendarTitles[subjectKey] = next;
        } else {
          delete state.subjectCalendarTitles[subjectKey];
        }
        void saveCalendarTitles();
        row.querySelector('.subject-desc').textContent = next || subject.description || '';
        if (state.previewOpen) renderPreview();
      });
    }

    container.appendChild(row);
  }

  /** Class time with each range kept on one line, so it wraps only at " · " and " / ". */
  function scheduleTagHtml(tag) {
    return String(tag || '')
      .split(/( · | \/ )/)
      .map((part, i) => (i % 2 ? escapeHtml(part) : `<span class="nowrap">${escapeHtml(part)}</span>`))
      .join('');
  }

  /** Also escapes " and ', since results land inside attribute values. */
  function escapeHtml(str) {
    return PUPUtils.escapeHtml(str);
  }

  function renderSubjects() {
    els.subjectList.innerHTML = '';
    els.subjectListDim.innerHTML = '';
    // Skipped subjects (parse error, no class times) go after the importable ones.
    const ordered = [
      ...state.subjects.filter((s) => !skipReason(s)),
      ...state.subjects.filter((s) => skipReason(s))
    ];
    ordered.forEach((subject, idx) => {
      renderSubjectRow(subject, els.subjectList, true, idx);
      renderSubjectRow(subject, els.subjectListDim, false, idx);
    });
    renderSkippedNote();
    updateSyncButtonLabel();
    if (state.previewOpen) renderPreview();
    return renderScheduleGrid();
  }

  // Compare the untouched SIAS data, independently of edits and selections.
  function scheduleSnapshot(result) {
    if (!result?.ok || !result.subjects?.length) return null;
    return JSON.stringify({
      term: PUPCalendarSync.buildTermKey(result.term || result.termHeader),
      subjects: result.subjects
    });
  }

  async function sourceStillMatches() {
    const tabId = state.sourceTabId;
    const current = await fetchScheduleFromTab(tabId);
    if (!state.sourceSnapshot || scheduleSnapshot(current) !== state.sourceSnapshot ||
        !(await verifyCurrentIdentity(tabId))) {
      showImportError('The student or schedule changed. Wait for SIAS to finish loading and reopen PUPSync. Calendar was not changed.');
      return false;
    }
    return true;
  }

  async function fetchScheduleFromTab(tabId) {
    try {
      const result = await chrome.runtime.sendMessage({
        type: PUPSYNC.MESSAGE_TYPES.SCRAPE_TAB,
        tabId
      });
      if (result) return result;
    } catch (err) {
      return {
        ok: false,
        subjects: [],
        error: err.message || 'Content script not available'
      };
    }
    return {
      ok: false,
      subjects: [],
      error: 'Content script not available'
    };
  }

  async function fetchGradesFromTab(tabId) {
    try {
      const result = await chrome.runtime.sendMessage({
        type: PUPSYNC.MESSAGE_TYPES.SCRAPE_GRADES,
        tabId
      });
      if (result) return result;
    } catch (err) {
      return { ok: false, semesters: [], error: err.message };
    }
    return { ok: false, semesters: [], error: 'Content script not available' };
  }

  function listerBadgeHtml(badge, name) {
    if (!badge) return '';
    const title =
      name ||
      (badge === 'PL' ? "President's Lister" : "Dean's Lister");
    return `<span class="gwa-lister gwa-lister-${escapeHtml(String(badge).toLowerCase())}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${escapeHtml(badge)}</span>`;
  }

  function honorMedalForTier(tier) {
    const row = (PUPSYNC.HONOR_TIERS || []).find((t) => t.label === tier);
    return row?.medal || null;
  }

  function medalSvg(medal) {
    const fills = {
      gold: { face: '#e8b923', rim: '#b8860b', ribbon: '#7a0019' },
      silver: { face: '#c5c9ce', rim: '#7d848c', ribbon: '#5c0013' },
      bronze: { face: '#c67b3c', rim: '#8a4b1f', ribbon: '#5c0013' }
    };
    const c = fills[medal] || fills.bronze;
    return `
      <svg class="gwa-medal-svg" viewBox="0 0 48 56" width="40" height="46" aria-hidden="true">
        <path d="M18 22 L12 2 H20 L24 14 L28 2 H36 L30 22 Z" fill="${c.ribbon}"/>
        <circle cx="24" cy="34" r="16" fill="${c.rim}"/>
        <circle cx="24" cy="34" r="12.5" fill="${c.face}"/>
        <path d="M24 24.5 L26.4 30.2 L32.5 30.8 L27.9 34.9 L29.3 40.8 L24 37.6 L18.7 40.8 L20.1 34.9 L15.5 30.8 L21.6 30.2 Z" fill="${c.rim}" opacity="0.9"/>
      </svg>`;
  }

  function setHonorMedal(tier) {
    const el = els.gwaMedal;
    if (!el) return;
    const medal = honorMedalForTier(tier);
    if (!medal) {
      el.hidden = true;
      el.innerHTML = '';
      el.className = 'gwa-medal';
      el.removeAttribute('title');
      return;
    }
    el.hidden = false;
    el.className = `gwa-medal gwa-medal-${medal}`;
    el.innerHTML = medalSvg(medal);
    el.setAttribute('title', tier);
  }

  function standingMessage(liveStanding) {
    const estimate = PUPSYNC.HONOR_ESTIMATE_NOTE || 'This is an estimate.';
    if (liveStanding.disqualified) {
      const reason = liveStanding.disqualifiers?.[0];
      return {
        className: 'gwa-standing dq',
        text: reason
          ? `${reason}. ${liveStanding.qualifiesTier ? `Your GWA is within the ${liveStanding.qualifiesTier} range, but that does not confirm eligibility. ` : ''}${estimate}`
          : `Other honors requirements may apply. ${estimate}`
      };
    }
    if (liveStanding.tier) {
      return {
        className: 'gwa-standing ok',
        text: `Your GWA is within the ${liveStanding.tier} range. ${estimate}`,
        realTier: liveStanding.tier
      };
    }
    return {
      className: 'gwa-standing',
      text: `Your current GWA is outside the listed Latin honors ranges. ${estimate}`
    };
  }

  function renderGrades(result) {
    const { years, standing } = PUPUtils.buildGradesBreakdown(
      result.semesters || []
    );
    const liveStanding = result.standing || standing;
    state.gradesStanding = liveStanding;
    state.gradesYears = years;
    if (typeof PUPUtils.buildGradesHomeSnapshot === 'function') {
      void writeLastGradesCache(
        PUPUtils.buildGradesHomeSnapshot(result.semesters || [])
      );
    } else {
      void writeLastGradesCache(liveStanding);
    }

    els.gwaValue.textContent =
      liveStanding.gwa != null ? liveStanding.gwa.toFixed(2) : '–';
    els.gwaUnits.textContent = liveStanding.totalUnits || 0;

    const msg = standingMessage(liveStanding);
    const stand = els.gwaStanding;
    stand.className = msg.className;
    stand.textContent = msg.text;
    if (msg.realTier) setHonorMedal(msg.realTier);
    else setHonorMedal(null);

    if (liveStanding.disqualifiers.length) {
      els.gwaWarnings.hidden = false;
      els.gwaWarnings.innerHTML =
        `<div class="gwa-warn-title">Latin honors also checks:</div>` +
        liveStanding.disqualifiers
          .map((d) => `<div class="gwa-warn-item">${escapeHtml(d)}</div>`)
          .join('') +
        `<div class="gwa-warn-soft">None of this erases the effort you already put in.</div>`;
    } else {
      els.gwaWarnings.hidden = true;
    }

    els.gwaSems.innerHTML = years.length
      ? years
          .map((year) => {
            const yearGwa =
              year.gwa != null ? year.gwa.toFixed(2) : '–';
            const yearLister = listerBadgeHtml(year.lister, year.listerName);
            const semHtml = year.semesters
              .map((sem) => {
                const semGwa = sem.gwa != null ? sem.gwa.toFixed(2) : '–';
                const shortLabel =
                  sem.semester != null
                    ? `${sem.semester} Semester`
                    : sem.label || 'Semester';
                const semLister = listerBadgeHtml(sem.lister, sem.listerName);
                const rows = (sem.subjects || [])
                  .map((subj) => {
                    const gradeText =
                      subj.grade != null
                        ? Number(subj.grade).toFixed(2)
                        : escapeHtml(subj.gradeText || '–');
                    const mods = [
                      subj.excluded ? 'is-excluded' : '',
                      subj.failing ? 'is-failing' : '',
                      subj.pending ? 'is-pending' : '',
                      subj.passed ? 'is-pass' : '',
                      subj.nonNumeric ? 'is-nonnumeric' : ''
                    ]
                      .filter(Boolean)
                      .join(' ');
                    const note = subj.excluded
                      ? 'NSTP · not in GWA'
                      : subj.pending
                        ? 'No grade yet'
                        : subj.passed
                          ? 'Pass · not in GWA'
                          : subj.nonNumeric
                            ? 'Not counted in GWA'
                            : '';
                    return `
                    <div class="gwa-subj-row ${mods}">
                      <div class="gwa-subj-main">
                        <span class="gwa-subj-code">${escapeHtml(subj.subjectCode)}</span>
                        <span class="gwa-subj-desc">${escapeHtml(subj.description || '')}</span>
                        ${note ? `<span class="gwa-subj-note">${note}</span>` : ''}
                      </div>
                      <span class="gwa-subj-units">${escapeHtml(String(subj.units || '–'))}u</span>
                      <span class="gwa-subj-grade">${gradeText}</span>
                    </div>`;
                  })
                  .join('');
                return `
                <details class="gwa-sem" data-uikey="${escapeHtml(`y:${year.label}|s:${shortLabel}`)}">
                  <summary class="gwa-sem-summary">
                    <span class="gwa-sem-label">${escapeHtml(shortLabel)}</span>
                    <span class="gwa-row-meta">
                      ${semLister}
                      <span class="gwa-sem-gwa">${semGwa}</span>
                      <span class="chevron" aria-hidden="true">▾</span>
                    </span>
                  </summary>
                  <div class="gwa-subj-list">${rows || '<div class="gwa-subj-empty">No subjects</div>'}</div>
                </details>`;
              })
              .join('');
            return `
            <details class="gwa-year" data-uikey="${escapeHtml(`y:${year.label}`)}">
              <summary class="gwa-year-summary">
                <span class="gwa-year-label">${escapeHtml(year.label)}</span>
                <span class="gwa-row-meta">
                  ${yearLister}
                  <span class="gwa-year-gwa">${yearGwa}</span>
                  <span class="chevron" aria-hidden="true">▾</span>
                </span>
              </summary>
              <div class="gwa-year-body">${semHtml}</div>
            </details>`;
          })
          .join('')
      : '<div class="gwa-subj-empty">No semesters found</div>';

    showView('e');
    restoreOpenDetails();
    restoreScroll();
  }

  async function init() {
    await SemesterConfig.load();
    await loadStorage();
    wireChipEditColor();
    await loadUiState();
    if (ui.scheduleView) state.scheduleView = ui.scheduleView;

    // `toggle` does not bubble — listen in the capture phase.
    document.addEventListener('toggle', captureOpenDetails, true);
    document.addEventListener(
      'scroll',
      () => {
        if (!uiRestored) return;
        ui.scroll[state.currentView] =
          (document.scrollingElement || document.documentElement).scrollTop ||
          0;
        clearTimeout(scrollSaveTimer);
        scrollSaveTimer = setTimeout(saveUiState, 150);
      },
      { passive: true }
    );

    els.descTemplate?.addEventListener('input', () => {
      void saveDescriptionTemplate(els.descTemplate.value);
    });
    els.descReset?.addEventListener('click', async () => {
      els.descTemplate.value = PUPSYNC.DEFAULT_DESCRIPTION_TEMPLATE;
      await saveDescriptionTemplate(els.descTemplate.value);
    });

    els.semesterStart.addEventListener('change', async () => {
      await saveSemester();
      renderTermLabel();
    });
    els.semesterEnd.addEventListener('change', async () => {
      await saveSemester();
      renderTermLabel();
    });

    els.viewGrid?.addEventListener('click', () => setScheduleView('grid'));
    els.viewList?.addEventListener('click', () => setScheduleView('list'));

    els.chipEditResetBtn?.addEventListener(
      'click',
      resetMeetingScheduleFromPopover
    );
    els.chipEditSave?.addEventListener('click', () => void commitChipEditFromPopover(true));
    els.chipEditCancel?.addEventListener('click', () => void commitChipEditFromPopover(false));
    els.chipEditPopover?.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    els.chipEditPopover?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void commitChipEditFromPopover(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        void commitChipEditFromPopover(false);
      }
    });

    els.btnPreview.addEventListener('click', async () => {
      await saveSemester();
      if (!state.previewOpen && !(await sourceStillMatches())) return;
      setPreviewOpen(!state.previewOpen);
      if (state.previewOpen) els.previewList.focus();
      ui.previewOpen = state.previewOpen;
      saveUiState();
    });

    // An inert action must not navigate — clicking it is exactly the spam we are stopping.
    els.siasLink?.addEventListener('click', (e) => {
      if (els.siasLink.getAttribute('aria-disabled') === 'true') {
        e.preventDefault();
      }
    });

    els.siasLink?.addEventListener('click', onLandingNavClick);
    els.gradesLink?.addEventListener('click', onLandingNavClick);

    els.btnImport.addEventListener('click', () => startImport());
    els.btnExport?.addEventListener('click', exportWeekGridImage);
    els.btnExportGwa?.addEventListener('click', exportGwaShareImage);
    els.btnAgain.addEventListener('click', () => {
      showView('b');
      if (state.previewOpen) renderPreview();
      checkProactiveCalendarSync();
    });
    els.btnReloadSias?.addEventListener('click', () => {
      reloadSiasTab().catch(() => {});
    });
    els.btnSkipped?.addEventListener('click', () => {
      setScheduleView('list');
      const skipped = els.subjectList.querySelectorAll('.subject-row.is-skipped');
      const last = skipped[skipped.length - 1];
      last?.scrollIntoView({ block: 'nearest' });
      if (last) {
        last.tabIndex = -1;
        last.focus();
      }
    });
    els.btnUndo?.addEventListener('click', () => openUndoConfirm());
    els.btnNewSemImport?.addEventListener('click', () => {
      els.newSemBanner.hidden = true;
      startImport();
    });
    els.btnNewSemDismiss?.addEventListener('click', async () => {
      els.newSemBanner.hidden = true;
      await saveSchedulePreference(PUPSYNC.STORAGE_KEYS.NEW_SEM_DISMISSED, true);
    });
    els.reviewLink?.addEventListener('click', () => closeReviewAsk('clicked'));
    els.reviewDismiss?.addEventListener('click', () => closeReviewAsk('dismissed'));
    els.autoOpenToggle?.addEventListener('change', async () => {
      await chrome.storage.local.set({
        [PUPSYNC.STORAGE_KEYS.AUTO_OPEN_ENABLED]: els.autoOpenToggle.checked
      });
    });
    els.btnReport?.addEventListener('click', reportProblem);
    els.btnCopyReport?.addEventListener('click', copyReport);
    if (PUPSYNC.SUPPORT_FORM_URL && els.btnOpenReport) {
      els.btnOpenReport.textContent = 'Open support form';
    }
    els.btnOpenReport?.addEventListener('click', openReport);
    if (els.reviewLink) els.reviewLink.href = PUPSYNC.STORE_REVIEWS_URL;
    els.btnUndoNo?.addEventListener('click', () => closeUndoConfirm());
    els.btnUndoYes?.addEventListener('click', removeTermEvents);
    els.btnUndoLast?.addEventListener('click', () => {
      showView('b');
      setScheduleView(state.scheduleView);
      openUndoConfirm(null, true);
    });

    document.addEventListener('click', (e) => {
      if (
        els.chipEditPopover &&
        !els.chipEditPopover.hidden &&
        e.target !== els.btnImport &&
        !els.chipEditPopover.contains(e.target) &&
        !e.target.closest('g.schedule-block')
      ) {
        void commitChipEditFromPopover(true);
      }
      closeAllColorMenus();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (removalReview && !els.btnUndoNo.disabled) {
          e.preventDefault();
          closeUndoConfirm();
          return;
        }
        if (els.chipEditPopover && !els.chipEditPopover.hidden) {
          void commitChipEditFromPopover(false);
          return;
        }
        closeAllColorMenus();
      }
    });

    chrome.runtime.onMessage.addListener((message) => {
      const operation = state.activeOperation;
      if (!operation || message?.operationId !== operation.id ||
          message.termKey !== operation.termKey || operation.termKey !== currentTermKey()) return;
      if (message.type === PUPSYNC.MESSAGE_TYPES.IMPORT_PROGRESS) {
        updateProgress(message.current, message.total);
      } else if (message.type === PUPSYNC.MESSAGE_TYPES.IMPORT_COMPLETE ||
                 message.type === PUPSYNC.MESSAGE_TYPES.IMPORT_ERROR) {
        finishImport(operation, message.result || message);
      }
    });

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    setLandingLinks(tab?.url);
    state.pageKind = !tab?.url
      ? 'other'
      : PUPSYNC.isSiasScheduleUrl(tab.url)
        ? 'schedule'
        : PUPSYNC.isSiasGradesUrl(tab.url)
          ? 'grades'
          : PUPSYNC.isSiasHomeUrl(tab.url)
            ? 'home'
            : PUPSYNC.isSiasHostUrl(tab.url)
              ? 'sias-other'
              : 'other';

    if (tab?.id && tab.url && PUPSYNC.isSiasHostUrl(tab.url)) {
      await refreshIdentityFromTab(tab.id);
    }

    if (tab?.id && tab.url && PUPSYNC.isSiasGradesUrl(tab.url)) {
      const grades = await fetchGradesFromTab(tab.id);
      const identityMatches = await verifyCurrentIdentity(tab.id);
      const wrongStudent = !!grades?.identityKey && grades.identityKey !== state.identityKey;
      if (!identityMatches || !grades?.identityKey || wrongStudent) {
        clearStudentIdentity();
      }
      if (identityMatches && !wrongStudent && grades?.ok && grades.semesters?.length) {
        renderGrades(grades);
      } else {
        showStateA(
          "Couldn't read your grades. Refresh (F5) and open PUPSync again."
        );
      }
      return;
    }

    if (tab?.id && tab.url && PUPSYNC.isSiasHomeUrl(tab.url)) {
      await showHomeHub(tab.id);
      return;
    }

    if (!tab?.id || !tab.url || !PUPSYNC.isSiasScheduleUrl(tab.url)) {
      hideHomeOverview();
      showStateA();
      return;
    }

    const result = await fetchScheduleFromTab(tab.id);
    state.lastParse = PUPUtils.buildParseReport(result);
    if (!result?.ok || !result.subjects?.length) {
      if (result?.error === 'No enlisted subjects yet') {
        showStateA('', emptyEnlistmentNotice(result));
        return;
      }
      const hints = {
        'Incomplete schedule rows':
          "Some rows don't have a subject code. Wait for SIAS to finish loading, then reopen PUPSync.",
        'Schedule table not found':
          "Couldn't find your schedule. Scroll until all subjects show, refresh (F5), and open PUPSync again.",
        'No subjects parsed from schedule table':
          "Couldn't read your subjects. Refresh (F5) and open PUPSync again.",
        'Content script not available':
          "Can't reach this tab. Reload PUPSync in chrome://extensions, refresh SIAS (F5), and try again.",
        'Standalone scrape not loaded':
          "Can't reach this tab. Reload PUPSync in chrome://extensions, refresh SIAS (F5), and try again."
      };
      showStateA(
        hints[result?.error] ||
          "Couldn't read your schedule. Refresh SIAS (F5) and open PUPSync again."
      );
      return;
    }

    state.sourceTabId = tab.id;
    state.sourceSnapshot = scheduleSnapshot(result);
    state.subjects = result.subjects.map((s) => ({
      ...s,
      excluded: s.excluded ?? false
    }));
    if (result.term) {
      await applyTerm(result.term);
    } else if (result.termHeader) {
      const term = SemesterConfig.buildTermInfo(result.termHeader);
      if (term) await applyTerm(term);
      else renderTermLabel();
    } else {
      renderTermLabel();
    }
    await loadSchedulePreferences();
    refreshNoClassDates();
    renderTermLabel();
    if (ensureAutoColors()) await saveColors();
    clearImportError();
    renderNewSemBanner();
    showView('b');
    setScheduleView(state.scheduleView);
    renderSubjects();
    restoreScheduleDisclosures();
    checkProactiveCalendarSync();
  }

  function checkProactiveCalendarSync() {
    if (!state.subjects?.length || !currentTermKey()) return;
    const generation = ++state.checkGeneration;
    chrome.runtime.sendMessage(
      {
        type: PUPSYNC.MESSAGE_TYPES.CHECK_SYNCED_EVENTS,
        term: state.term,
        semesterStart: state.semesterStart,
        semesterEnd: state.semesterEnd,
        scheduleSubjectCodes: PUPCalendarSync.scheduleSubjectCodes(state.subjects)
      },
      (res) => {
        if (chrome.runtime.lastError) return;
        if (generation !== state.checkGeneration || state.activeOperation) return;
        if (res?.ok && res.termKey === currentTermKey() && res.syncedEvents) {
          state.removableIds = res.removableIds || [];
          state.previewSnapshot = res.previewSnapshot || null;
          state.syncedByTerm = {
            ...state.syncedByTerm,
            [res.termKey]: res.syncedEvents
          };
          if (typeof res.removableCount === 'number') {
            state.removableByTerm = {
              ...state.removableByTerm,
              [res.termKey]: res.removableCount
            };
          }
          renderLegacyWarning(res.legacyLookalikes || 0);
          updateSyncButtonLabel();
          if (state.previewOpen) renderPreview();
        }
      }
    );
  }

  function updateProgress(current, total) {
    const pct = total ? Math.round((current / total) * 100) : 0;
    const label = total > 0
      ? `${current} of ${total} ${total === 1 ? 'event' : 'events'} processed`
      : 'Starting import…';
    if (els.progressTrack.getAttribute('aria-valuetext') === label) return;
    els.progressLabel.textContent = label;
    els.progressFill.style.transform = `scaleX(${pct / 100})`;
    if (total > 0) els.progressTrack.setAttribute('aria-valuenow', String(pct));
    else els.progressTrack.removeAttribute('aria-valuenow');
    els.progressTrack.setAttribute('aria-valuetext', label);
  }

  // A direct callback and a runtime broadcast may both deliver this result.
  function finishImport(operation, result) {
    if (state.activeOperation !== operation) return;
    state.activeOperation = null;
    if (result?.needsDropConfirmation) {
      showView('b');
      openUndoConfirm(result.drops);
    } else if (result?.error || result?.created == null) {
      onImportError([result?.error || 'Could not confirm the result. Reopen PUPSync and check Calendar.', result?.storageWarning].filter(Boolean).join(' '));
    } else {
      void onImportComplete(result);
    }
  }

  async function startImport(confirmedDropIds = []) {
    if (state.activeOperation || removalReview || !currentTermKey()) return;
    const operation = { id: crypto.randomUUID(), termKey: currentTermKey() };
    state.activeOperation = operation;
    clearImportError();
    try {
      if (!els.chipEditPopover.hidden && !(await commitChipEditFromPopover(true))) return;
      const invalid = els.subjectList.querySelector('.is-invalid');
      if (invalid) {
        invalid.reportValidity();
        return;
      }
      await saveSemester();
      const active = getActiveSubjects();
      const inputError = PUPUtils.calendarInputError(active, state.semesterStart, state.semesterEnd);
      if (inputError || !active.length || !buildPreviewEvents().length) {
        showImportError(inputError || (!active.length ? 'No classes selected.' : 'No meetings fall within these dates.'));
        return;
      }
      if (!(await sourceStillMatches())) return;
      ++state.checkGeneration;
      showView('c');
      updateProgress(0, 0);
      els.progressTrack.focus();
      const request = PUPCalendarSync.buildImportMessage({
        type: PUPSYNC.MESSAGE_TYPES.IMPORT,
        state,
        calendarSubjects: subjectsForCalendar()
      });
      // Keep the callback as a fallback when there is no broadcast receiver.
      const result = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
          ...request, operationId: operation.id, confirmedDropIds
        }, response => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(response);
        });
      });
      finishImport(operation, result);
    } catch (error) {
      finishImport(operation, { error: error.message });
    } finally {
      if (state.activeOperation === operation) state.activeOperation = null;
    }
  }

  async function exportGwaShareImage() {
    if (!state.gradesStanding || typeof PUPGwaShare?.exportPng !== 'function') {
      alert('Nothing to export yet.');
      return;
    }
    try {
      const blob = await PUPGwaShare.exportPng({
        standing: state.gradesStanding,
        years: state.gradesYears,
        firstName: state.firstName
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const name = state.firstName || '';
      const safeName = /^[\p{L}\p{M}.’'-]+$/u.test(name) &&
        new TextEncoder().encode(name).length <= 100;
      a.href = url;
      a.download = safeName ? `pupsync-${name}-gwa.png` : 'pupsync-gwa.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      console.error('[PUPSync] GWA export failed', err);
      alert("Couldn't export the image.");
    }
  }

  async function exportWeekGridImage() {
    await saveSemester();
    const subjects = getActiveSubjects();
    if (!subjects.length) {
      alert('No classes selected.');
      return;
    }

    const { model, height } = buildWeekModelForPanel();
    const scale = Math.max(PUPGridImage.exportPixelRatio(), 2);

    try {
      const blob = await PUPGridImage.exportWeekGridPng(model, {
        width: Math.max(gridExportSize().width, 840),
        height,
        scale
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const term = (state.term?.shortLabel || 'schedule').replace(/\s+/g, '-');
      a.href = url;
      a.download = `pupsync-${term}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      console.error('[PUPSync] export image failed', err);
      alert("Couldn't export the image.");
    }
  }

  async function onImportComplete(result) {
    const created = typeof result === 'object' ? (result.created ?? 0) : Number(result || 0);
    const updated = typeof result === 'object' ? (result.updated ?? 0) : 0;
    const total = typeof result === 'object' ? (result.total ?? (created + updated)) : created;

    // The response is authoritative even when local storage was full.
    if (result.syncedEvents) state.syncedByTerm[result.termKey] = result.syncedEvents;
    state.previewSnapshot = null;
    state.removableIds = result.removableIds || [];
    els.btnUndoLast.hidden = !state.removableIds.length;
    void recordStudentSync(result.termKey, new Date().toISOString());
    if (typeof result === 'object' && result.termKey && typeof result.removableCount === 'number') {
      state.removableByTerm = {
        ...state.removableByTerm,
        [result.termKey]: result.removableCount
      };
    }
    updateSyncButtonLabel();

    // Removal held back and nothing added or updated: not a success, so a
    // pause mark and "Nothing changed", never the check mark or error red.
    const held = typeof result === 'object' && result.removalHeld > 0 && !(created + updated);
    const banner = els.successText.closest('.success-banner');
    placeDoneActions(held);
    if (banner) {
      banner.classList.toggle('is-held', held);
      const icon = banner.querySelector('.success-icon');
      if (icon) {
        icon.innerHTML = held
          ? '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 7v10M15 7v10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>'
          : '✓';
      }
    }
    const summary = {
      created,
      updated,
      unchanged: typeof result === 'object' ? result.unchanged || 0 : 0,
      removed: typeof result === 'object' ? result.removed || 0 : 0,
      removedClasses: typeof result === 'object' ? result.removedClasses || 0 : 0,
      removalHeld: typeof result === 'object' ? result.removalHeld || 0 : 0
    };
    // Held: a short title, then what to do in plain text under it.
    const heldParts = held ? PUPUtils.importSummaryParts({ ...summary, dryRun: PUPSYNC.DRY_RUN }) : null;
    if (els.successTitle) {
      els.successTitle.hidden = !heldParts;
      els.successTitle.textContent = heldParts ? heldParts.title : '';
    }
    els.successText.classList.toggle('result-body', Boolean(heldParts));
    els.successText.textContent = heldParts ? heldParts.body : importSummaryText(summary);
    if (result.storageWarning) els.successText.textContent += ' ' + result.storageWarning;
    if (result.retainedMeetings?.length) {
      const codes = [...new Set(result.retainedMeetings.map(m => m.subjectCode))].join(', ');
      els.successText.textContent += ` Check ${codes} in Calendar. ${result.retainedMeetings.length} unmatched meeting(s) were kept.`;
    }
    state.lastImportError = '';
    if (typeof result === 'object' && result.termKey) {
      state.lastSyncedTerm = result.termKey;
    }
    if (els.newSemBanner) els.newSemBanner.hidden = true;
    await renderReviewAsk(created + updated > 0).catch(() => { els.reviewAsk.hidden = true; });
    showView('d');
    if (held) els.headerBadge.textContent = 'Nothing changed';
    const announcement = [
      `Calendar sync for ${termLabelForCopy()}.`,
      heldParts?.title,
      els.successText.textContent
    ].filter(Boolean).join(' ');
    if (els.importResultStatus.textContent !== announcement) {
      els.importResultStatus.textContent = announcement;
    }
  }

  /**
   * One primary per result: Open Google Calendar after a real import,
   * Back to schedule when the removal was held and nothing changed.
   */
  function placeDoneActions(held) {
    const link = document.getElementById('calendar-link');
    const row = els.btnUndoLast?.parentElement;
    if (!link || !row) return;
    const primary = held ? els.btnAgain : link;
    const secondary = held ? link : els.btnAgain;
    primary.className = 'btn-import';
    secondary.className = 'btn-text';
    row.parentElement.insertBefore(primary, row);
    row.insertBefore(secondary, els.btnUndoLast);
  }

  /** Plain summary of what a sync did to the student's calendar. */
  function importSummaryText(result) {
    return PUPUtils.importSummaryText({ ...result, dryRun: PUPSYNC.DRY_RUN });
  }

  async function renderReviewAsk(didWork) {
    if (!els.reviewAsk) return;
    const stored = await chrome.storage.local.get(PUPSYNC.STORAGE_KEYS.REVIEW_ASK);
    els.reviewAsk.hidden = !didWork || !!stored[PUPSYNC.STORAGE_KEYS.REVIEW_ASK];
  }

  async function closeReviewAsk(how) {
    els.reviewAsk.hidden = true;
    await chrome.storage.local.set({ [PUPSYNC.STORAGE_KEYS.REVIEW_ASK]: how });
  }

  function reportProblem() {
    const opening = els.reportPanel.hidden;
    els.reportPanel.hidden = !opening;
    els.btnReport.setAttribute('aria-expanded', String(opening));
    if (!opening) return;

    els.reportText.value = PUPUtils.formatProblemReport({
      version: chrome.runtime.getManifest?.()?.version || '',
      userAgent: navigator.userAgent,
      pageKind: state.pageKind,
      termKey: currentTermKey(),
      parse: state.lastParse,
      lastSync: state.lastCalendarSync,
      lastError: state.lastImportError
    });
    els.reportStatus.textContent = '';
    els.reportText.focus();
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(els.reportText.value);
      els.reportStatus.textContent = 'Report copied.';
    } catch {
      if (!els.reportPanel.hidden) {
        els.reportText.focus();
        els.reportText.select();
      }
      els.reportStatus.textContent = 'Clipboard unavailable. Copy the selected text manually.';
    }
  }

  async function openReport() {
    const url = PUPSYNC.SUPPORT_FORM_URL
      ? PUPSYNC.SUPPORT_FORM_URL
      : `mailto:${PUPSYNC.SUPPORT_EMAIL}?subject=${encodeURIComponent('PUPSync problem')}&body=${encodeURIComponent(els.reportText.value)}`;
    try {
      await chrome.tabs.create({ url });
      els.reportStatus.textContent = PUPSYNC.SUPPORT_FORM_URL
        ? 'Copy the report and paste it into the support form.'
        : `If your mail app stays closed, copy the report and email ${PUPSYNC.SUPPORT_EMAIL}.`;
    } catch {
      els.reportStatus.textContent = `Couldn’t open support. Copy the report and email ${PUPSYNC.SUPPORT_EMAIL}.`;
    }
  }

  function onImportError(err) {
    state.lastImportError = String(err || '');
    showView('b');
    setScheduleView(state.scheduleView);
    showImportError(String(err || 'Unknown error'), 'Import stopped.');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
