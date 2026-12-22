/**
 * Service worker tests: real background/service_worker.js, fake chrome.* and
 * an in-memory Google Calendar. Messages are shaped like the popup's.
 * Run: node test/service-worker.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadServiceWorker } = require('./sw-harness');

const root = path.join(__dirname, '..');
const ctx = { console, URL, setTimeout, clearTimeout };
vm.createContext(ctx);
for (const f of ['shared/constants.js', 'shared/utils.js', 'shared/calendar-sync.js', 'dev/fake-calendar.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const PUPSYNC = vm.runInContext('PUPSYNC', ctx);
const S = vm.runInContext('PUPCalendarSync', ctx);
const U = vm.runInContext('PUPUtils', ctx);
const Fake = vm.runInContext('PUPFakeCalendar', ctx);
const K = PUPSYNC.STORAGE_KEYS;
const T = PUPSYNC.MESSAGE_TYPES;

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error('FAIL:', msg);
  }
}

const FIRST = { schoolYearCode: '2627', semester: 'First' };
const SECOND = { schoolYearCode: '2627', semester: 'Second' };
const T1 = { term: FIRST, start: '2026-08-31', end: '2026-12-19' };
const T2 = { term: SECOND, start: '2027-01-20', end: '2027-05-29' };

const subj = (code, title, day, start, end) => ({
  subjectCode: code,
  description: title,
  faculty: 'SANTOS JR., RAMON',
  section: 'BSIT 2-1N',
  meetings: [{ day, time: { start, end }, type: 'Lecture' }]
});
const COMP016 = subj('COMP 016', 'Web Development', 'Monday', '09:00', '12:00');
const COMP017 = subj('COMP 017', 'Data Structures', 'Wednesday', '13:00', '16:00');
const GEED = subj('GEED 004', 'Mathematics in the Modern World', 'Friday', '07:30', '10:30');

/**
 * The import message the popup sends. `scraped` is every subject on the SIAS
 * page; `imported` is what becomes events (ticked, parsed). Defaults to all.
 */
function importMessage({ term, start, end }, scraped, imported = scraped) {
  return S.buildImportMessage({
    type: T.IMPORT,
    state: { subjects: scraped, term, semesterStart: start, semesterEnd: end, subjectColors: {}, noClassDates: [] },
    calendarSubjects: imported
  });
}
const removeMessage = ({ term, start, end }, confirmedIds) => ({ type: T.REMOVE_TERM_EVENTS, term, semesterStart: start, semesterEnd: end, confirmedIds });
const checkMessage = ({ term, start, end }) => ({ type: T.CHECK_SYNCED_EVENTS, term, semesterStart: start, semesterEnd: end });

/** True only for the real, non-empty no-term error. */
const isNoTermError = (e) => typeof S.NO_TERM_ERROR === 'string' && S.NO_TERM_ERROR.length > 0 && e === S.NO_TERM_ERROR;

const snapshot = (cal) => JSON.stringify([...cal.events.entries()].sort());
const codesOf = (cal) =>
  [...cal.events.values()]
    .map((e) => `${e.extendedProperties?.private?.pupsyncTerm}|${e.extendedProperties?.private?.pupsyncSubjectCode}`)
    .sort();

async function confirmProposedDrops(sw, cal, request) {
  const writesBefore = cal.writes().length;
  const review = await sw.send(request);
  assert(review.needsDropConfirmation && review.drops?.length, 'Drop review names the proposed series');
  assert(cal.writes().length === writesBefore, 'Drop review precedes all calendar writes');
  return sw.send({ ...request, confirmedDropIds: review.drops?.map(({ id }) => id) || [] });
}

async function main() {
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const req = { ...importMessage(T1, [COMP016]), operationId: 'first-run' };
    const result = await sw.send(req);
    assert(result.operationId === req.operationId && sw.sent.every(m => m.operationId === req.operationId && m.termKey === '2627-first'), 'A07 all import broadcasts and callback identify the operation and term');
    const check = await sw.send(checkMessage(T1));
    assert(Object.keys(check.syncedHashes).length === 1 && JSON.stringify(check.syncedHashes) === JSON.stringify(result.syncedHashes), 'A07 returned hashes agree with the tagged check');
    const [id] = result.removableIds;
    const changed = { ...cal.events.get(id), id: 'remote-replacement' };
    cal.events.delete(id);
    cal.seed(changed);
    cal.resetCalls();
    const mismatch = await sw.send(removeMessage(T1, check.removableIds));
    assert(mismatch.needsRemovalConfirmation && mismatch.removableIds.includes(changed.id) && cal.writes().length === 0, 'A07 swapped ID at same count requires fresh approval');
    const held = await sw.send(removeMessage(T1));
    assert(held.needsRemovalConfirmation && cal.events.size === 1, 'A07 missing confirmation never removes events');
  }

  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal, local: { [K.SYNCED_EVENTS_BY_TERM]: 'broken' }, session: null });
    const message = importMessage(T1, [COMP016]);
    const set = sw.storage.local.set;
    sw.storage.local.set = async () => { throw new Error('Quota exceeded'); };
    const imported = await sw.send(message);
    assert(imported.created === 1 && imported.storageWarning, 'A10 reports confirmed creation despite a metadata failure');
    assert(sw.sent.filter(m => m.type === T.IMPORT_COMPLETE).length === 1, 'A10 emits one terminal broadcast');
    assert(!(K.OAUTH_TOKEN in sw.storage.local.data), 'A12 missing session storage never sends a token to local storage');
    const checked = await sw.send(checkMessage(T1));
    assert(checked.ok && checked.storageWarning && checked.removableIds.length === 1, 'A10 a verified remote check survives local storage failure');
    sw.storage.local.set = set;
    cal.resetCalls();
    const retry = await sw.send(message);
    assert(retry.unchanged === 1 && !cal.writes().length, 'A10 recovery lists remote data without duplicating the series');
    assert(Object.keys(sw.storage.local.data[K.SYNCED_EVENTS_BY_TERM]['2627-first']).length === 1, 'A10 retry repairs a malformed local map');
    sw.storage.local.set = async () => { throw new Error('Quota exceeded'); };
    const removed = await sw.send(removeMessage(T1, checked.removableIds));
    assert(removed.ok && removed.removed === 1 && removed.storageWarning, 'A10 reports confirmed removal despite a metadata failure');
  }

  {
    const session = { [K.AUTO_OPENED_TABS]: Array.from({ length: 51 }, (_, i) => i + 1) };
    const sw = loadServiceWorker({ calendar: Fake.create(), session });
    let currentTab = 52;
    let opened = 0;
    sw.ctx.chrome.action.openPopup = async () => { opened++; };
    sw.ctx.chrome.tabs.get = async id => ({ id, url: 'https://sis2.pup.edu.ph/student/schedule', active: true });
    sw.ctx.chrome.tabs.query = async () => [{ id: currentTab }];
    await sw.ctx.maybeOpenPopupForTab(currentTab);
    currentTab = 1;
    await sw.ctx.maybeOpenPopupForTab(currentTab);
    assert(opened === 1 && sw.storage.session.data[K.AUTO_OPENED_TABS].length === 52, 'A21 all live tab IDs are remembered');
  }

  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const request = importMessage({ ...T1, end: '2027-02-29' }, [COMP016]);
    for (const type of [T.PREVIEW_EVENTS, T.IMPORT, T.REMOVE_TERM_EVENTS, T.CHECK_SYNCED_EVENTS]) {
      const response = await sw.send({ ...request, type });
      assert(response.error && !sw.authFlows.length && !cal.calls.length, `A11 ${type} checks invalid dates before Google access`);
    }
    const wrongTime = { ...COMP016, meetings: [{ day: 'Monday', time: { start: '08:60', end: '10:30' } }] };
    const response = await sw.send(importMessage(T1, [wrongTime]));
    assert(response.error && !sw.authFlows.length && !cal.calls.length, 'A11 rejects invalid slot times before Google access');
  }

  // ---- K1: a missing term stops with an error and never falls back ----

  // K1.1 Second-sem import, SIAS header unparsed (term null), stale LAST_TERM from first sem.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const r1 = await sw.send(importMessage(T1, [COMP016, COMP017]));
    assert(r1.created === 2, 'K1.1 setup: first sem imported');
    await sw.storage.local.set({ [K.LAST_TERM]: FIRST });
    const before = snapshot(cal);
    cal.resetCalls();
    const authBefore = sw.authFlows.length;
    const moved = { ...COMP016, meetings: [{ day: 'Tuesday', time: { start: '10:00', end: '13:00' }, type: 'Lecture' }] };
    const r = await sw.send(importMessage({ ...T2, term: null }, [moved, GEED]));
    assert(isNoTermError(r.error), `K1.1 null term: explicit error (${r.error})`);
    assert(cal.calls.length === 0, `K1.1 null term: zero Calendar calls (${cal.calls.map((c) => c.method).join(',')})`);
    assert(sw.authFlows.length === authBefore, 'K1.1 null term: no Google sign-in started');
    assert(snapshot(cal) === before, 'K1.1 null term: first sem events untouched');
    const errMsg = sw.sent.find((m) => m.type === T.IMPORT_ERROR);
    assert(errMsg && isNoTermError(errMsg.error), 'K1.1 null term: popup gets IMPORT_ERROR with the same text');
  }

  // K1.2 Null term, no LAST_TERM: must not invent a dates- key and create events.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const r = await sw.send(importMessage({ ...T2, term: null }, [COMP016, GEED]));
    assert(isNoTermError(r.error), 'K1.2 null term, dates only: explicit error');
    assert(cal.calls.length === 0 && cal.events.size === 0, 'K1.2 null term, dates only: zero Calendar calls, nothing created');
    const map = (await sw.storage.local.get(K.SYNCED_EVENTS_BY_TERM))[K.SYNCED_EVENTS_BY_TERM] || {};
    assert(Object.keys(map).length === 0, 'K1.2 null term, dates only: no local map saved');
  }

  // K1.3 Remove PUPSync classes with a null term and a stale LAST_TERM.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017]));
    await sw.storage.local.set({ [K.LAST_TERM]: FIRST });
    const before = snapshot(cal);
    cal.resetCalls();
    const r = await sw.send(removeMessage({ ...T2, term: null }));
    assert(r.ok === false && isNoTermError(r.error), `K1.3 remove, null term: explicit error (${r.error})`);
    assert(cal.calls.length === 0, 'K1.3 remove, null term: zero Calendar calls');
    assert(snapshot(cal) === before, 'K1.3 remove, null term: first sem events kept');
  }

  // K1.4 Silent popup-open check with a null term does not query Calendar for a stale term.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016]));
    await sw.storage.local.set({ [K.LAST_TERM]: FIRST });
    cal.resetCalls();
    const r = await sw.send(checkMessage({ ...T2, term: null }));
    assert(r.ok === false && cal.calls.length === 0, 'K1.4 check, null term: zero Calendar calls');
  }

  // K1.5 Term objects that do not name a known semester are refused too.
  for (const bad of [
    { schoolYearCode: '2627', semester: '' },
    { schoolYearCode: '2627', semester: 'Special' },
    { schoolYearCode: '', semester: 'First' },
    { schoolYearCode: '26-27', semester: 'First' }
  ]) {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const r = await sw.send(importMessage({ ...T1, term: bad }, [COMP016]));
    assert(isNoTermError(r.error) && cal.calls.length === 0, `K1.5 term ${JSON.stringify(bad)}: refused with zero Calendar calls`);
  }

  // K1.6 Semester names normalize to fixed values, so the same sem written two ways is one term.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const r1 = await sw.send(importMessage({ ...T1, term: { schoolYearCode: '2627', semester: 'First Semester' } }, [COMP016, COMP017]));
    cal.resetCalls();
    const r2 = await sw.send(importMessage({ ...T1, term: { schoolYearCode: '2627', semester: 'FIRST' } }, [COMP016, COMP017]));
    assert(r1.created === 2 && r1.termKey === '2627-first', `K1.6 "First Semester" -> 2627-first (${r1.termKey})`);
    assert(r2.unchanged === 2 && cal.writes().length === 0, 'K1.6 "FIRST" is the same term: zero writes');
  }

  // ---- K2: parse-error and no-meeting subjects are never removed as dropped ----

  const NSTP = subj('NSTP 002', 'Civic Welfare Training Service 2', 'Saturday', '08:00', '11:00');
  const idOf = (cal, code) =>
    [...cal.events.values()].find((e) => e.extendedProperties?.private?.pupsyncSubjectCode === code)?.id;

  // K2.1 Re-import where one class failed to parse, one has no meeting times, one was really dropped.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const r1 = await sw.send(importMessage(T1, [COMP016, COMP017, GEED, NSTP]));
    assert(r1.created === 4, 'K2.1 setup: four classes imported');
    const ids = { comp017: idOf(cal, 'COMP 017'), geed: idOf(cal, 'GEED 004'), nstp: idOf(cal, 'NSTP 002') };
    const before = { comp017: JSON.stringify(cal.events.get(ids.comp017)), geed: JSON.stringify(cal.events.get(ids.geed)) };
    cal.resetCalls();
    const parseErr = { ...COMP017, meetings: [], parseError: 'Could not read schedule' };
    const noMeeting = { ...GEED, meetings: [] };
    // The popup leaves parse errors out of the import list; no-meeting subjects build no events.
    const r = await confirmProposedDrops(sw, cal, importMessage(T1, [COMP016, parseErr, noMeeting], [COMP016, noMeeting]));
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').map((c) => c.id);
    assert(r.removed === 1, `K2.1 only the dropped class is removed (removed ${r.removed})`);
    assert(deletes.length === 1 && deletes[0] === ids.nstp, `K2.1 the one DELETE is the dropped class (${deletes.join(',')})`);
    assert(JSON.stringify(cal.events.get(ids.comp017)) === before.comp017, 'K2.1 parse-error subject event kept unchanged');
    assert(JSON.stringify(cal.events.get(ids.geed)) === before.geed, 'K2.1 no-meeting subject event kept unchanged');
    assert(!cal.events.has(ids.nstp), 'K2.1 dropped class event gone');
    const done = sw.sent.filter((m) => m.type === T.IMPORT_COMPLETE).pop();
    assert(done && done.result.removed === 1, 'K2.1 IMPORT_COMPLETE carries removed: 1 for the popup');
  }

  // K2.2 Unticked subject is on the schedule, so it is not removed either.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017]));
    cal.resetCalls();
    const r = await sw.send(importMessage(T1, [COMP016, { ...COMP017, excluded: true }], [COMP016]));
    assert(r.removed === 0 && !cal.calls.some((c) => c.method === 'DELETE'), 'K2.2 unticked subject not removed');
  }

  // K2.3 A message with no schedule list (older popup) removes nothing.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017]));
    cal.resetCalls();
    const msg = importMessage(T1, [COMP016]);
    delete msg.scheduleSubjectCodes;
    const r = await sw.send(msg);
    assert(r.removed === 0 && !cal.calls.some((c) => c.method === 'DELETE'), 'K2.3 no schedule list: zero DELETEs');
  }

  // K2.4 The popup's summary says "Removed N".
  {
    const one = U.importSummaryText({ created: 0, updated: 0, unchanged: 2, removed: 1, removedClasses: 1 });
    const mixed = U.importSummaryText({ created: 1, updated: 1, unchanged: 0, removed: 2, removedClasses: 2 });
    const twoForOne = U.importSummaryText({ created: 0, updated: 0, unchanged: 2, removed: 2, removedClasses: 1 });
    assert(one === 'Up to date. Removed 1 event for a dropped class.', `K2.4 summary, removed only (${one})`);
    assert(mixed === 'In Google Calendar: 1 added, 1 updated. Removed 2 events for dropped classes.', `K2.4 summary, mixed (${mixed})`);
    assert(twoForOne === 'Up to date. Removed 2 events for a dropped class.', `K2.4 summary, two events of one class (${twoForOne})`);
    assert(U.subjectCountText(1) === '1 subject' && U.subjectCountText(8) === '8 subjects', 'K2.4 header count: 1 subject, 8 subjects');
  }

  // K2.5 An empty schedule list is not a schedule: zero DELETEs, removalSkipped.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017, GEED, NSTP]));
    const before = snapshot(cal);
    cal.resetCalls();
    const msg = importMessage(T1, [COMP016]);
    msg.scheduleSubjectCodes = [];
    const r = await sw.send(msg);
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').length;
    assert(deletes === 0, `K2.5 empty schedule list: zero DELETEs (${deletes})`);
    assert(r.removed === 0 && r.removalSkipped === true, `K2.5 empty schedule list: removed 0 and removalSkipped (${r.removed}, ${r.removalSkipped})`);
    assert(snapshot(cal) === before, 'K2.5 empty schedule list: all four events unchanged');
  }

  // K2.6 A schedule list missing a code that is being imported is incomplete: skip removal.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017, GEED, NSTP]));
    const before = snapshot(cal);
    cal.resetCalls();
    const msg = importMessage(T1, [COMP016, COMP017, GEED]);
    msg.scheduleSubjectCodes = ['COMP 017', 'GEED 004'];
    const r = await sw.send(msg);
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').length;
    assert(deletes === 0, `K2.6 list missing imported COMP 016: zero DELETEs (${deletes})`);
    assert(r.removed === 0 && r.removalSkipped === true, `K2.6 list missing an imported code: removed 0 and removalSkipped (${r.removed}, ${r.removalSkipped})`);
    assert(snapshot(cal) === before, 'K2.6 list missing an imported code: NSTP 002 kept, nothing changed');
  }

  // K2.7 Removal that would take every class this term has in Calendar is held.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017]));
    cal.resetCalls();
    const r = await sw.send(importMessage(T1, [GEED]));
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').length;
    assert(deletes === 0, `K2.7 all existing classes missing: zero DELETEs (${deletes})`);
    assert(r.removed === 0 && r.removalSkipped === true && r.removalHeld === 2, `K2.7 all missing: removed 0, removalSkipped, removalHeld 2 (${r.removed}, ${r.removalSkipped}, ${r.removalHeld})`);
    assert(idOf(cal, 'COMP 016') && idOf(cal, 'COMP 017'), 'K2.7 both old classes still in Calendar');
    assert(r.created === 1, 'K2.7 the new class is still added');
  }

  // K2.8 Half-rendered SIAS table: 3 of 4 classes missing is more than half, so removal is held.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017, GEED, NSTP]));
    const before = snapshot(cal);
    cal.resetCalls();
    const r = await sw.send(importMessage(T1, [COMP016]));
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').length;
    assert(deletes === 0, `K2.8 3 of 4 missing: zero DELETEs (${deletes})`);
    assert(r.removed === 0 && r.removalSkipped === true && r.removalHeld === 3, `K2.8 3 of 4 missing: removed 0, removalSkipped, removalHeld 3 (${r.removed}, ${r.removalSkipped}, ${r.removalHeld})`);
    assert(snapshot(cal) === before, 'K2.8 3 of 4 missing: calendar unchanged');
    const done = sw.sent.filter((m) => m.type === T.IMPORT_COMPLETE).pop();
    assert(done && done.result.removalHeld === 3, 'K2.8 IMPORT_COMPLETE carries removalHeld: 3 for the popup');
    const text = U.importSummaryText(r);
    assert(
      text ===
        "Nothing changed. 3 classes in your calendar aren't on this page, so they were kept. Reload your SIAS schedule. If you dropped a class, review its events in Google Calendar.",
      `K2.8 popup tells the student to reopen SIAS and import again (${text})`
    );
    const parts = U.importSummaryParts(r);
    assert(
      parts &&
        parts.title === 'Nothing changed' &&
        parts.body ===
          "3 classes in your calendar aren't on this page, so they were kept. Reload your SIAS schedule. If you dropped a class, review its events in Google Calendar.",
      `K2.8 held result splits into a title and a body (${JSON.stringify(parts)})`
    );
    assert(U.importSummaryParts({ created: 1, removalHeld: 1 }) === null, 'K2.8 held parts only when nothing was added or updated');
    const removedHeld = U.importSummaryParts({ removed: 2, removedClasses: 1, removalHeld: 1 });
    assert(
      removedHeld && removedHeld.title === 'Up to date' &&
        removedHeld.body === "Removed 2 events for a dropped class. 1 class in your calendar isn't on this page, so it was kept. Reload your SIAS schedule. If you dropped a class, review its events in Google Calendar.",
      `K2.8 removed and held: Up to date title, both lines in the body (${JSON.stringify(removedHeld)})`
    );
  }

  // K2.9 A normal single drop (1 of 4) still removes, with no held note.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017, GEED, NSTP]));
    const nstp = idOf(cal, 'NSTP 002');
    cal.resetCalls();
    const r = await confirmProposedDrops(sw, cal, importMessage(T1, [COMP016, COMP017, GEED]));
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').map((c) => c.id);
    assert(deletes.length === 1 && deletes[0] === nstp, `K2.9 single drop: one DELETE, the dropped class (${deletes.join(',')})`);
    assert(r.removed === 1 && r.removalSkipped === false && !r.removalHeld, `K2.9 single drop: removed 1, not skipped, nothing held (${r.removed}, ${r.removalSkipped}, ${r.removalHeld})`);
    const text = U.importSummaryText(r);
    assert(r.removedClasses === 1, `K2.9 removedClasses is 1 (${r.removedClasses})`);
    assert(text === 'Up to date. Removed 1 event for a dropped class.', `K2.9 summary has no held note (${text})`);
  }

  // K2.17 Dropping one lecture+lab class removes both its events but counts one class.
  {
    const LECLAB = {
      ...subj('COMP 009', 'Object Oriented Programming', 'Saturday', '07:30', '10:30'),
      meetings: [
        { day: 'Saturday', time: { start: '07:30', end: '10:30' }, type: 'Lecture' },
        { day: 'Sunday', time: { start: '10:30', end: '12:30' }, type: 'Lab' }
      ]
    };
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const r1 = await sw.send(importMessage(T1, [COMP016, COMP017, GEED, LECLAB]));
    assert(r1.created === 5, `K2.17 setup: 3 classes plus a lecture and a lab (${r1.created})`);
    cal.resetCalls();
    const r = await confirmProposedDrops(sw, cal, importMessage(T1, [COMP016, COMP017, GEED]));
    const deletes = cal.calls.filter((c) => c.method === 'DELETE').length;
    assert(deletes === 2 && r.removed === 2, `K2.17 lecture+lab drop: both events removed (${deletes}, ${r.removed})`);
    assert(r.removedClasses === 1, `K2.17 lecture+lab drop: removedClasses is 1 (${r.removedClasses})`);
    assert(!r.removalHeld, `K2.17 lecture+lab drop: nothing held (${r.removalHeld})`);
    const text = U.importSummaryText(r);
    assert(text === 'Up to date. Removed 2 events for a dropped class.', `K2.17 summary says one dropped class (${text})`);
  }

  // K2.10 Held note wording, one class, after other changes.
  {
    const text = U.importSummaryText({ created: 1, updated: 0, unchanged: 0, removed: 0, removalHeld: 1 });
    assert(
      text ===
        "In Google Calendar: 1 added. 1 class in your calendar isn't on this page, so it was kept. Reload your SIAS schedule. If you dropped a class, review its events in Google Calendar.",
      `K2.10 held note, singular (${text})`
    );
  }

  // K2.11 to K2.16 Hold rule: all codes, or 2+ codes that are half or more. A single drop goes ahead
  // unless it is the only code.
  {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const pool = Array.from({ length: 8 }, (_, i) =>
      subj(`HOLD ${String(i + 1).padStart(3, '0')}`, `Hold Rule Class ${i + 1}`, days[i % 6], i < 6 ? '07:30' : '13:00', i < 6 ? '10:30' : '16:00')
    );
    const cases = [
      { name: 'K2.11 2 of 4 dropped is held', total: 4, drop: 2, held: true },
      { name: 'K2.12 3 of 6 dropped is held', total: 6, drop: 3, held: true },
      { name: 'K2.13 4 of 8 dropped is held', total: 8, drop: 4, held: true },
      { name: 'K2.14 1 of 2 dropped goes ahead', total: 2, drop: 1, held: false },
      { name: 'K2.15 1 of 1 dropped is held', total: 1, drop: 1, held: true, keepNew: true },
      { name: 'K2.16 2 of 5 dropped goes ahead', total: 5, drop: 2, held: false }
    ];
    for (const c of cases) {
      const cal = Fake.create();
      const sw = loadServiceWorker({ calendar: cal });
      const all = pool.slice(0, c.total);
      await sw.send(importMessage(T1, all));
      const before = snapshot(cal);
      cal.resetCalls();
      // 1 of 1: the re-import has a different class, so the old one is the only code and all of them.
      const kept = c.keepNew ? [GEED] : all.slice(0, c.total - c.drop);
      const request = importMessage(T1, kept);
      const r = c.held ? await sw.send(request) : await confirmProposedDrops(sw, cal, request);
      const deletes = cal.calls.filter((x) => x.method === 'DELETE').length;
      if (c.held) {
        assert(deletes === 0, `${c.name}: zero DELETEs (${deletes})`);
        assert(r.removed === 0 && r.removalSkipped === true && r.removalHeld === c.drop, `${c.name}: removed 0, removalSkipped, removalHeld ${c.drop} (${r.removed}, ${r.removalSkipped}, ${r.removalHeld})`);
        if (!c.keepNew) assert(snapshot(cal) === before, `${c.name}: calendar unchanged`);
      } else {
        assert(deletes === c.drop, `${c.name}: ${c.drop} DELETEs (${deletes})`);
        assert(r.removed === c.drop && r.removalSkipped === false && !r.removalHeld, `${c.name}: removed ${c.drop}, not skipped, nothing held (${r.removed}, ${r.removalSkipped}, ${r.removalHeld})`);
      }
    }
  }

  // ---- Undo count matches what undo removes ----

  // U.1 An untermed v0.2.3 event in this term's window is in the map but not in the undo count.
  {
    const cal = Fake.create();
    const [legacy] = U.buildCalendarEvents([COMP017], T1.start, T1.end, {}, []);
    const legacyId = cal.seed(JSON.parse(JSON.stringify(legacy.payload)));
    const sw = loadServiceWorker({ calendar: cal });
    const imp = await sw.send(importMessage(T1, [COMP016, COMP017], [COMP016]));
    assert(imp.removableCount === 1, `U.1 import reports 1 removable (${imp.removableCount})`);
    const check = await sw.send(checkMessage(T1));
    assert(Object.keys(check.syncedEvents).length === 2, 'U.1 check map still lists the v0.2.3 event for update labels');
    assert(check.removableCount === 1, `U.1 check counts 1 removable (${check.removableCount})`);
    const undo = await sw.send(removeMessage(T1, check.removableIds));
    assert(undo.ok && undo.removed + undo.alreadyGone === check.removableCount, `U.1 undo removed what the confirm said (${undo.removed})`);
    assert(cal.events.has(legacyId), 'U.1 v0.2.3 event left alone by undo');
  }

  // U.2 Events kept for a parse-error subject still count, since undo removes them.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016, COMP017]));
    const parseErr = { ...COMP017, meetings: [], parseError: 'Could not read schedule' };
    const imp = await sw.send(importMessage(T1, [COMP016, parseErr], [COMP016]));
    assert(imp.removableCount === 2, `U.2 import counts the kept parse-error event (${imp.removableCount})`);
    const undo = await sw.send(removeMessage(T1, imp.removableIds));
    assert(undo.removed === 2, 'U.2 undo removes both');
  }

  // U.3 Confirm copy uses the count, and shows no number when it is unknown.
  {
    const one = U.undoConfirmText(1, 'SY 2627 · First');
    const unknown = U.undoConfirmText(null, 'SY 2627 · First');
    assert(one === 'Remove 1 PUPSync class event for SY 2627 · First? Your own events and other sems stay.', `U.3 confirm with count (${one})`);
    assert(!/\d+ class event/.test(unknown) && unknown === 'Remove PUPSync class events for SY 2627 · First? Your own events and other sems stay.', `U.3 confirm without count (${unknown})`);
  }

  // ---- Pre-0.2.3 duplicate risk: warn only, never adopt by title ----

  // L.1 Opening lists only tagged events; untagged series are never written.
  {
    const cal = Fake.create();
    const untag = (ev) => {
      const p = JSON.parse(JSON.stringify(ev.payload));
      delete p.extendedProperties;
      return p;
    };
    const [old016] = U.buildCalendarEvents([COMP016], T1.start, T1.end, {}, []);
    const [old017] = U.buildCalendarEvents([COMP017], T1.start, T1.end, {}, []);
    const [lastSem] = U.buildCalendarEvents([COMP016], '2026-02-02', '2026-06-06', {}, []);
    const ids = [cal.seed(untag(old016)), cal.seed(untag(old017))];
    const otherId = cal.seed(untag(lastSem));
    const ownId = cal.seed({ summary: '[COMP 016] Project due', start: { dateTime: '2026-09-07T09:00:00+08:00' } });
    const notOnSchedule = cal.seed({
      ...untag(U.buildCalendarEvents([GEED], T1.start, T1.end, {}, [])[0])
    });
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016]));
    const before = JSON.stringify([ids, otherId, ownId, notOnSchedule].flat().map((id) => cal.events.get(id)));
    cal.resetCalls();
    const check = await sw.send({ ...checkMessage(T1), scheduleSubjectCodes: ['COMP 016', 'COMP 017'] });
    assert(check.ok && cal.calls.length === 1 && new URL(cal.calls[0].url).searchParams.has('privateExtendedProperty'), 'L.1 opening reads only tagged series');
    assert(cal.writes().length === 0, 'L.1 the check makes zero writes');
    cal.resetCalls();
    const imp = await sw.send(importMessage(T1, [COMP016, COMP017]));
    const touched = cal.writes().filter((c) => ids.includes(c.id) || c.id === otherId || c.id === ownId || c.id === notOnSchedule);
    assert(touched.length === 0, 'L.1 import never writes an untagged event (no title adoption)');
    assert(imp.created === 1 && imp.unchanged === 1, 'L.1 import creates its own COMP 017 event next to the old one');
    const after = JSON.stringify([ids, otherId, ownId, notOnSchedule].flat().map((id) => cal.events.get(id)));
    assert(after === before, 'L.1 untagged events byte-identical after check and import');
  }

  // L.2 Copy for the warning.
  {
    assert(U.legacyWarningText(0) === '', 'L.2 no warning at 0');
    const two = U.legacyWarningText(2);
    assert(two === "2 classes from PUPSync 0.2.2 or older are in your calendar. PUPSync won't touch them, so you may get doubles. Delete the old ones if so.", `L.2 warning text (${two})`);
    assert(!two.includes('\u2014'), 'L.2 no em dash');
  }

  // ---- Service worker glue ----
  const KEY1 = S.buildTermKey(T1.term);
  const validToken = (t) => ({ [K.OAUTH_TOKEN]: { accessToken: t, expiresAt: Date.now() + 3600_000 } });

  // G.1 A 401 on the lookup clears the cached token, signs in again silently and retries once.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal, session: validToken('stale'), local: { [K.OAUTH_TOKEN]: { accessToken: 'old-local' } } });
    assert(!(K.OAUTH_TOKEN in sw.storage.local.data), 'G.1 token left in storage.local by older versions is cleared on load');
    cal.failNext({ method: 'GET', status: 401 });
    const r = await sw.send(importMessage(T1, [COMP016]));
    assert(r.created === 1, `G.1 import succeeds after one retry (${JSON.stringify(r)})`);
    const tok = sw.storage.session.data[K.OAUTH_TOKEN];
    assert(tok && tok.accessToken !== 'stale', 'G.1 stale token replaced');
    assert(sw.authFlows.length === 1 && sw.authFlows[0].interactive === false && /prompt=none/.test(sw.authFlows[0].url), 'G.1 re-auth tried silently (prompt=none) first');
  }

  // G.2 A second 401 leaves no cached token and says the sign-in expired.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal, session: validToken('stale') });
    cal.failNext({ method: 'GET', status: 401 });
    cal.failNext({ method: 'GET', status: 401 });
    const r = await sw.send(importMessage(T1, [COMP016]));
    assert(/sign-in expired/i.test(r.error || ''), `G.2 error says the sign-in expired (${r.error})`);
    assert(!(K.OAUTH_TOKEN in sw.storage.session.data), 'G.2 token cleared');
    assert(cal.writes().length === 0, 'G.2 nothing written');
  }

  // G.3 A 401 on the silent popup-open check clears the token too.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal, session: validToken('stale') });
    cal.failNext({ method: 'GET', status: 401 });
    const r = await sw.send(checkMessage(T1));
    assert(r.ok === false && !(K.OAUTH_TOKEN in sw.storage.session.data), 'G.3 check 401 clears the token');
  }

  // G.4 The local map is saved per term and cleared by undo.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T2, [GEED]));
    await sw.send(importMessage(T1, [COMP016, COMP017]));
    const byTerm = sw.storage.local.data[K.SYNCED_EVENTS_BY_TERM];
    const map1 = byTerm[KEY1] || {};
    assert(
      JSON.stringify(Object.keys(map1).sort()) === JSON.stringify(U.buildCalendarEvents([COMP016, COMP017], T1.start, T1.end, {}, []).map(e => e.eventKey).sort()),
      `G.4 map saved under ${KEY1} (${JSON.stringify(map1)})`
    );
    assert(Object.values(map1).every((id) => cal.events.has(id)), 'G.4 map ids are real event ids');
    assert(Object.keys(byTerm).length === 2, 'G.4 other term map kept');
    assert(sw.storage.local.data[K.LAST_SYNCED_TERM] === KEY1, 'G.4 last synced term saved');
    await sw.send(removeMessage(T1, Object.values(map1)));
    const after = sw.storage.local.data[K.SYNCED_EVENTS_BY_TERM];
    assert(!(KEY1 in after) && Object.keys(after).length === 1, 'G.4 undo drops only this term from the map');
    assert(!(K.LAST_SYNCED_TERM in sw.storage.local.data), 'G.4 undo clears last synced term');
  }

  // G.5 A failure mid-run says "Synced n of m" and saves the n that went through.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    cal.failNext({ method: 'POST', status: 500, after: 2 });
    const r = await sw.send(importMessage(T1, [COMP016, COMP017, GEED]));
    assert(r.partial === true && r.done === 2 && r.total === 3, `G.5 partial 2 of 3 (${JSON.stringify(r)})`);
    assert(r.uncertain === 1 && r.pending === 0 && /Confirmed 2 of 3 steps/.test(r.error || ''), `G.5 n-of-m message (${r.error})`);
    assert(/Import again to check Calendar and finish/.test(r.error || ''), 'G.5 message says how to finish');
    const map = sw.storage.local.data[K.SYNCED_EVENTS_BY_TERM][KEY1];
    assert(Object.keys(map).length === 2, 'G.5 the two finished classes are saved');
    const progress = sw.sent.filter((m) => m.type === T.IMPORT_PROGRESS).map((m) => `${m.current}/${m.total}`);
    assert(JSON.stringify(progress) === JSON.stringify(['1/3', '2/3']), `G.5 progress messages (${progress})`);
    const err = sw.sent.filter((m) => m.type === T.IMPORT_ERROR).pop();
    assert(err && err.error === r.error, 'G.5 popup gets the same message');
    assert(!(K.LAST_SYNCED_TERM in sw.storage.local.data), 'G.5 a partial run is not recorded as a finished sync');
  }

  // G.6 Partial line uses the singular for one class.
  {
    assert(U.partialSyncText(1, 1, 'Google Calendar is busy.') === 'Synced 1 of 1 event. Import again to finish. Google Calendar is busy.', `G.6 1 of 1 event (${U.partialSyncText(1, 1, 'x')})`);
    assert(U.partialSyncText(0, 1, '') === 'Synced 0 of 1 event. Import again to finish.', `G.6 0 of 1, no reason (${U.partialSyncText(0, 1, '')})`);
    assert(U.partialSyncText(1, 2, 'x.') === 'Synced 1 of 2 events. Import again to finish. x.', 'G.6 1 of 2 events');
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    cal.failNext({ method: 'POST', status: 500, after: 0 });
    const r = await sw.send(importMessage(T1, [COMP016]));
    assert(r.partial && /^Confirmed 0 of 1 step, including 0 removed\. 1 unconfirmed, 0 pending/.test(r.error || ''), `G.6 service worker: one-event partial is singular (${r.error})`);
    // A lecture+lab class is two events, so the line counts 2, and says events.
    const cal2 = Fake.create();
    const sw2 = loadServiceWorker({ calendar: cal2 });
    const LECLAB = {
      ...COMP016,
      meetings: [
        { day: 'Monday', time: { start: '09:00', end: '12:00' }, type: 'Lecture' },
        { day: 'Thursday', time: { start: '09:00', end: '11:00' }, type: 'Lab' }
      ]
    };
    cal2.failNext({ method: 'POST', status: 500, after: 1 });
    const r2 = await sw2.send(importMessage(T1, [LECLAB]));
    assert(r2.partial && /^Confirmed 1 of 2 steps, including 0 removed\. 1 unconfirmed, 0 pending/.test(r2.error || ''), `G.6 lecture+lab class: Synced 1 of 2 events (${r2.error})`);
  }

  // G.7 Another extension cannot import or remove with this extension's token.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    const foreign = { id: 'other-extension' };
    const imported = await sw.send(importMessage(T1, [COMP016]), foreign);
    assert(imported.ok === false && cal.events.size === 0, `G.7 foreign import rejected (${JSON.stringify(imported)})`);
    assert(cal.calls.length === 0, 'G.7 foreign import makes no Calendar calls');
    await sw.send(importMessage(T1, [COMP016]));
    const before = snapshot(cal);
    cal.resetCalls();
    const removed = await sw.send(removeMessage(T1), foreign);
    assert(removed.ok === false, `G.7 foreign remove rejected (${JSON.stringify(removed)})`);
    assert(cal.calls.length === 0 && snapshot(cal) === before, 'G.7 foreign remove leaves the calendar alone');
  }

  // G.8 A check that listed Calendar before an import must not save that older list.
  {
    const cal = Fake.create();
    const sw = loadServiceWorker({ calendar: cal });
    await sw.send(importMessage(T1, [COMP016]));
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let markStarted;
    const started = new Promise((resolve) => {
      markStarted = resolve;
    });
    const origFetch = cal.fetch.bind(cal);
    let arm = true;
    cal.fetch = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (arm && method === 'GET' && new URL(url).pathname.endsWith('/events')) {
        arm = false;
        const result = await origFetch(url, init);
        markStarted();
        await gate;
        return result;
      }
      return origFetch(url, init);
    };
    const checkP = sw.send(checkMessage(T1));
    await started;
    const imp = await sw.send(importMessage(T1, [COMP016, COMP017]));
    assert(imp.created === 1, `G.8 import during the check adds COMP 017 (${JSON.stringify(imp)})`);
    release();
    const check = await checkP;
    const map = (sw.storage.local.data[K.SYNCED_EVENTS_BY_TERM] || {})[KEY1] || {};
    assert(
      U.buildCalendarEvents([COMP016, COMP017], T1.start, T1.end, {}, []).every(event => map[event.eventKey]),
      `G.8 stored map still has both classes (${JSON.stringify(map)})`
    );
    assert(check.ok === false, `G.8 stale check is not applied (${JSON.stringify(check)})`);
  }

  console.log(`service-worker: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
