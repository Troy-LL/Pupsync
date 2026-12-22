/**
 * Minimal Chrome extension API mock for popup Dev preview.
 */
(function () {
  const STORAGE_KEY = 'pupsync-dev-storage';
  const MOCK_IDENTITY_KEY = '0'.repeat(64);
  const params = new URLSearchParams(window.location.search);
  /** @type {'schedule'|'grades'|'off'|'empty'} — 'empty' = on the schedule page, nothing enlisted */
  let scene = 'schedule';
  if (params.get('scene') === 'off') scene = 'off';
  else if (params.get('scene') === 'grades') scene = 'grades';
  else if (params.get('scene') === 'empty') scene = 'empty';

  /** @type {'ontrack'|'offtrack'|'empty'} — home GWA card from grades cache */
  let homeFixture = 'ontrack';
  const homeParam = (params.get('home') || '').toLowerCase();
  if (homeParam === 'empty') homeFixture = 'empty';
  else if (homeParam === 'offtrack' || homeParam === 'failed') {
    homeFixture = 'offtrack';
  } else if (
    homeParam === 'ontrack' ||
    homeParam === 'cached' ||
    homeParam === 'rich' ||
    homeParam === 'slim'
  ) {
    // cached/rich/slim aliases kept so old preview links still work
    homeFixture = 'ontrack';
  }

  const messageListeners = [];

  function readStorage() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function writeStorage(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function homeSnapshotFromGradeFixture(gradeFixtureId) {
    const fix = window.PUPSYNC_MOCK_GRADE_FIXTURES?.[gradeFixtureId];
    if (
      fix?.semesters?.length &&
      typeof PUPUtils?.buildGradesHomeSnapshot === 'function'
    ) {
      return {
        ...PUPUtils.buildGradesHomeSnapshot(fix.semesters),
        savedAt: new Date().toISOString()
      };
    }
    return null;
  }

  function seedHomeCache() {
    if (scene !== 'off') return;
    const key = `${PUPSYNC.STORAGE_KEYS.LAST_GRADES}:${MOCK_IDENTITY_KEY}`;
    const all = readStorage();
    if (homeFixture === 'empty') {
      delete all[key];
      writeStorage(all);
      return;
    }
    const gradeId = homeFixture === 'offtrack' ? 'offtrack' : 'magna';
    const snap = homeSnapshotFromGradeFixture(gradeId);
    if (snap) {
      all[key] = snap;
    } else if (homeFixture === 'offtrack') {
      all[key] = {
        gwa: 1.65,
        totalUnits: 15,
        unitsEarned: '15',
        tier: null,
        qualifiesTier: 'Cum Laude',
        disqualified: true,
        subjectsAsOf: 'School Year 2425 - Second Semester',
        enrolled: 7,
        dropped: 1,
        failed: 1,
        savedAt: new Date().toISOString()
      };
    } else {
      all[key] = {
        gwa: 1.45,
        totalUnits: 98,
        unitsEarned: '98',
        tier: 'Magna Cum Laude',
        qualifiesTier: 'Magna Cum Laude',
        disqualified: false,
        subjectsAsOf: 'School Year 2425 - Second Semester',
        enrolled: 42,
        dropped: 0,
        failed: 0,
        savedAt: new Date().toISOString()
      };
    }
    writeStorage(all);
  }

  seedHomeCache();

  function delay(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function emitMessage(message) {
    messageListeners.forEach((fn) => {
      try {
        fn(message);
      } catch (err) {
        console.error('[dev mock]', err);
      }
    });
  }

  function mockSchedulePayload() {
    return (window.__PUPSYNC_MOCK_TERM_READY__ || Promise.resolve()).then(() => ({
      ok: true,
      subjects: structuredClone(window.PUPSYNC_MOCK_SUBJECTS),
      term: window.PUPSYNC_MOCK_TERM
        ? structuredClone(window.PUPSYNC_MOCK_TERM)
        : null,
      termHeader: { schoolYearCode: '2627', semester: 'First' },
      error: null
    }));
  }

  function mockGradesPayload() {
    const base = structuredClone(window.PUPSYNC_MOCK_GRADES || { ok: false, semesters: [] });
    if (base.ok && base.semesters?.length && typeof PUPUtils?.computeAcademicStanding === 'function') {
      base.standing = PUPUtils.computeAcademicStanding(base.semesters);
      base.identityKey = MOCK_IDENTITY_KEY;
    }
    return Promise.resolve(base);
  }

  /**
   * Dev calendar: the same sync rules as the real extension, against an
   * in-memory Google Calendar saved to localStorage between reloads.
   */
  const DEV_CAL_KEY = 'pupsync-dev-calendar';
  const devCal = PUPFakeCalendar.create();
  try {
    for (const ev of JSON.parse(localStorage.getItem(DEV_CAL_KEY) || '[]')) devCal.seed(ev);
  } catch {}
  function saveDevCal() {
    localStorage.setItem(DEV_CAL_KEY, JSON.stringify([...devCal.events.values()]));
  }
  function devClient() {
    return PUPCalendarSync.createClient({
      fetchImpl: async (url, init) => {
        await delay(60);
        return devCal.fetch(url, init);
      },
      token: 'dev'
    });
  }
  function devTermKey(message) {
    // Same rule as the service worker: only the term read off the page.
    return PUPCalendarSync.buildTermKey(message.term);
  }
  function saveDevTermMap(termKey, map) {
    const all = readStorage();
    const k = PUPSYNC.STORAGE_KEYS.SYNCED_EVENTS_BY_TERM;
    const byTerm = all[k] || {};
    if (map && Object.keys(map).length) byTerm[termKey] = map;
    else delete byTerm[termKey];
    all[k] = byTerm;
    writeStorage(all);
  }

  async function simulateImport(message, callback) {
    const events = PUPUtils.buildCalendarEvents(
      message.subjects,
      message.semesterStart,
      message.semesterEnd,
      message.subjectColors || {},
      message.noClassDates || [],
      { descriptionTemplate: message.descriptionTemplate }
    );
    const termKey = devTermKey(message);
    const result = await PUPCalendarSync.syncTerm({
      client: devClient(),
      events,
      termKey,
      semesterStart: message.semesterStart,
      semesterEnd: message.semesterEnd,
      scheduleSubjectCodes: message.scheduleSubjectCodes,
      keepSubjectCodes: message.keepSubjectCodes || [],
      repeatedSubjectCodes: message.repeatedSubjectCodes,
      confirmedDropIds: message.confirmedDropIds,
      onProgress: (done, total, counts) =>
        emitMessage({
          type: PUPSYNC.MESSAGE_TYPES.IMPORT_PROGRESS,
          operationId: message.operationId,
          termKey,
          current: done,
          total,
          ...counts
        })
    });
    saveDevCal();
    if (result.map) saveDevTermMap(termKey, result.map);
    if (result.needsDropConfirmation) {
      callback?.(result);
      return;
    }
    if (!result.ok) {
      const error = result.partial
        ? PUPUtils.partialSyncText(result.done, result.total, result.error)
        : result.error;
      if (callback) callback({ error });
      return;
    }
    const all = readStorage();
    all[PUPSYNC.STORAGE_KEYS.LAST_CALENDAR_SYNC] = new Date().toISOString();
    all[PUPSYNC.STORAGE_KEYS.LAST_SYNCED_TERM] = termKey;
    writeStorage(all);
    const out = {
      ...result,
      operationId: message.operationId,
      syncedEvents: result.map,
      termKey
    };
    console.log('[PUPSync DEV] Sync result:', out);
    emitMessage({ type: PUPSYNC.MESSAGE_TYPES.IMPORT_COMPLETE, ...out, result: out });
    if (callback) callback(out);
  }

  async function simulateRemove(message, callback) {
    const termKey = devTermKey(message);
    const result = await PUPCalendarSync.removeTerm({
      confirmedIds: message.confirmedIds,
      client: devClient(),
      termKey,
      semesterStart: message.semesterStart,
      semesterEnd: message.semesterEnd
    });
    saveDevCal();
    if (result.ok) {
      saveDevTermMap(termKey, null);
      const all = readStorage();
      if (all[PUPSYNC.STORAGE_KEYS.LAST_SYNCED_TERM] === termKey) {
        delete all[PUPSYNC.STORAGE_KEYS.LAST_SYNCED_TERM];
        delete all[PUPSYNC.STORAGE_KEYS.LAST_CALENDAR_SYNC];
      }
      writeStorage(all);
    }
    if (callback) callback(result);
  }

  /** For screenshots and manual checks: the dev calendar's events. */
  window.__PUPSYNC_DEV_CALENDAR__ = devCal;

  function sceneToSearch(next, fixture, home) {
    const q = new URLSearchParams();
    if (next === 'off') {
      q.set('scene', 'off');
      const h = home || homeFixture || 'ontrack';
      if (h === 'empty') q.set('home', 'empty');
      else if (h === 'offtrack') q.set('home', 'offtrack');
    } else if (next === 'empty') {
      q.set('scene', 'empty');
    } else if (next === 'grades') {
      q.set('scene', 'grades');
      const f = fixture || params.get('fixture') || 'magna';
      if (f && f !== 'magna') q.set('fixture', f);
    }
    const s = q.toString();
    return s ? `?${s}` : '';
  }

  window.__PUPSYNC_DEV__ = {
    setScene(next, fixture, home) {
      scene = next;
      window.location.search = sceneToSearch(next, fixture, home);
    },
    setGradeFixture(fixtureId) {
      this.setScene('grades', fixtureId);
    },
    setHomeFixture(fixtureId) {
      const raw = String(fixtureId || '').toLowerCase();
      const id =
        raw === 'empty'
          ? 'empty'
          : raw === 'offtrack' || raw === 'failed'
            ? 'offtrack'
            : 'ontrack';
      homeFixture = id;
      this.setScene('off', null, homeFixture);
    },
    getScene() {
      return scene;
    },
    getHomeFixture() {
      return homeFixture;
    },
    getGradeFixture() {
      return window.PUPSYNC_MOCK_GRADE_FIXTURE_ID || 'magna';
    },
    /** @deprecated use setScene */
    setOnSias(value) {
      this.setScene(value ? 'schedule' : 'off');
    },
    isOnSias() {
      return scene === 'schedule';
    },
    reload() {
      window.location.reload();
    }
  };

  function tabUrlForScene() {
    if (scene === 'grades') return 'https://sis2.pup.edu.ph/student/grades';
    if (scene === 'off') return 'https://sis2.pup.edu.ph/student/home';
    return 'https://sis2.pup.edu.ph/student/schedule';
  }

  function applyDevNavUrl(url) {
    const s = String(url || '');
    if (/\/student\/grades/i.test(s)) {
      window.__PUPSYNC_DEV__.setScene('grades');
    } else if (/\/student\/schedule/i.test(s)) {
      window.__PUPSYNC_DEV__.setScene('schedule');
    } else if (/\/student\/home/i.test(s)) {
      window.__PUPSYNC_DEV__.setScene('off');
    }
  }

  window.chrome = {
    runtime: {
      id: 'pupsync-dev',
      lastError: null,
      getURL(path) {
        return '/' + String(path || '').replace(/^\//, '');
      },
      onMessage: {
        addListener(fn) {
          messageListeners.push(fn);
        }
      },
      sendMessage(message, callback) {
        chrome.runtime.lastError = null;

        if (message?.type === PUPSYNC.MESSAGE_TYPES.GET_ACADEMIC_CSV) {
          return fetch('/config/academic-calendar.csv')
            .then((r) => r.text())
            .then((text) => {
              if (callback) callback({ text });
              return { text };
            })
            .catch((err) => {
              if (callback) callback({ error: err.message });
              return { error: err.message };
            });
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.GET_NO_CLASS_JSON) {
          return fetch('/config/no-class-dates.json')
            .then((r) => r.text())
            .then((text) => {
              if (callback) callback({ text });
              return { text };
            })
            .catch((err) => {
              if (callback) callback({ error: err.message });
              return { error: err.message };
            });
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.SCRAPE_TAB) {
          const done = (result) => {
            if (callback) callback(result);
            return result;
          };
          if (scene === 'empty') {
            return Promise.resolve(
              done({
                ok: false,
                subjects: [],
                termHeader: { schoolYearCode: '2627', semester: 'First' },
                error: 'No enlisted subjects yet'
              })
            );
          }
          if (scene !== 'schedule') {
            const err = {
              ok: false,
              subjects: [],
              error: 'Content script not available'
            };
            return Promise.resolve(done(err));
          }
          return mockSchedulePayload().then(done);
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.SCRAPE_GRADES) {
          const done = (result) => {
            if (callback) callback(result);
            return result;
          };
          if (scene !== 'grades') {
            return Promise.resolve(
              done({ ok: false, semesters: [], error: 'Not on grades page' })
            );
          }
          return mockGradesPayload().then(done);
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.SCRAPE_IDENTITY) {
          const id = {
            ok: true,
            firstName: 'Juan',
            identityKey: MOCK_IDENTITY_KEY
          };
          if (callback) callback(id);
          return Promise.resolve(id);
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.CHECK_SYNCED_EVENTS) {
          const termKey = devTermKey(message);
          if (!termKey) {
            const res = { ok: false, noTerm: true, syncedEvents: {} };
            if (callback) callback(res);
            return Promise.resolve(res);
          }
          return devClient()
            .listTagged()
            .then((items) => {
              const classified = PUPCalendarSync.classifyTaggedEvents(items, {
                termKey,
                semesterStart: message.semesterStart,
                semesterEnd: message.semesterEnd
              });
              const { matched, adoptable } = classified;
              const syncedEvents = {};
              const syncedHashes = {};
              for (const [k, ev] of Object.entries({ ...adoptable, ...matched })) {
                syncedEvents[k] = ev.id;
                syncedHashes[k] = ev.extendedProperties.private.pupsyncHash;
              }
              const removableIds = PUPCalendarSync.removableEvents(classified).map((ev) => ev.id);
              const res = {
                ok: true, termKey, syncedEvents, syncedHashes,
                previewSnapshot: PUPCalendarSync.previewSnapshot(classified), removableIds,
                removableCount: removableIds.length
              };
              if (callback) callback(res);
              return res;
            });
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.REMOVE_TERM_EVENTS) {
          simulateRemove(message, callback || (() => {}));
          return;
        }

        if (message?.type === PUPSYNC.MESSAGE_TYPES.IMPORT) {
          simulateImport(message, callback || (() => {}));
          return;
        }

        if (callback) callback(undefined);
        return Promise.resolve(undefined);
      }
    },
    storage: {
      local: {
        get(keys) {
          const all = readStorage();
          return Promise.resolve().then(() => {
            if (keys == null) return { ...all };
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            for (const key of list) {
              if (Object.prototype.hasOwnProperty.call(all, key)) {
                out[key] = all[key];
              }
            }
            return out;
          });
        },
        set(items) {
          const all = readStorage();
          Object.assign(all, items);
          writeStorage(all);
          return Promise.resolve();
        },
        remove(keys) {
          const all = readStorage();
          for (const k of Array.isArray(keys) ? keys : [keys]) delete all[k];
          writeStorage(all);
          return Promise.resolve();
        }
      }
    },
    tabs: {
      query(_queryInfo) {
        const tab = { id: 1, url: tabUrlForScene() };
        return Promise.resolve([tab]);
      },
      update(_tabId, props) {
        applyDevNavUrl(props?.url);
        return Promise.resolve({ id: _tabId, url: props?.url || tabUrlForScene() });
      },
      reload(tabId) {
        // Dev preview: count reloads instead of reloading the preview page.
        window.__PUPSYNC_TAB_RELOADS__ = (window.__PUPSYNC_TAB_RELOADS__ || 0) + 1;
        return Promise.resolve();
      },
      create(props) {
        applyDevNavUrl(props?.url);
        return Promise.resolve({ id: 2, url: props?.url || tabUrlForScene() });
      },
      sendMessage(_tabId, message) {
        if (message?.type === PUPSYNC.MESSAGE_TYPES.GET_SCHEDULE) {
          if (scene !== 'schedule') {
            return Promise.reject(new Error('Not on SIAS schedule'));
          }
          return mockSchedulePayload();
        }
        return Promise.resolve({});
      }
    }
  };
})();
