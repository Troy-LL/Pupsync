/**
 * Fixture contract tests — fail CI if expected SIAS HTML markers / parsers break.
 * Run: node test/scrape-contracts.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'shared/constants.js'), 'utf8'), ctx);
vm.runInContext(
  fs.readFileSync(path.join(root, 'shared/utils.js'), 'utf8') +
    '\nthis.PUPUtils = PUPUtils; this.PUPSYNC = PUPSYNC;',
  ctx
);

const U = ctx.PUPUtils;
const P = ctx.PUPSYNC;
let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error('FAIL:', msg);
  }
}

const gradesHtml = fs.readFileSync(
  path.join(__dirname, 'fixtures/grades-table.html'),
  'utf8'
);
const scheduleHtml = fs.readFileSync(
  path.join(__dirname, 'fixture-schedule.html'),
  'utf8'
);
const homeHtml = fs.readFileSync(
  path.join(__dirname, 'fixtures/sias-home.html'),
  'utf8'
);

// --- Real SIAS home: no GWA Overview (cache-only hub) ---
assert(/student\/home/i.test(homeHtml) || /<h1[^>]*>\s*Home/i.test(homeHtml), 'home fixture is SIAS home');
assert(
  !/GWA Overview/i.test(homeHtml),
  'home fixture documents that SIAS home has no GWA Overview'
);
assert(/Inbox/i.test(homeHtml), 'home fixture still has Inbox (page identity)');

// --- Grades → home snapshot (full cached card) ---
const sampleSemesters = [
  {
    label: 'School Year 2425 - First Semester',
    schoolYearCode: '2425',
    semester: 'First',
    subjects: [
      {
        subjectCode: 'COMP 001',
        units: '3.0',
        grade: 1.25,
        gradeText: '1.25',
        status: 'Passed'
      },
      {
        subjectCode: 'GEED 001',
        units: '3.0',
        grade: null,
        gradeText: 'DRP',
        status: 'Dropped'
      },
      {
        subjectCode: 'MATH 001',
        units: '3.0',
        grade: 5.0,
        gradeText: '5.00',
        status: 'Failed'
      }
    ]
  },
  {
    label: 'School Year 2425 - Second Semester',
    schoolYearCode: '2425',
    semester: 'Second',
    subjects: [
      {
        subjectCode: 'COMP 009',
        units: '3.0',
        grade: 1.5,
        gradeText: '1.50',
        status: 'Passed'
      }
    ]
  }
];

const snap = U.buildGradesHomeSnapshot(sampleSemesters);
assert(snap.gwa != null, 'home snapshot has GWA');
assert(snap.totalUnits > 0, 'home snapshot has units');
assert(snap.enrolled === 4, 'home snapshot enrolled count');
assert(snap.dropped === 1, 'home snapshot dropped count');
assert(snap.failed === 1, 'home snapshot failed count');
assert(
  /Second Semester/i.test(snap.subjectsAsOf || ''),
  'home snapshot subjectsAsOf is latest term'
);
assert(snap.unitsCounted != null, "home snapshot GWA units counted");

// --- Grades table markers ---
for (const h of P.GRADE_TABLE_HEADERS || []) {
  assert(
    gradesHtml.toLowerCase().includes(h.toLowerCase()),
    `grades fixture has header "${h}"`
  );
}
assert(/<table[\s>]/i.test(gradesHtml), 'grades fixture has table tag');
assert(/COMP 009/.test(gradesHtml), 'grades fixture has subject row');
assert(/1\.25/.test(gradesHtml), 'grades fixture has numeric final grade');

// --- Schedule table markers ---
for (const h of P.TABLE_HEADERS || []) {
  assert(
    scheduleHtml.toLowerCase().includes(h.toLowerCase()),
    `schedule fixture has header "${h}"`
  );
}
assert(/<table[\s>]/i.test(scheduleHtml), 'schedule fixture has table tag');
assert(/COMP 009/.test(scheduleHtml), 'schedule fixture has subject code');

// --- Empty-enlistment path ---
// The empty schedule page must stay distinguishable from an unreadable one: table and
// header row present, zero subject rows, term header still parseable for the hint.
const emptyScheduleHtml = fs.readFileSync(
  path.join(__dirname, 'fixtures/schedule-empty.html'),
  'utf8'
);
for (const h of P.TABLE_HEADERS || []) {
  assert(
    emptyScheduleHtml.toLowerCase().includes(h.toLowerCase()),
    `empty schedule fixture still has header "${h}"`
  );
}
assert(
  /<table[\s>]/i.test(emptyScheduleHtml),
  'empty schedule fixture has table tag'
);
assert(
  /no records found/i.test(emptyScheduleHtml),
  'empty schedule fixture has the SIAS placeholder row'
);
assert(
  P.TERM_HEADER_PATTERN.test(emptyScheduleHtml),
  'empty schedule fixture still carries a parseable term header'
);
const emptyTerm = U.buildTermInfo(
  U.findTermOnPage({
    querySelectorAll: () => [],
    body: { innerText: emptyScheduleHtml }
  })
);
assert(
  !!emptyTerm?.shortLabel,
  'empty schedule term resolves a shortLabel for the empty-state hint'
);

// The empty-state notice must render ABOVE the landing actions — the whole point is that
// the reason lands before the buttons do.
const popupHtml = fs.readFileSync(path.join(root, 'popup/popup.html'), 'utf8');
const noticeAt = popupHtml.indexOf('id="landing-notice"');
const actionsAt = popupHtml.indexOf('class="landing-actions"');
assert(noticeAt !== -1, 'popup has a landing notice element');
assert(
  noticeAt !== -1 && actionsAt !== -1 && noticeAt < actionsAt,
  'landing notice renders above the landing actions'
);
const popupJs = fs.readFileSync(path.join(root, 'popup/popup.js'), 'utf8');
assert(
  popupJs.includes('Nothing to import yet') && popupJs.includes('is-inert'),
  'empty state makes the Import action inert instead of a no-op link'
);
assert(
  fs.readFileSync(path.join(root, 'popup/popup.css'), 'utf8').includes('.landing-btn.is-inert'),
  'inert landing action has styling'
);

// escapeHtml covers both attribute quote styles
assert(
  U.escapeHtml(`a"b'c<d>&e`) === 'a&quot;b&#39;c&lt;d&gt;&amp;e',
  `escapeHtml escapes quotes (${U.escapeHtml(`a"b'c<d>&e`)})`
);
assert(U.escapeHtml(null) === '' && U.escapeHtml(undefined) === '', 'escapeHtml: null and undefined give empty');
assert(U.escapeHtml(0) === '0', 'escapeHtml: 0 stays 0');
assert(
  !/["']/.test(U.escapeHtml(`" onfocus="x' y='`)),
  'escapeHtml: a quote in a title cannot close the attribute'
);

// Rows that add nothing: hasClassTimes matches what buildCalendarEvents adds
{
  const base = { subjectCode: 'COMP 014', description: 'Quantitative Methods', section: 'BSIT 2-9N' };
  const cases = [
    ['meetings with a time', { ...base, meetings: [{ day: 'Monday', time: { start: '18:00', end: '21:00' }, type: 'Lecture' }] }, true],
    ['no meetings, no days, lecture time left over', { ...base, meetings: [], days: [], daysPart: '', lectureTime: { start: '18:00', end: '21:00' } }, false],
    ['no meetings, days and lecture time', { ...base, meetings: [], days: ['Monday'], lectureTime: { start: '18:00', end: '21:00' } }, true],
    ['meeting with no time', { ...base, meetings: [{ day: 'Monday', time: {} }] }, false],
    ['parse error', { ...base, parseError: 'Could not read schedule', meetings: [{ day: 'Monday', time: { start: '18:00', end: '21:00' } }] }, false]
  ];
  if (typeof U.hasClassTimes !== 'function') assert(false, 'hasClassTimes exists');
  else
    for (const [name, subject, want] of cases) {
      const events = U.buildCalendarEvents([subject], '2026-08-17', '2026-12-22', {}, []).length;
      assert(U.hasClassTimes(subject) === want, `hasClassTimes: ${name} is ${want}`);
      assert(want === events > 0, `hasClassTimes agrees with buildCalendarEvents: ${name} (${events} events)`);
    }
  const tag = U.scheduleTag({ ...base, meetings: [], days: [], daysPart: '', lectureTime: { start: '18:00', end: '21:00' } });
  assert(!/^\s*·/.test(tag), `scheduleTag has no leading separator without days (${tag})`);
}

function domTable(rows, id = '') {
  return {
    id,
    tagName: 'TABLE',
    rows: rows.map((cells) => ({ cells: cells.map((textContent) => ({ textContent })) }))
  };
}

function scheduleDom(tables, headings) {
  return {
    body: { innerText: headings.join(' ') },
    getElementById: (id) => tables.find((table) => table.id === id),
    querySelectorAll: (selector) => {
      if (selector === 'table') return tables;
      if (selector.startsWith('h1,')) return headings.map((innerText) => ({ innerText }));
      return [];
    }
  };
}

async function checkScheduleReaders() {
  const scripts = [
    'shared/calendar-sync.js',
    'content/page-scrape.js',
    'content/standalone-scrape.js',
    'background/scrape-tab.js'
  ];
  for (const rel of scripts) {
    vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), ctx);
  }
  const headers = ['#', 'Subject Code', 'Description', 'Schedule'];
  const rows = [
    headers,
    ['1', 'REN 001', 'Example', 'M 08:00AM-09:00AM'],
    ['', 'Faculty: Teacher']
  ];
  const first = 'School Year 2627 - First Semester';
  const second = 'School Year 2526 - Second Semester';
  const ambiguous = 'School Year 2627 - Semester';
  const table = domTable(rows);
  const outer = domTable([['# Subject Code Description Schedule REN 001']]);
  ctx.document = scheduleDom([outer, table], [first]);
  let scheduleLoads = 0;
  let storageWrites = 0;
  let getScheduleHandler;
  ctx.SemesterConfig = { load: async () => { scheduleLoads++; }, buildTermInfo: () => null };
  ctx.chrome = {
    runtime: { onMessage: { addListener(fn) { getScheduleHandler = fn; } } },
    storage: { local: { set() { storageWrites++; } } }
  };
  vm.runInContext(fs.readFileSync(path.join(root, 'content/parser.js'), 'utf8'), ctx);
  assert(scheduleLoads === 0 && storageWrites === 0,
    'content script initialization performs no automatic schedule reads or writes');
  const requested = await new Promise((resolve) => {
    getScheduleHandler({ type: P.MESSAGE_TYPES.GET_SCHEDULE }, {}, resolve);
  });
  assert(requested.ok && scheduleLoads === 1 && storageWrites === 0,
    'GET_SCHEDULE reads the current page without caching a schedule');
  const readAll = () => Promise.all([
    ctx.__PUPSYNC_SCRAPE_DOM__(),
    ctx.__PUPSYNC_STANDALONE__(),
    ctx.__PUPSYNC_GET_SCHEDULE__()
  ]);
  for (const result of await readAll()) {
    assert(result.ok && result.subjects.length === 1 && result.subjects[0].subjectCode === 'REN 001',
      'readers select the inner schedule and preserve its subject code');
    assert(result.subjects[0].faculty === 'Teacher', 'faculty in the code column is attached to its class');
    assert(result.termHeader?.semester === 'First', 'each reader uses the explicit semester');
  }
  const main = ctx.__PUPSYNC_STANDALONE__();

  for (const headings of [[ambiguous], [first, second], ['School Year 2627'], ['School Year 2627 - Fourth Semester'], []]) {
    ctx.document = scheduleDom([table], headings);
    assert((await readAll()).every((result) => result.ok && result.termHeader === null),
      `unreadable/conflicting semester stays unknown in all readers (${headings.join(', ')})`);
  }
  assert(storageWrites === 0, 'explicit reads do not write schedule or term storage');

  ctx.document = scheduleDom([domTable([...rows, ['2', '', 'Missing code', 'M 08:00AM-09:00AM']])], [first]);
  const incomplete = ctx.__PUPSYNC_SCRAPE_DOM__();
  assert(!incomplete.ok && incomplete.error === 'Incomplete schedule rows' && incomplete.subjects.length === 1,
    'a row missing its subject code blocks an incomplete read and preserves the known row');

  ctx.document = scheduleDom([domTable([headers, ['No records found.']])], [first]);
  const empty = ctx.__PUPSYNC_STANDALONE__();
  assert(!empty.ok && empty.error === 'No enlisted subjects yet' && empty.termHeader.semester === 'First',
    'the empty schedule differs from an unreadable or unavailable schedule');

  ctx.document = scheduleDom([domTable([headers, ['1', 'REN 002', 'Reversed', 'M 09:00AM-08:00AM']])], [first]);
  const malformed = ctx.__PUPSYNC_SCRAPE_DOM__();
  assert(malformed.ok && malformed.subjects[0].subjectCode === 'REN 002' &&
    malformed.subjects[0].parseError && !malformed.subjects[0].meetings.length,
  'malformed time is not eligible and its source code is available for retention');

  const callback = vm.runInContext('pickBestScrapeResult', ctx);
  const olderChild = { ...main, termHeader: U.parseTermHeader(second), subjects: [...main.subjects, ...main.subjects] };
  const fromFrame = (frameId, result) => ({ frameId, result });
  assert(callback([fromFrame(7, olderChild), fromFrame(0, main)]) === main,
    'a larger older child frame cannot replace the main schedule');
  assert(callback([fromFrame(7, olderChild), fromFrame(0, empty)]) === empty,
    'an empty main schedule stays empty even with a larger old child frame');
  assert(callback([fromFrame(4, main), fromFrame(7, olderChild)])?.termHeader === null,
    'competing child schedules cannot authorize a Calendar term');
  assert(callback([fromFrame(4, main), fromFrame(0, { termHeadingFound: true, termHeader: null })])?.termHeader === null,
    'an incomplete main heading cannot borrow a term from a child frame');
  assert(callback([fromFrame(4, main), fromFrame(0, { termHeadingFound: false })]) === main,
    'a unique child with an explicit term remains usable when the main frame is a wrapper');
}

for (const tail of [
  'X/M 08:00AM-09:00AM', 'M//TH 08:00AM-09:00AM/01:00PM-02:00PM', 'M 08:60AM-09:00AM',
  'M 00:30AM-01:30AM', 'M 13:00PM-02:00PM', 'M 09:00AM-09:00AM', 'M 09:00AM-08:00AM',
  'M 08:00AM-09:00AM-extra'
]) {
  const parsed = U.parseScheduleWithHours(tail, '2', '3');
  assert(!!parsed.parseError && !parsed.meetings.length, `malformed schedule is rejected: ${tail}`);
}
assert(U.parseScheduleWithHours('SU 12:00AM-12:00PM', '2', '3').meetings[0]?.day === 'Sunday',
  'explicit SU maps to Sunday');
assert(U.parseScheduleWithHours('S/S 08:00AM-10:00AM/11:00AM-02:00PM', '2', '3').meetings[0]?.type === 'Lecture',
  'same-day meetings with a gap keep separate lecture and lab types');

checkScheduleReaders().catch((error) => assert(false, error.stack)).finally(() => {
  console.log(`scrape-contracts: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
});
