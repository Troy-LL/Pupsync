/**
 * Google Calendar sync rules for PUPSync.
 *
 * Safety rules this file enforces:
 * - Only events carrying the private extended property pupsync=true are ever
 *   read as ours. Titles and descriptions are never trusted, since a student
 *   can type "[COMP 016] ..." or "Faculty: ..." into their own events.
 * - Writes (update, delete) only touch events tagged pupsync=true with a
 *   pupsyncTerm equal to the term being synced. The one exception is
 *   adoption: a v0.2.3 event (tagged, but made before terms were stored)
 *   whose first class falls inside this term's dates gets the term added.
 * - A failed lookup aborts the sync before anything is created.
 * - Re-syncing an unchanged term makes zero writes (payload hash).
 * - A failure mid-run returns what was done so far so it can be saved.
 *
 * Works in the service worker (importScripts), the dev preview and Node tests.
 */
var PUPCalendarSync = globalThis.PUPCalendarSync;
if (!PUPCalendarSync) {
  const PAGE_SIZE = 250;
  const MAX_PAGES = 40;
  const MAX_RETRIES = 3;
  const ADOPT_WINDOW_DAYS = 14;
  const LEGACY_SCAN_MAX_PAGES = 8;

  class CalendarApiError extends Error {
    constructor(status, message) {
      super(message);
      this.name = 'CalendarApiError';
      this.status = status;
    }
  }

  /** Shown when the SIAS page did not tell us which semester this is. */
  const NO_TERM_ERROR =
    "Couldn't read the semester, so nothing changed. Refresh your SIAS schedule (F5) and open PUPSync again.";

  /**
   * Semester names as SIAS writes them ("First Semester", "FIRST", "1st")
   * map to one fixed value. Anything else is unknown and gives ''.
   */
  function normalizeSemester(name) {
    const s = String(name || '')
      .toLowerCase()
      .replace(/semester|sem\b/g, '')
      .replace(/[^a-z0-9]+/g, '');
    const fixed = {
      first: 'first',
      '1st': 'first',
      second: 'second',
      '2nd': 'second',
      third: 'third',
      '3rd': 'third',
      summer: 'summer',
      midyear: 'midyear'
    };
    return fixed[s] || '';
  }

  /**
   * "2627" + "First Semester" -> "2627-first". There is no fallback: no
   * school year code or no known semester gives '', and callers must stop.
   * Never build a key from dates or a stored older term, since that can
   * point a second-sem sync at first-sem events.
   */
  function buildTermKey(term) {
    const code = String(term?.schoolYearCode || '').trim();
    if (!/^\d{4}$/.test(code)) return '';
    const sem = normalizeSemester(term?.semester);
    if (!sem) return '';
    return `${code}-${sem}`;
  }

  /** "comp  016 " -> "COMP 016", so codes compare the same everywhere. */
  function normalizeSubjectCode(code) {
    return String(code || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toUpperCase();
  }

  /**
   * Every subject code on the scraped SIAS schedule, whatever its state:
   * ticked, unticked, parse error or no meeting times. Dropped-class removal
   * only removes codes missing from this list.
   */
  /** Subject code of one buildCalendarEvents item, normalized. */
  function eventSubjectCode(ev) {
    return normalizeSubjectCode(
      ev?.subjectCode || ev?.payload?.extendedProperties?.private?.pupsyncSubjectCode
    );
  }

  function scheduleSubjectCodes(subjects, repeated) {
    const out = new Set();
    for (const s of subjects || []) {
      const code = normalizeSubjectCode(s?.subjectCode);
      if (code && out.has(code)) repeated?.add(code);
      if (code) out.add(code);
    }
    return [...out];
  }

  /**
   * The IMPORT message the popup sends. `state` is the popup state; its
   * `subjects` is the full scraped SIAS list, so the schedule list holds every
   * code on the page (parse errors, no meeting times and unticked included).
   * `calendarSubjects` is what becomes events: ticked, parsed, overrides applied.
   */
  function buildImportMessage({ type, state, calendarSubjects }) {
    const scraped = Array.isArray(state?.subjects) ? state.subjects : [];
    const repeated = new Set();
    const codes = scheduleSubjectCodes(scraped, repeated);
    return {
      type,
      subjects: calendarSubjects || [],
      term: state?.term ?? null,
      scheduleSubjectCodes: codes,
      repeatedSubjectCodes: [...repeated],
      keepSubjectCodes: scraped.filter((s) => s?.excluded).map((s) => s.subjectCode),
      semesterStart: state?.semesterStart,
      semesterEnd: state?.semesterEnd,
      subjectColors: state?.subjectColors,
      noClassDates: state?.noClassDates,
      descriptionTemplate: state?.descriptionTemplate
    };
  }

  function stableStringify(value) {
    if (Array.isArray(value)) {
      return `[${value.map(stableStringify).join(',')}]`;
    }
    if (value && typeof value === 'object') {
      return `{${Object.keys(value)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
        .join(',')}}`;
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  /** FNV-1a over the payload, ignoring the hash field itself. */
  function payloadHash(payload) {
    const copy = JSON.parse(JSON.stringify(payload || {}));
    if (copy.extendedProperties?.private) {
      const priv = copy.extendedProperties.private;
      delete priv.pupsyncHash;
      // Reordering source rows does not change a meeting with a stable key.
      if (priv.pupsyncEventKey) delete priv.pupsyncMeetingIndex;
    }
    const s = stableStringify(copy);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  /** Copy of a built payload with term and hash tags added. */
  function tagPayload(payload, termKey) {
    const out = JSON.parse(JSON.stringify(payload));
    out.extendedProperties = out.extendedProperties || {};
    out.extendedProperties.private = {
      ...(out.extendedProperties.private || {}),
      pupsync: 'true',
      pupsyncApp: 'pupsync',
      pupsyncTerm: termKey
    };
    out.extendedProperties.private.pupsyncHash = payloadHash(out);
    return out;
  }

  function legacyKey(priv) {
    const code = normalizeSubjectCode(priv?.pupsyncSubjectCode);
    if (!code) return '';
    const idx = parseInt(priv.pupsyncMeetingIndex || '0', 10);
    return `${code}__${Number.isFinite(idx) ? idx : 0}`;
  }

  function eventKeyOf(priv) {
    return priv?.pupsyncEventKey || legacyKey(priv);
  }

  function startTimeOf(item) {
    const raw = item?.start?.dateTime || item?.start?.date;
    if (!raw) return NaN;
    return new Date(raw).getTime();
  }

  function dayStart(iso, offsetDays = 0) {
    const d = new Date(`${iso}T00:00:00+08:00`);
    if (Number.isNaN(d.getTime())) return NaN;
    return d.getTime() + offsetDays * 86400000;
  }

  /**
   * Sort tagged events into this term's events, adoptable v0.2.3 events,
   * and everything we must leave alone.
   */
  function classifyTaggedEvents(items, { termKey, semesterStart, semesterEnd }) {
    const matched = Object.create(null);
    const adoptable = Object.create(null);
    const ambiguous = new Set();
    const duplicates = [];
    const winStart = dayStart(semesterStart, -ADOPT_WINDOW_DAYS);
    const winEnd = dayStart(semesterEnd, 1);
    for (const item of items || []) {
      if (!item?.id || item.status === 'cancelled') continue;
      // Exception instances of a series share the master's tags; skip them.
      if (item.recurringEventId) continue;
      const priv = item.extendedProperties?.private;
      if (!priv || priv.pupsync !== 'true') continue;
      const key = eventKeyOf(priv);
      if (!key) continue;
      if (priv.pupsyncTerm) {
        if (priv.pupsyncTerm !== termKey) continue;
        if (matched[key]) duplicates.push(item);
        else matched[key] = item;
        continue;
      }
      const t = startTimeOf(item);
      if (Number.isFinite(t) && t >= winStart && t < winEnd) {
        if (adoptable[key]) ambiguous.add(key);
        else adoptable[key] = item;
      }
    }
    for (const key of Object.keys(adoptable)) {
      if (matched[key]) delete adoptable[key];
    }
    return { matched, adoptable, duplicates, ambiguous };
  }

  /**
   * What Remove PUPSync classes deletes for a term: this term's tagged
   * series, duplicates included. Untermed v0.2.3 events are not in it; they
   * get the term on the next import (adoption) and only then count.
   */
  function removableEvents(classified) {
    return [...Object.values(classified?.matched || {}), ...(classified?.duplicates || [])];
  }

  /**
   * Warn-only check for classes imported by v0.2.2 or older. Those events
   * have no PUPSync tag, so sync never reads, adopts or writes them, and a
   * re-import can sit a second copy next to them. This only counts likely
   * ones so the popup can say so: an untagged weekly series starting in
   * this term's window whose title starts with "[CODE] " for a code on the
   * current schedule. Titles are never used to adopt or change an event.
   */
  /** timeMin/timeMax for the legacy scan, matching the adoption window. */
  function legacyScanWindow(semesterStart, semesterEnd) {
    const a = dayStart(semesterStart, -ADOPT_WINDOW_DAYS);
    const b = dayStart(semesterEnd, 1);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return { timeMin: new Date(a).toISOString(), timeMax: new Date(b).toISOString() };
  }

  function findLegacyLookalikes(items, { subjectCodes, semesterStart, semesterEnd }) {
    const codes = new Set((subjectCodes || []).map(normalizeSubjectCode).filter(Boolean));
    const winStart = dayStart(semesterStart, -ADOPT_WINDOW_DAYS);
    const winEnd = dayStart(semesterEnd, 1);
    const found = [];
    if (!codes.size || !Number.isFinite(winStart) || !Number.isFinite(winEnd)) return found;
    for (const item of items || []) {
      if (!item?.id || item.status === 'cancelled' || item.recurringEventId) continue;
      if (item.extendedProperties?.private?.pupsync === 'true') continue;
      const weekly = (item.recurrence || []).some((r) => /^RRULE:.*FREQ=WEEKLY/i.test(String(r)));
      if (!weekly) continue;
      const m = String(item.summary || '').match(/^\[([^\]]+)\]\s/);
      if (!m || !codes.has(normalizeSubjectCode(m[1]))) continue;
      const t = startTimeOf(item);
      if (!Number.isFinite(t) || t < winStart || t >= winEnd) continue;
      found.push({ id: item.id, code: normalizeSubjectCode(m[1]) });
    }
    return found;
  }

  /**
   * Thin Calendar API client. fetchImpl is injected so tests can use a fake.
   */
  function createClient({ fetchImpl, token, baseUrl, sleep }) {
    const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;

    function validTaggedEvent(item) {
      if (!nonempty(item?.id)) return false;
      if (item.status === 'cancelled' || nonempty(item.recurringEventId)) return true;
      const priv = item.extendedProperties?.private;
      if (priv?.pupsync !== 'true' || !nonempty(priv.pupsyncSubjectCode)) return false;
      if (priv.pupsyncEventKey !== undefined && !nonempty(priv.pupsyncEventKey)) return false;
      if (priv.pupsyncTerm !== undefined && !nonempty(priv.pupsyncTerm)) return false;
      return priv.pupsyncMeetingIndex === undefined || /^\d+$/.test(priv.pupsyncMeetingIndex);
    }
    const base = baseUrl || 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const doFetch = fetchImpl || ((...a) => fetch(...a));

    async function call(method, url, body, attempt = 0) {
      let res;
      try {
        res = await doFetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(body ? { 'Content-Type': 'application/json' } : {})
          },
          body: body ? JSON.stringify(body) : undefined
        });
      } catch (err) {
        throw new CalendarApiError(0, `Network error: ${err?.message || err}`);
      }
      if (res.status === 429 && attempt < MAX_RETRIES) {
        await wait(Math.pow(2, attempt) * 500);
        return call(method, url, body, attempt + 1);
      }
      if (!res.ok) {
        let text = '';
        try {
          text = await res.text();
        } catch {}
        throw new CalendarApiError(res.status, `Calendar API ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
      }
      if (method === 'DELETE' && res.status === 204) return null;
      let data;
      try {
        data = await res.json();
      } catch {
        throw new CalendarApiError(0, 'Google Calendar returned an unreadable response.');
      }
      if (method === 'GET') return data;
      const actual = data?.extendedProperties?.private;
      const expected = body?.extendedProperties?.private;
      if (method === 'DELETE' || !validTaggedEvent(data) || data.status === 'cancelled' || data.recurringEventId ||
          (method === 'PATCH' && url !== `${base}/${encodeURIComponent(data.id)}`) ||
          actual.pupsyncTerm !== expected.pupsyncTerm || eventKeyOf(actual) !== eventKeyOf(expected) ||
          actual.pupsyncHash !== expected.pupsyncHash) {
        throw new CalendarApiError(0, 'Google Calendar did not confirm the change. Check Calendar before retrying.');
      }
      return data;
    }

    return {
      async listTagged() {
        const items = [];
        const ids = new Set();
        const tokens = new Set();
        let pageToken = '';
        for (let page = 0; page < MAX_PAGES; page++) {
          const url = new URL(base);
          url.searchParams.set('privateExtendedProperty', 'pupsync=true');
          url.searchParams.set('singleEvents', 'false');
          url.searchParams.set('maxResults', String(PAGE_SIZE));
          if (pageToken) url.searchParams.set('pageToken', pageToken);
          const data = await call('GET', url.toString());
          const next = data?.nextPageToken;
          if (!Array.isArray(data?.items) || (next !== undefined && (!nonempty(next) || tokens.has(next)))) {
            throw new CalendarApiError(0, 'Incomplete Google Calendar event list.');
          }
          for (const item of data.items) {
            if (!validTaggedEvent(item) || ids.has(item.id)) {
              throw new CalendarApiError(0, 'Invalid or repeated Google Calendar event.');
            }
            ids.add(item.id);
            items.push(item);
          }
          if (!next) return items;
          tokens.add(next);
          pageToken = next;
        }
        throw new CalendarApiError(0, 'Too many pages of PUPSync events');
      },
      /**
       * Read-only list of every event in a time window, for the legacy
       * warning. Stops after a few pages; a partial list only means a
       * smaller warning count.
       */
      async listWindow({ timeMin, timeMax }) {
        const items = [];
        let pageToken = '';
        for (let page = 0; page < LEGACY_SCAN_MAX_PAGES; page++) {
          const url = new URL(base);
          url.searchParams.set('timeMin', timeMin);
          url.searchParams.set('timeMax', timeMax);
          url.searchParams.set('singleEvents', 'false');
          url.searchParams.set('maxResults', String(PAGE_SIZE));
          if (pageToken) url.searchParams.set('pageToken', pageToken);
          const data = await call('GET', url.toString());
          if (Array.isArray(data?.items)) items.push(...data.items);
          pageToken = data?.nextPageToken || '';
          if (!pageToken) break;
        }
        return items;
      },
      insert(payload) {
        return call('POST', base, payload);
      },
      patch(id, payload) {
        return call('PATCH', `${base}/${encodeURIComponent(id)}`, payload);
      },
      remove(id) {
        return call('DELETE', `${base}/${encodeURIComponent(id)}`);
      }
    };
  }

  function sameIds(confirmed, targets) {
    if (!Array.isArray(confirmed) || confirmed.length !== targets.length) return false;
    const ids = new Set(confirmed);
    return ids.size === targets.length && targets.every((item) => ids.has(item.id));
  }

  function codeOf(item) {
    return normalizeSubjectCode(item.extendedProperties.private.pupsyncSubjectCode);
  }

  function meetingSummary(item) {
    return { id: item.id, summary: item.summary || codeOf(item), subjectCode: codeOf(item) };
  }

  // A missing earlier meeting can change the sorted rank of every later
  // meeting. Keep exact source slots on their original IDs and remote keys.
  // A single remaining pair can represent a time edit. Never guess among
  // several unmatched slots (or move a meeting to another section).
  function alignSourceSlots(events, existing) {
    const sections = new Map();
    function section(key) {
      const prefix = key.slice(0, key.lastIndexOf('__'));
      if (!sections.has(prefix)) sections.set(prefix, { remote: [], desired: [] });
      return sections.get(prefix);
    }
    for (const item of [...Object.values(existing.matched), ...Object.values(existing.adoptable)]) {
      const priv = item.extendedProperties.private;
      if (priv.pupsyncEventKey) section(priv.pupsyncEventKey).remote.push(priv);
    }
    const aligned = events.slice();
    events.forEach((event, index) => section(event.eventKey).desired.push(index));
    for (const { remote, desired } of sections.values()) {
      if (!remote.length || !desired.length) continue;
      const available = new Set(desired.map((index) => events[index].eventKey));
      if (available.size !== desired.length) return null;
      const remaining = new Set(remote);
      const unmatched = [];
      const keys = new Map();
      for (const index of desired) {
        const source = events[index].payload.extendedProperties.private.pupsyncSourceSlot;
        const matches = remote.filter((priv) => source && priv.pupsyncSourceSlot === source);
        if (matches.length > 1) return null;
        if (!matches.length) {
          unmatched.push(index);
          continue;
        }
        if (!remaining.delete(matches[0])) return null;
        keys.set(index, matches[0].pupsyncEventKey);
        available.delete(matches[0].pupsyncEventKey);
      }
      if (remaining.size && unmatched.length) {
        if (remaining.size !== 1 || unmatched.length !== 1) return null;
        keys.set(unmatched[0], [...remaining][0].pupsyncEventKey);
      } else if (unmatched.length) {
        // Inserting an earlier meeting can occupy a later meeting's rank.
        const free = available.values();
        for (const index of unmatched) keys.set(index, free.next().value);
      }
      for (const [index, eventKey] of keys) {
        const event = events[index];
        if (eventKey === event.eventKey) continue;
        const payload = JSON.parse(JSON.stringify(event.payload));
        payload.extendedProperties.private.pupsyncEventKey = eventKey;
        aligned[index] = { ...event, eventKey, payload };
      }
    }
    return aligned;
  }

  // Only tagged legacy events reach this check. Their numeric index alone
  // cannot distinguish a new section or a missing earlier meeting. Compare
  // the weekly slot independent of the first week or the host time zone.
  function legacyEvidence(item) {
    const section = String(item.description || '').match(/^Section:[ \t]*(.*)$/im)?.[1];
    const week = 7 * 86400000;
    return {
      section: normalizeSubjectCode(section),
      start: Date.parse(item.start?.dateTime) % week,
      end: Date.parse(item.end?.dateTime) % week
    };
  }

  function sameLegacyMeeting(item, event) {
    const old = item.legacyEvidence || legacyEvidence(item);
    const desired = legacyEvidence(event.payload);
    const section = normalizeSubjectCode(event.section) || 'N/A';
    return old.section === section && old.start === desired.start && old.end === desired.end;
  }

  // Older masters have only a course code and numeric meeting index. Migrate
  // an unambiguous match in place, never guess between sections or duplicates.
  function matchMeetings(events, existing, repeatedCodes) {
    const { matched, adoptable, duplicates, ambiguous } = existing;
    const duplicateKeys = new Set(duplicates.map((item) => eventKeyOf(item.extendedProperties.private)));
    const desired = new Set();
    const legacySlots = new Set();
    for (const event of events) {
      const priv = event.payload.extendedProperties.private;
      const key = eventKeyOf(priv);
      const old = legacyKey(priv);
      if (!key || key !== event.eventKey || desired.has(key) || duplicateKeys.has(key)) return false;
      desired.add(key);
      if (old !== key && (matched[old] || adoptable[old])) {
        if (repeatedCodes.has(eventSubjectCode(event)) || !sameLegacyMeeting(matched[old] || adoptable[old], event)) {
          return false;
        }
        if (legacySlots.has(old) || duplicateKeys.has(old) || matched[key] || adoptable[key]) return false;
        legacySlots.add(old);
        if (matched[old]) matched[key] = matched[old];
        else if (!ambiguous.has(old)) adoptable[key] = adoptable[old];
        else return false;
      }
      const item = matched[key] || adoptable[key];
      if ((!matched[key] && ambiguous.has(key)) || (item && codeOf(item) !== eventSubjectCode(event))) return false;
    }
    for (const old of legacySlots) {
      delete matched[old];
      delete adoptable[old];
    }
    return true;
  }

  // Shared by the read-only preview and the fresh, authoritative import listing.
  function planTerm(events, existing, onSchedule, keepSubjectCodes, repeatedSubjectCodes) {
    events = alignSourceSlots(events, existing);
    if (!events || !matchMeetings(events, existing, new Set(repeatedSubjectCodes))) {
      return {
        ok: false,
        aborted: true,
        error: 'Could not distinguish these Calendar meetings. Check duplicate classes and sections before importing.'
      };
    }

    // Compare with every scraped code, including unticked and unreadable rows.
    const scheduleSet = new Set(
      (Array.isArray(onSchedule) ? onSchedule : []).map(normalizeSubjectCode).filter(Boolean)
    );
    const importedCodes = new Set(events.map(eventSubjectCode).filter(Boolean));
    const canRemove =
      events.length > 0 && scheduleSet.size > 0 && [...importedCodes].every((code) => scheduleSet.has(code));
    const keep = new Set([
      ...scheduleSet,
      ...(keepSubjectCodes || []).map(normalizeSubjectCode).filter(Boolean)
    ]);
    const masters = removableEvents(existing);
    let toRemove = canRemove ? masters.filter((item) => !keep.has(codeOf(item))) : [];
    // A half-loaded SIAS page looks like a mass drop. Hold removal when it
    // would take all of this term's classes, or 2 or more classes that are
    // half or more of them. Smaller drops still require explicit confirmation.
    const existingCodes = new Set(masters.map(codeOf));
    const dropCodes = new Set(toRemove.map(codeOf));
    const drops = dropCodes.size;
    const held =
      drops > 0 && (drops >= existingCodes.size || (drops >= 2 && drops * 2 >= existingCodes.size))
        ? drops
        : 0;
    if (held) toRemove = [];
    return { events, canRemove, importedCodes, drops, held, toRemove };
  }

  // Pass only matching metadata to the popup. No descriptions or attendees.
  function previewSnapshot({ matched, adoptable, duplicates, ambiguous }) {
    function compact(item) {
      const { pupsyncSubjectCode, pupsyncMeetingIndex, pupsyncEventKey,
        pupsyncSourceSlot, pupsyncHash } = item.extendedProperties.private;
      return { id: item.id, ...(!pupsyncEventKey && { legacyEvidence: legacyEvidence(item) }),
        extendedProperties: { private: {
        pupsyncSubjectCode, pupsyncMeetingIndex, pupsyncEventKey, pupsyncSourceSlot, pupsyncHash
      } } };
    }
    const group = entries => Object.fromEntries(
      Object.entries(entries).map(([key, item]) => [key, compact(item)])
    );
    return { matched: group(matched), adoptable: group(adoptable),
      duplicates: duplicates.map(compact), ambiguous: [...ambiguous] };
  }

  function previewTerm(events, snapshot, subjects, termKey) {
    if (!snapshot) return { events, statuses: events.map(() => 'Check on sync') };
    const existing = {
      ...snapshot, matched: { ...snapshot.matched }, adoptable: { ...snapshot.adoptable },
      ambiguous: new Set(snapshot.ambiguous)
    };
    const repeated = new Set();
    const codes = scheduleSubjectCodes(subjects, repeated);
    const plan = planTerm(events, existing, codes, [], repeated);
    if (plan.error) return plan;
    const statuses = plan.events.map(({ eventKey, payload }) => {
      const current = existing.matched[eventKey];
      if (!current) return existing.adoptable[eventKey] ? 'Update' : 'New';
      const priv = current.extendedProperties.private;
      const hash = tagPayload(payload, termKey).extendedProperties.private.pupsyncHash;
      return eventKeyOf(priv) === eventKey && priv.pupsyncHash === hash ? 'Unchanged' : 'Update';
    });
    return { events: plan.events, statuses, drops: plan.toRemove.map(codeOf), held: plan.held };
  }

  /**
   * Sync one term.
   * @param {object} opts
   * @param {object} opts.client createClient() result
   * @param {Array} opts.events PUPUtils.buildCalendarEvents output
   * @param {string} opts.termKey buildTermKey output
   * @param {string[]} [opts.scheduleSubjectCodes] every code on the scraped
   *   SIAS schedule (scheduleSubjectCodes()). A class event is removed as
   *   dropped only when its code is missing from this list, so parse-error,
   *   no-meeting and unticked subjects are never removed. Nothing is removed
   *   (removalSkipped) when the list is missing, empty, or lacks a code that
   *   is being imported in this run.
   * @param {string[]} [opts.repeatedSubjectCodes] ambiguous codes across all scraped sections
   * @param {string[]} [opts.keepSubjectCodes] extra codes to leave alone
   * @param {string[]} [opts.confirmedDropIds] exact event IDs approved for removal
   * @param {function} [opts.onProgress] (done, total, counts)
   */
  async function syncTerm({
    client,
    events,
    termKey,
    semesterStart,
    semesterEnd,
    scheduleSubjectCodes: onSchedule,
    keepSubjectCodes = [],
    repeatedSubjectCodes = [],
    confirmedDropIds = [],
    onProgress
  }) {
    if (!termKey) {
      return { ok: false, noTerm: true, error: NO_TERM_ERROR, aborted: true };
    }
    let existing;
    try {
      existing = classifyTaggedEvents(await client.listTagged(), {
        termKey,
        semesterStart,
        semesterEnd
      });
    } catch (err) {
      // Never fall back to a stale local map: abort before any write.
      return {
        ok: false,
        aborted: true,
        status: err?.status || 0,
        error: err?.message || String(err)
      };
    }

    const plan = planTerm(events, existing, onSchedule, keepSubjectCodes, repeatedSubjectCodes);
    if (plan.error) return plan;
    const { canRemove, importedCodes, drops, held, toRemove } = plan;
    events = plan.events;
    if (!sameIds(confirmedDropIds, toRemove)) {
      return {
        ok: false,
        aborted: true,
        needsDropConfirmation: true,
        drops: toRemove.map(meetingSummary)
      };
    }

    // A missing slot may be an unticked section or a parse failure. Surface
    // it for review without proposing deletion of a still-enrolled course.
    const desiredKeys = new Set(events.map((event) => event.eventKey));
    const retainedMeetings = Object.entries(existing.matched)
      .filter(([key, item]) => !desiredKeys.has(key) && importedCodes.has(codeOf(item)))
      .map(([, item]) => meetingSummary(item));

    const map = {};
    const syncedHashes = {};
    const dropping = new Set(toRemove.map((item) => item.id));
    for (const [key, item] of Object.entries(existing.matched)) {
      map[key] = item.id;
      const hash = item.extendedProperties.private.pupsyncHash;
      if (hash) syncedHashes[key] = hash;
    }
    const counts = { created: 0, updated: 0, unchanged: 0, adopted: 0, removed: 0 };
    const steps = events.length + toRemove.length;
    let done = 0;

    const report = () => {
      if (onProgress) onProgress(done, steps, { ...counts });
    };

    const partial = (err) => ({
      ok: false,
      partial: true,
      status: err?.status || 0,
      error: err?.message || String(err),
      uncertain: !err?.status || err.status >= 500 ? 1 : 0,
      done,
      removalPending: toRemove.length - counts.removed,
      total: steps,
      ...counts,
      map
    });

    for (const ev of events) {
      const key = ev.eventKey;
      const payload = tagPayload(ev.payload, termKey);
      const hash = payload.extendedProperties.private.pupsyncHash;
      try {
        const mine = existing.matched[key];
        const legacy = existing.adoptable[key];
        if (mine) {
          if (eventKeyOf(mine.extendedProperties.private) === key && mine.extendedProperties.private.pupsyncHash === hash) {
            counts.unchanged++;
            map[key] = mine.id;
          } else {
            try {
              await client.patch(mine.id, payload);
              counts.updated++;
              map[key] = mine.id;
            } catch (err) {
              if (err?.status !== 404 && err?.status !== 410) throw err;
              const made = await client.insert(payload);
              counts.created++;
              map[key] = made.id;
            }
          }
        } else if (legacy) {
          await client.patch(legacy.id, payload);
          counts.adopted++;
          counts.updated++;
          map[key] = legacy.id;
        } else {
          const made = await client.insert(payload);
          counts.created++;
          map[key] = made.id;
        }
      } catch (err) {
        return partial(err);
      }
      syncedHashes[key] = hash;
      done++;
      report();
    }

    for (const item of toRemove) {
      try {
        await client.remove(item.id);
      } catch (err) {
        if (err?.status !== 404 && err?.status !== 410) return partial(err);
      }
      const key = eventKeyOf(item.extendedProperties.private);
      delete map[key];
      delete syncedHashes[key];
      counts.removed++;
      done++;
      report();
    }

    const removableIds = [
      ...Object.values(map),
      ...existing.duplicates.filter((item) => !dropping.has(item.id)).map((item) => item.id)
    ];
    return {
      ok: true,
      total: events.length,
      done: events.length,
      ...counts,
      map,
      syncedHashes,
      retainedMeetings,
      ...(canRemove && !held ? {} : { removalSkipped: true }),
      ...(held ? { removalHeld: held } : {}),
      removedClasses: held ? 0 : drops,
      removableIds,
      removableCount: removableIds.length
    };
  }

  /**
   * Undo: delete every PUPSync event of this term (series masters only).
   * Lists from Google every time; the local map is never trusted alone.
   */
  async function removeTerm({ client, termKey, semesterStart, semesterEnd, confirmedIds }) {
    if (!termKey) return { ok: false, noTerm: true, error: NO_TERM_ERROR };
    let existing;
    try {
      existing = classifyTaggedEvents(await client.listTagged(), {
        termKey,
        semesterStart,
        semesterEnd
      });
    } catch (err) {
      return { ok: false, aborted: true, status: err?.status || 0, error: err?.message || String(err) };
    }
    const targets = removableEvents(existing);
    if (!sameIds(confirmedIds, targets)) {
      return {
        ok: false,
        aborted: true,
        needsRemovalConfirmation: true,
        removableIds: targets.map((item) => item.id),
        error: 'Calendar events changed. Review this semester again before removing events.'
      };
    }
    let removed = 0;
    let alreadyGone = 0;
    for (const item of targets) {
      try {
        await client.remove(item.id);
        removed++;
      } catch (err) {
        if (err?.status === 404 || err?.status === 410) {
          alreadyGone++;
          continue;
        }
        return {
          ok: false,
          partial: true,
          status: err?.status || 0,
          error: err?.message || String(err),
          uncertain: !err?.status || err.status >= 500 ? 1 : 0,
          removed,
          alreadyGone,
          total: targets.length
        };
      }
    }
    return { ok: true, removed, alreadyGone, total: targets.length, removableIds: [] };
  }

  /** One sync or undo at a time. */
  function createLock() {
    let busy = false;
    return {
      get busy() {
        return busy;
      },
      async run(fn) {
        if (busy) return { ok: false, busy: true, error: 'Already syncing. Wait for it to finish.' };
        busy = true;
        try {
          return await fn();
        } finally {
          busy = false;
        }
      }
    };
  }

  PUPCalendarSync = {
    CalendarApiError,
    NO_TERM_ERROR,
    normalizeSemester,
    buildTermKey,
    normalizeSubjectCode,
    scheduleSubjectCodes,
    buildImportMessage,
    payloadHash,
    tagPayload,
    classifyTaggedEvents,
    previewSnapshot,
    previewTerm,
    removableEvents,
    findLegacyLookalikes,
    legacyScanWindow,
    createClient,
    syncTerm,
    removeTerm,
    createLock
  };
  globalThis.PUPCalendarSync = PUPCalendarSync;
}
