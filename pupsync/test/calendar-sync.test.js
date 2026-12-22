/**
 * Calendar sync safety tests against an in-memory Google Calendar.
 * Run: node test/calendar-sync.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = { console, URL, setTimeout, clearTimeout };
vm.createContext(ctx);
for (const f of ['shared/constants.js', 'shared/utils.js', 'shared/calendar-sync.js', 'dev/fake-calendar.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const U = vm.runInContext('PUPUtils', ctx);
const S = vm.runInContext('PUPCalendarSync', ctx);
const Fake = vm.runInContext('PUPFakeCalendar', ctx);

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error('FAIL:', msg);
  }
}

const FIRST = { schoolYearCode: '2627', semester: 'First Semester' };
const SECOND = { schoolYearCode: '2627', semester: 'Second' };
const T1 = { term: FIRST, start: '2026-08-31', end: '2026-12-19' };
const T2 = { term: SECOND, start: '2027-01-20', end: '2027-05-29' };
const KEY1 = S.buildTermKey(T1.term);
const KEY2 = S.buildTermKey(T2.term);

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

const events = (subjects, t) => U.buildCalendarEvents(subjects, t.start, t.end, {}, []);
const client = (cal) => S.createClient({ fetchImpl: cal.fetch, token: 'test', sleep: async () => {} });
const sync = (cal, subjects, t, extra = {}) =>
  S.syncTerm({
    client: client(cal),
    events: events(subjects, t),
    termKey: S.buildTermKey(t.term),
    semesterStart: t.start,
    semesterEnd: t.end,
    ...extra
  });
const termOf = (ev) => ev.extendedProperties?.private?.pupsyncTerm;
const all = (cal) => [...cal.events.values()];

async function main() {
  // Term keys
  assert(KEY1 === '2627-first', `term key first sem (${KEY1})`);
  assert(KEY2 === '2627-second', `term key second sem (${KEY2})`);
  assert(S.buildTermKey(null, '2026-08-31', '2026-12-19') === '', 'term key: no date fallback when term is null');
  assert(S.buildTermKey(null) === '', 'term key empty when unknown');
  assert(S.buildTermKey({ schoolYearCode: '2627' }) === '', 'term key empty without a semester');
  assert(S.buildTermKey({ schoolYearCode: '2627', semester: 'Special' }) === '', 'term key empty for an unknown semester name');
  for (const [raw, want] of [
    ['First Semester', 'first'],
    ['FIRST', 'first'],
    ['1st Sem', 'first'],
    ['Second', 'second'],
    ['2nd Semester', 'second'],
    ['Third', 'third'],
    ['Summer', 'summer'],
    ['Midyear', 'midyear'],
    ['Mid-Year', 'midyear']
  ]) {
    assert(S.normalizeSemester(raw) === want, `semester "${raw}" -> ${want} (${S.normalizeSemester(raw)})`);
  }

  // 1. Same subject code in two terms
  {
    const cal = Fake.create();
    const r1 = await sync(cal, [COMP016], T1);
    const firstId = Object.values(r1.map)[0];
    cal.resetCalls();
    const r2 = await sync(cal, [COMP016], T2);
    assert(r1.ok && r1.created === 1, 'two terms: first term creates');
    assert(r2.ok && r2.created === 1 && r2.updated === 0, 'two terms: second term creates its own event');
    assert(!cal.writes().some((c) => c.id === firstId), 'two terms: first term event never written');
    assert(termOf(cal.events.get(firstId)) === KEY1, 'two terms: first term event keeps its term');
    assert(all(cal).length === 2, 'two terms: both events exist');
  }

  // 2. Student's own event with the same title and no marker
  {
    const cal = Fake.create();
    const mine = cal.seed({
      summary: '[COMP 016] Project due',
      start: { dateTime: '2026-09-07T09:00:00+08:00' },
      end: { dateTime: '2026-09-07T10:00:00+08:00' }
    });
    const r = await sync(cal, [COMP016], T1);
    assert(r.ok && r.created === 1, 'own event: class event created separately');
    assert(cal.events.get(mine).summary === '[COMP 016] Project due', 'own event: untouched');
    assert(!cal.writes().some((c) => c.id === mine), 'own event: no write to it');
    const undo = await S.removeTerm({ confirmedIds: r.removableIds, client: client(cal), termKey: KEY1, semesterStart: T1.start, semesterEnd: T1.end });
    assert(undo.ok && cal.events.has(mine), 'own event: survives undo');
  }

  // 3. Plain-text "Faculty:" lookalike in the description
  {
    const cal = Fake.create();
    const look = cal.seed({
      summary: '[COMP 016] Web Development',
      description: 'Faculty: SANTOS JR., RAMON\nSection: BSIT 2-1N\nType: Lecture',
      start: { dateTime: '2026-08-31T09:00:00+08:00' },
      end: { dateTime: '2026-08-31T12:00:00+08:00' },
      recurrence: ['RRULE:FREQ=WEEKLY;UNTIL=20261219T155959Z;BYDAY=MO']
    });
    const r = await sync(cal, [COMP016], T1);
    assert(r.ok && r.created === 1 && r.updated === 0, 'lookalike: not adopted');
    assert(!cal.writes().some((c) => c.id === look), 'lookalike: never written');
    assert(U.identifyCalendarEvent(cal.events.get(look), [COMP016]) === null, 'lookalike: identifyCalendarEvent ignores it');
  }

  // 4. Legacy migration (v0.2.3 tagged events without a term)
  {
    const cal = Fake.create();
    const [built] = events([COMP016], T1);
    const legacyNow = cal.seed(JSON.parse(JSON.stringify(built.payload)));
    const [old] = events([COMP016], { start: '2026-02-02', end: '2026-06-06' });
    const legacyOld = cal.seed(JSON.parse(JSON.stringify(old.payload)));
    const r = await sync(cal, [COMP016], T1);
    assert(r.ok && r.adopted === 1 && r.created === 0, 'legacy: in-window v0.2.3 event adopted, no duplicate');
    assert(termOf(cal.events.get(legacyNow)) === KEY1, 'legacy: adopted event tagged with term');
    assert(!cal.writes().some((c) => c.id === legacyOld), 'legacy: last term v0.2.3 event untouched');
    assert(termOf(cal.events.get(legacyOld)) === undefined, 'legacy: last term event not tagged');
    cal.resetCalls();
    const again = await sync(cal, [COMP016], T1);
    assert(again.ok && cal.writes().length === 0, 'legacy: next sync after adoption makes zero writes');
  }

  // 5. Re-sync twice: zero writes the second time
  {
    const cal = Fake.create();
    await sync(cal, [COMP016, COMP017, GEED], T1);
    cal.resetCalls();
    const r = await sync(cal, [COMP016, COMP017, GEED], T1);
    assert(r.ok && r.unchanged === 3, 'resync: 3 unchanged');
    assert(cal.writes().length === 0, 'resync: zero writes');
    cal.resetCalls();
    const recolored = await S.syncTerm({
      client: client(cal),
      events: U.buildCalendarEvents([COMP016, COMP017, GEED], T1.start, T1.end, { 'COMP 017': 'Tomato' }, []),
      termKey: KEY1,
      semesterStart: T1.start,
      semesterEnd: T1.end
    });
    assert(recolored.updated === 1 && cal.writes().length === 1, 'resync: only the changed class is written');
    assert(cal.writes()[0].method === 'PATCH', 'resync: update uses PATCH');
  }

  // 6. Dropped class removed in this term only
  {
    const cal = Fake.create();
    const onSchedule = (subjects) => ({ scheduleSubjectCodes: S.scheduleSubjectCodes(subjects) });
    await sync(cal, [COMP016, COMP017], T1);
    await sync(cal, [COMP016, COMP017, GEED], T2);
    cal.resetCalls();
    const selected = [{ ...COMP016, calendarTitle: 'New title' }, GEED];
    const proposed = await sync(cal, selected, T2, onSchedule(selected));
    assert(proposed.needsDropConfirmation && proposed.drops.length === 1 &&
      proposed.drops[0].subjectCode === 'COMP 017', 'drop: review the proposed event');
    assert(cal.writes().length === 0, 'drop: no updates before confirmation');
    const confirmedDropIds = proposed.drops?.map((e) => e.id);
    const stale = await sync(cal, selected, T2, { ...onSchedule(selected), confirmedDropIds: ['wrong'] });
    assert(stale.needsDropConfirmation && !cal.writes().length, 'drop: stale confirmation writes nothing');
    const r = await sync(cal, selected, T2, { ...onSchedule(selected), confirmedDropIds });
    assert(r.removableIds?.length === 2 && r.updated === 1, 'drop: remaining IDs reflect the completed changes');
    assert(r.ok && r.removed === 1, 'dropped: one class removed');
    const termCodes = () => all(cal).map((e) => `${termOf(e)}|${e.extendedProperties.private.pupsyncSubjectCode}`).sort();
    const left = termCodes();
    assert(!left.includes(`${KEY2}|COMP 017`), 'dropped: removed from this term');
    assert(left.includes(`${KEY1}|COMP 017`), 'dropped: same class in last term kept');
    const kept = await sync(cal, [COMP016], T2, { ...onSchedule([COMP016]), keepSubjectCodes: ['GEED 004'] });
    const afterKept = termCodes();
    assert(kept.ok && kept.removed === 0, 'dropped: unticked class sync removes nothing');
    assert(afterKept.includes(`${KEY2}|GEED 004`), 'dropped: unticked class still in calendar after that sync');
  }

  // 6b. No schedule list: nothing is removed (an older caller cannot delete by omission)
  {
    const cal = Fake.create();
    await sync(cal, [COMP016, COMP017], T1);
    cal.resetCalls();
    const r = await sync(cal, [COMP016], T1);
    assert(r.ok && r.removed === 0 && r.removalSkipped === true, 'dropped: no schedule list means no removal');
    assert(!cal.writes().some((c) => c.method === 'DELETE'), 'dropped: no schedule list makes no DELETE');
  }

  // 6c. Schedule codes are normalized and keep every state
  {
    const codes = S.scheduleSubjectCodes([
      { subjectCode: ' comp  016 ' },
      { subjectCode: 'COMP 017', parseError: 'Could not read schedule' },
      { subjectCode: 'GEED 004', meetings: [] },
      { subjectCode: 'PATHFIT 3', excluded: true },
      { subjectCode: '' },
      { subjectCode: 'COMP 016' }
    ]);
    assert(
      JSON.stringify(codes) === JSON.stringify(['COMP 016', 'COMP 017', 'GEED 004', 'PATHFIT 3']),
      `schedule codes: all states kept, normalized, unique (${JSON.stringify(codes)})`
    );
  }

  // 7. Undo after the student edited an event
  {
    const cal = Fake.create();
    const r = await sync(cal, [COMP016, COMP017], T1);
    await sync(cal, [COMP016], T2);
    const own = cal.seed({ summary: '[COMP 016] Quiz', start: { dateTime: '2026-09-10T09:00:00+08:00' } });
    const id = r.map[events([COMP016], T1)[0].eventKey];
    const ev = cal.events.get(id);
    ev.summary = 'Web Dev (room 312)';
    ev.description = 'my notes';
    const undo = await S.removeTerm({ confirmedIds: r.removableIds, client: client(cal), termKey: KEY1, semesterStart: T1.start, semesterEnd: T1.end });
    assert(undo.ok && undo.removed === 2, 'undo: both first term classes removed');
    assert(!cal.events.has(id), 'undo: edited event still removed (matched by tag, not title)');
    assert(cal.events.has(own), 'undo: student event kept');
    assert(all(cal).some((e) => termOf(e) === KEY2), 'undo: other term kept');
  }

  // 8. Undo over more than one page
  {
    const cal = Fake.create({ pageSize: 2 });
    const many = Array.from({ length: 7 }, (_, i) => subj(`ELEC ${100 + i}`, `Elective ${i}`, 'Tuesday', '08:00', '09:00'));
    const r = await sync(cal, many, T1);
    cal.seed({ summary: 'Birthday', start: { dateTime: '2026-09-01T00:00:00+08:00' } });
    const undo = await S.removeTerm({ confirmedIds: r.removableIds, client: client(cal), termKey: KEY1, semesterStart: T1.start, semesterEnd: T1.end });
    assert(undo.ok && undo.removed === 7, `undo paged: removed 7 (${undo.removed})`);
    assert(all(cal).length === 1, 'undo paged: only the unrelated event remains');
    const gets = cal.calls.filter((c) => c.method === 'GET').length;
    assert(gets >= 4, 'undo paged: walked every page');
  }

  // 9. 404 / 410 on delete
  {
    const cal = Fake.create();
    const r = await sync(cal, [COMP016, COMP017, GEED], T1);
    const ids = Object.values(r.map);
    cal.failNext({ method: 'DELETE', id: ids[0], status: 404 });
    cal.failNext({ method: 'DELETE', id: ids[1], status: 410 });
    const undo = await S.removeTerm({ confirmedIds: r.removableIds, client: client(cal), termKey: KEY1, semesterStart: T1.start, semesterEnd: T1.end });
    assert(undo.ok && undo.alreadyGone === 2 && undo.removed === 1, '404/410: treated as already removed');
  }

  // 10. Lookup 401 or 500 aborts with no writes
  for (const status of [401, 500]) {
    const cal = Fake.create();
    cal.failNext({ method: 'GET', status });
    const r = await sync(cal, [COMP016, COMP017], T1);
    assert(!r.ok && r.aborted && r.status === status, `lookup ${status}: aborted`);
    assert(cal.writes().length === 0 && all(cal).length === 0, `lookup ${status}: nothing created`);
    cal.failNext({ method: 'GET', status });
    const undo = await S.removeTerm({ client: client(cal), termKey: KEY1, semesterStart: T1.start, semesterEnd: T1.end });
    assert(!undo.ok && undo.aborted, `lookup ${status}: undo aborted`);
  }

  // 11. Mid-run failure keeps progress
  {
    const cal = Fake.create();
    cal.failNext({ method: 'POST', status: 500, after: 2 });
    const r = await sync(cal, [COMP016, COMP017, GEED], T1);
    assert(!r.ok && r.partial && r.done === 2 && r.total === 3, `partial: reports 2 of 3 (${r.done}/${r.total})`);
    assert(Object.keys(r.map).length === 2, 'partial: progress map has the 2 created');
    const again = await sync(cal, [COMP016, COMP017, GEED], T1);
    assert(again.ok && again.created === 1 && again.unchanged === 2, 'partial: retry only creates the missing one');
    assert(all(cal).length === 3, 'partial: no duplicates after retry');
  }

  {
    const cal = Fake.create();
    await sync(cal, [COMP016, COMP017], T1);
    cal.resetCalls();
    const fetch = cal.fetch;
    cal.fetch = (url, init) => init.method === 'GET'
      ? { ok: true, status: 200, json: async () => ({}) }
      : fetch(url, init);
    const result = await sync(cal, [COMP016, COMP017], T1);
    assert(result.aborted && !cal.writes().length && cal.events.size === 2, 'missing items cannot mean an empty calendar');
    cal.fetch = fetch;
    const retry = await sync(cal, [COMP016, COMP017], T1);
    assert(retry.unchanged === 2 && !cal.writes().length, 'fresh listing recovers without duplicate creates');
  }

  // Neither import nor removal may rely on a malformed page, even after valid pages.
  for (const page of [null, {}, { items: 42 }, { items: [null] }, { items: [], nextPageToken: 5 }]) {
    const cal = Fake.create({ pageSize: 1 });
    const first = await sync(cal, [COMP016, COMP017], T1);
    const fetch = cal.fetch;
    cal.fetch = (url, init) => url.includes('pageToken=')
      ? { ok: true, status: 200, json: async () => { if (!page) throw Error('bad JSON'); return page; } }
      : fetch(url, init);
    cal.resetCalls();
    const result = await sync(cal, [COMP016, COMP017], T1);
    const undo = await S.removeTerm({ client: client(cal), termKey: KEY1, confirmedIds: first.removableIds });
    assert(result.aborted && undo.aborted && !cal.writes().length, 'malformed tail: abort both operations');
  }

  {
    const cal = Fake.create();
    const first = await sync(cal, [COMP016, COMP017], T1);
    const fetch = cal.fetch;
    cal.fetch = async (url, init) => {
      const response = await fetch(url, init);
      return init.method === 'DELETE' ? { ok: true, status: 200, json: async () => ({}) } : response;
    };
    const remove = () => S.removeTerm({ client: client(cal), termKey: KEY1, confirmedIds: first.removableIds });
    const partial = await remove();
    assert(partial.partial && partial.uncertain === 1 && cal.events.size === 1, 'malformed DELETE acknowledgement stops removal');
    cal.fetch = fetch;
    const retry = await remove();
    assert(retry.needsRemovalConfirmation && retry.removableIds.length === 1 && cal.events.size === 1,
      'after uncertain DELETE, the fresh listing must match the approved IDs');
  }

  for (const method of ['POST', 'PATCH']) {
    const cal = Fake.create();
    if (method === 'PATCH') await sync(cal, [COMP016], T1);
    const fetch = cal.fetch;
    cal.fetch = async (url, init) => {
      const response = await fetch(url, init);
      return init.method === method ? { ok: true, status: 200, json: async () => ({}) } : response;
    };
    const selected = [{ ...COMP016, calendarTitle: 'Change' }, GEED];
    const result = await sync(cal, selected, T1);
    assert(result.partial && result.uncertain === 1 && result.done === 0 && cal.events.size === 1,
      method + ': unverified write stops the batch');
    cal.fetch = fetch;
    const retry = await sync(cal, selected, T1);
    assert(retry.created === 1 && retry.unchanged === 1 && cal.events.size === 2, method + ': reconcile before retry');
  }

  {
    const cal = Fake.create();
    const first = await sync(cal, [COMP016, COMP017], T1);
    cal.resetCalls();
    const remove = (confirmedIds) => S.removeTerm({ client: client(cal), termKey: KEY1, confirmedIds });
    const missing = await remove();
    assert(missing.needsRemovalConfirmation && !cal.writes().length, 'undo: explicit IDs required');
    const duplicate = cal.seed({ ...all(cal)[0], id: 'duplicate' });
    const changed = await remove(first.removableIds);
    assert(changed.needsRemovalConfirmation && !cal.writes().length, 'undo: new duplicate invalidates consent');
    const swapped = await remove([duplicate, duplicate, duplicate]);
    assert(swapped.needsRemovalConfirmation && !cal.writes().length, 'undo: duplicate IDs cannot replace others');
    const result = await remove(changed.removableIds?.slice().reverse());
    assert(result.removed === 3 && !cal.events.size, 'undo: all confirmed IDs removed in any order');
  }

  {
    const cal = Fake.create();
    const fourth = { ...COMP016, subjectCode: 'ABC 1' };
    const fifth = { ...COMP016, subjectCode: 'ABC 2' };
    const selected = [COMP016, COMP017, GEED];
    await sync(cal, [...selected, fourth, fifth], T1);
    const params = { scheduleSubjectCodes: S.scheduleSubjectCodes(selected) };
    const review = await sync(cal, selected, T1, params);
    cal.failNext({ method: 'DELETE', status: 503, after: 1 });
    const progress = [];
    const result = await sync(cal, selected, T1, {
      ...params, confirmedDropIds: review.drops?.map((d) => d.id),
      onProgress: (done, total) => progress.push(done / total)
    });
    assert(result.partial && result.removed === 1 && result.done === 4 && result.total === 5 &&
      Math.max(...progress) === 0.8, 'failed deletion: include removals in progress');
  }

  {
    const cal = Fake.create();
    const other = { ...COMP016, section: 'Other section', meetings: COMP017.meetings };
    const first = await sync(cal, [COMP016, other], T1);
    cal.resetCalls();
    const replay = await sync(cal, [other, COMP016], T1);
    assert(first.ok && Object.keys(first.map).length === 2 && replay.unchanged === 2 && !cal.writes().length,
      'sections survive reversed input without changes');
    const legacy = Fake.create();
    const [built] = events([COMP016], T1);
    const old = S.tagPayload(built.payload, KEY1);
    delete old.extendedProperties.private.pupsyncEventKey;
    delete old.extendedProperties.private.pupsyncSourceSlot;
    const id = legacy.seed(old);
    const conflict = await sync(legacy, [GEED, COMP016, other], T1);
    assert(conflict.aborted && !legacy.writes().length, 'ambiguous legacy identity: no writes');
    const message = S.buildImportMessage({
      type: 'IMPORT', state: { subjects: [COMP016, { ...other, excluded: true }] }, calendarSubjects: [COMP016]
    });
    const unchecked = await sync(legacy, [COMP016], T1, { repeatedSubjectCodes: message.repeatedSubjectCodes });
    assert(unchecked.aborted && !legacy.writes().length, 'legacy: unchecked section still makes identity ambiguous');
    const otherOnly = { ...COMP016, section: 'Section B' };
    const wrongSection = await sync(legacy, [GEED, otherOnly], T1);
    assert(wrongSection.aborted && !legacy.writes().length, 'legacy: a different section at the same time is not a match');
    const snapshot = S.previewSnapshot(S.classifyTaggedEvents(all(legacy), { termKey: KEY1 }));
    const preview = S.previewTerm(events([otherOnly], T1), snapshot, [otherOnly], KEY1);
    assert(preview.aborted && !JSON.stringify(snapshot).includes('SANTOS'), 'legacy: preview blocks the mismatch without exposing faculty');
    const migrated = await sync(legacy, [COMP016], T1);
    assert(migrated.updated === 1 && Object.values(migrated.map)[0] === id, 'legacy key: migrate in place');
  }

  {
    const cal = Fake.create();
    const meetings = [...COMP016.meetings, ...COMP017.meetings];
    const first = await sync(cal, [{ ...COMP016, meetings }], T1);
    cal.resetCalls();
    const reversed = await sync(cal, [{ ...COMP016, meetings: meetings.slice().reverse() }], T1);
    assert(reversed.unchanged === 2 && !cal.writes().length, 'slot reorder: both stable keys retained');
    const shortened = await sync(cal, [COMP016], T1, { scheduleSubjectCodes: ['COMP 016'] });
    assert(shortened.retainedMeetings?.length === 1 && shortened.removableIds?.length === 2 &&
      first.removableIds?.includes(shortened.retainedMeetings[0].id) && !cal.writes().length,
      'shortened meeting list: preserve and disclose the unmatched slot');
  }

  {
    const cal = Fake.create();
    await sync(cal, [COMP016, COMP017], T1);
    cal.seed({ ...all(cal)[1], id: 'duplicate' });
    cal.resetCalls();
    const params = { scheduleSubjectCodes: ['COMP 016'] };
    const review = await sync(cal, [COMP016], T1, params);
    assert(review.drops?.length === 2 && !cal.writes().length, 'duplicated drop: review both series');
    const result = await sync(cal, [COMP016], T1, { ...params, confirmedDropIds: review.drops?.map(item => item.id) });
    assert(result.removed === 2 && result.removedClasses === 1 && result.removableIds?.length === 1,
      'duplicated drop: exact confirmation removes both series of the one course');
  }

  {
    const cal = Fake.create();
    const [monday] = COMP016.meetings;
    const [wednesday] = COMP017.meetings;
    const both = { ...COMP016, meetings: [monday, wednesday] };
    const first = await sync(cal, [both], T1);
    const [early, late] = Object.values(first.map);
    cal.resetCalls();
    const shorter = { ...COMP016, meetings: [wednesday] };
    const kept = await sync(cal, [shorter], T1);
    assert(kept.unchanged === 1 && kept.retainedMeetings?.[0].id === early && !cal.writes().length,
      'missing first slot: keep original IDs and warn about the missing meeting');
    const changed = { ...shorter, calendarTitle: 'New title' };
    const edited = await sync(cal, [changed], T1);
    assert(edited.updated === 1 && cal.writes().length === 1 && cal.writes()[0].id === late,
      'missing first slot: edit only the surviving series');
    cal.resetCalls();
    const unknown = await sync(cal, [{ ...COMP016, meetings: GEED.meetings }], T1);
    assert(unknown.aborted && !cal.writes().length, 'shortened and changed slots: do not guess between old series');
    const restored = await sync(cal, [both], T1);
    assert(restored.updated === 1 && restored.unchanged === 1 && cal.events.size === 2, 'restoring both slots reuses both IDs');
  }

  {
    const cal = Fake.create();
    const first = await sync(cal, [COMP016], T1);
    cal.resetCalls();
    const changed = await sync(cal, [{ ...COMP016, meetings: COMP017.meetings }], T1);
    assert(changed.updated === 1 && cal.writes()[0].id === first.removableIds[0],
      'single-slot time change keeps the original ID');
  }

  {
    const cal = Fake.create();
    const later = { ...COMP016, meetings: COMP017.meetings };
    const first = await sync(cal, [later], T1);
    const both = { ...COMP016, meetings: [...COMP016.meetings, ...later.meetings] };
    cal.resetCalls();
    const added = await sync(cal, [both], T1);
    assert(added.created === 1 && added.unchanged === 1 && cal.writes()[0]?.method === 'POST',
      'adding an earlier meeting preserves the original later slot');
    cal.resetCalls();
    const replay = await sync(cal, [both], T1);
    assert(replay.unchanged === 2 && replay.removableIds.includes(first.removableIds[0]) && !cal.writes().length,
      'added earlier slot is idempotent');
  }

  {
    const cal = Fake.create();
    const both = { ...COMP016, meetings: [...COMP016.meetings, ...COMP017.meetings] };
    for (const { payload } of events([both], T1)) {
      const old = S.tagPayload(payload, KEY1);
      delete old.extendedProperties.private.pupsyncEventKey;
      delete old.extendedProperties.private.pupsyncSourceSlot;
      cal.seed(old);
    }
    const shorter = { ...COMP016, meetings: COMP017.meetings };
    const missing = await sync(cal, [shorter], T1);
    assert(missing.aborted && !cal.writes().length, 'legacy: Wednesday cannot replace Monday when the first meeting disappears');
    const changed = { ...COMP016, meetings: [{ ...COMP016.meetings[0], time: { start: '09:00', end: '10:00' } }] };
    const changedEnd = await sync(cal, [changed], T1);
    assert(changedEnd.aborted && !cal.writes().length, 'legacy: conflicting end time blocks migration');
    const intact = await sync(cal, [both], T1);
    assert(intact.updated === 2 && cal.events.size === 2, 'legacy: intact original slots migrate in place');
  }

  // 429 retry
  {
    const cal = Fake.create();
    cal.failNext({ method: 'POST', status: 429 });
    const r = await sync(cal, [COMP016], T1);
    assert(r.ok && r.created === 1 && all(cal).length === 1, '429: retried once and created');
  }

  // Unknown term refuses to sync
  {
    const cal = Fake.create();
    const r = await S.syncTerm({ client: client(cal), events: events([COMP016], T1), termKey: '' });
    assert(!r.ok && r.error === S.NO_TERM_ERROR && cal.calls.length === 0, 'no term: refuses before any call');
    const u = await S.removeTerm({ client: client(cal), termKey: '' });
    assert(!u.ok && u.error === S.NO_TERM_ERROR && cal.calls.length === 0, 'no term: undo refuses before any call');
  }

  // Lock: one run at a time
  {
    const lock = S.createLock();
    let release;
    const first = lock.run(() => new Promise((r) => (release = r)));
    const second = await lock.run(async () => 'ran');
    assert(second.busy === true, 'lock: second run refused while first is busy');
    release('done');
    assert((await first) === 'done' && !lock.busy, 'lock: released after first finishes');
  }

  // Hash is stable and ignores itself
  {
    const [ev] = events([COMP016], T1);
    const a = S.tagPayload(ev.payload, KEY1);
    const b = S.tagPayload(ev.payload, KEY1);
    assert(a.extendedProperties.private.pupsyncHash === b.extendedProperties.private.pupsyncHash, 'hash stable');
    assert(S.tagPayload(ev.payload, KEY2).extendedProperties.private.pupsyncHash !== a.extendedProperties.private.pupsyncHash, 'hash differs by term');
  }

  // ---- Popup import message (pure builder the popup sends as-is) ----
  {
    const ok = subj('COMP 016', 'Web Development', 'Monday', '09:00', '12:00');
    const parseErr = { ...subj('COMP 017', 'Data Structures', 'Wednesday', '13:00', '16:00'), meetings: [], parseError: 'Could not read schedule' };
    const noMeeting = { ...subj('GEED 004', 'Mathematics in the Modern World', 'Friday', '07:30', '10:30'), meetings: [] };
    const unticked = { ...subj(' nstp 002 ', 'Civic Welfare Training Service 2', 'Saturday', '08:00', '11:00'), excluded: true };
    const state = {
      subjects: [ok, parseErr, noMeeting, unticked],
      term: FIRST,
      semesterStart: T1.start,
      semesterEnd: T1.end,
      subjectColors: { 'COMP 016': '#7a0019' },
      noClassDates: ['2026-10-22'],
      descriptionTemplate: '{title}'
    };
    // What the popup imports: ticked, parsed, overrides applied.
    const calendarSubjects = [{ ...ok, calendarTitle: 'Web Dev' }, noMeeting];
    const built = typeof S.buildImportMessage === 'function';
    assert(built, 'B.1 PUPCalendarSync.buildImportMessage exists');
    if (built) {
      const msg = S.buildImportMessage({ type: 'IMPORT', state, calendarSubjects });
      const sched = [...(msg.scheduleSubjectCodes || [])].sort();
      assert(
        JSON.stringify(sched) === JSON.stringify(['COMP 016', 'COMP 017', 'GEED 004', 'NSTP 002']),
        `B.2 schedule list is every scraped code: parse-error, no-meeting and unticked included (${sched.join(', ')})`
      );
      const importCodes = S.scheduleSubjectCodes(calendarSubjects).sort();
      assert(JSON.stringify(sched) !== JSON.stringify(importCodes), 'B.3 schedule list is not the import list');
      assert(msg.subjects === calendarSubjects, 'B.4 subjects is the import list, untouched');
      assert(JSON.stringify(msg.keepSubjectCodes) === JSON.stringify([' nstp 002 ']), `B.5 keepSubjectCodes is the unticked subjects (${JSON.stringify(msg.keepSubjectCodes)})`);
      assert(
        msg.type === 'IMPORT' && msg.term === FIRST && msg.semesterStart === T1.start && msg.semesterEnd === T1.end &&
          msg.subjectColors === state.subjectColors && msg.noClassDates === state.noClassDates && msg.descriptionTemplate === '{title}',
        'B.6 term, dates, colors, no-class dates and template passed through'
      );
    }
    // The popup must send the builder's message built from its whole state.
    const popupSrc = fs.readFileSync(path.join(root, 'popup/popup.js'), 'utf8');
    const start = popupSrc.indexOf('async function startImport(');
    const body = popupSrc.slice(start, popupSrc.indexOf('\n  }\n', start));
    assert(
      start >= 0 && /PUPCalendarSync\.buildImportMessage\(\{\s*type: PUPSYNC\.MESSAGE_TYPES\.IMPORT,\s*state,\s*calendarSubjects: subjectsForCalendar\(\)\s*\}\)/.test(body),
      'B.7 popup startImport sends buildImportMessage({ type, state, calendarSubjects: subjectsForCalendar() })'
    );
    assert(start >= 0 && !/scheduleSubjectCodes\s*:/.test(body), 'B.8 popup startImport does not build its own schedule list');
  }

  console.log(`calendar-sync: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
