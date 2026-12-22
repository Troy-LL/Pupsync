/**
 * Term data sanity checks. Warns (does not fail) when the bundled dates run out soon.
 * Run: node test/term-data.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error('FAIL:', msg);
  }
}

const csv = fs.readFileSync(path.join(root, 'config/academic-calendar.csv'), 'utf8');
const context = vm.createContext({ console });
for (const file of ['shared/constants.js', 'shared/utils.js', 'shared/semester-config.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
}
const { PUPUtils: U, SemesterConfig: config } = context;
const rows = csv
  .split(/\r?\n/)
  .filter((l) => /^\d{4},/.test(l))
  .map((l) => l.split(','));
const ends = rows.map((r) => r[3]).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
assert(ends.length > 0, 'csv has dated term rows');
for (const r of rows) {
  if (r[2] && r[3]) assert(U.isValidDateRange(r[2], r[3]), `term ${r[0]} ${r[1]} uses valid dates`);
}

const noClass = JSON.parse(fs.readFileSync(path.join(root, 'config/no-class-dates.json'), 'utf8'));
for (const [sy, terms] of Object.entries(noClass)) {
  assert(/^\d{4}$/.test(sy), `no-class key ${sy} is a SY code`);
  for (const [term, value] of Object.entries(terms)) {
    const list = Array.isArray(value) ? value : value?.dates || [];
    assert(Array.isArray(list), `no-class ${sy} ${term} has a date list`);
  }
}

config.parseCsv(csv);
const explicit = config.lookup('2627', 'First');
assert(explicit.semesterStart === '2026-08-17' && explicit.semesterEnd === '2026-12-22' &&
  explicit.dateSource === 'csv-override', 'confirmed 2627 First dates remain exact');
assert(config.lookup('2728', 'First').dateSource === 'csv-rule', 'undated terms expose their rule source');
assert(config.lookup('2627', 'Unknown') === null, 'unknown terms never get a default semester');

const schema = 'school_year_code,semester,start_date,end_date,start_month,start_day,end_month,end_day,sy_year_part';
config.parseCsv([
  schema,
  '2627,First,2027-02-29,2027-03-12',
  '2627,Second,2027-05-30,2027-01-20',
  '2627,Summer,2027-07-05,2027-07-05',
  '*,First,,,13,1,12,20,start'
].join('\n'));
assert(config.loadError && config.lookup('2627', 'First').dateSource === 'builtin' &&
  config.lookup('2627', 'First').semesterStart === '2026-08-03',
'impossible explicit and rule dates fall back to marked default dates');
assert(config.lookup('2627', 'Second').dateSource === 'builtin', 'reversed dates do not override valid defaults');
assert(config.lookup('2627', 'Summer').semesterStart === '2027-07-05' &&
  config.lookup('2627', 'Summer').dateSource === 'csv-override', 'same-day ranges stay valid');
try {
  config.parseCsv('incorrect,header');
  assert(false, 'corrupt calendar header is rejected');
} catch (error) {
  assert(/header/.test(error.message) && config.lookup('2627', 'First').dateSource === 'builtin',
    'corrupt header is distinguishable and uses a marked fallback');
}
for (const semester of ['First', 'Second', 'Third', 'Summer', 'Midyear']) {
  const configured = config.lookup('2627', semester);
  const fallback = U.deriveSemesterDatesFromTerm({ schoolYearCode: '2627', semester });
  assert(fallback.dateSource === 'builtin' && fallback.semesterStart === configured.semesterStart &&
    fallback.semesterEnd === configured.semesterEnd,
  `built-in ${semester} dates agree when the config reader is unavailable`);
}

const meeting = (day, start = '07:00', end = '08:00') => ({
  subjectCode: 'REN 001',
  meetings: [{ day, time: { start, end } }]
});
const build = (subject, start = '2026-12-15', end = '2026-12-22', omitted = []) =>
  U.buildCalendarEvents([subject], start, end, {}, omitted);
const before = process.env.TZ;
for (const zone of ['Asia/Manila', 'America/Los_Angeles']) {
  process.env.TZ = zone;
  const weekly = build(meeting('Wednesday'))[0]?.payload;
  assert(weekly?.start.dateTime === '2026-12-16T07:00:00+08:00' &&
    weekly?.recurrence[0] === 'RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20261222T155959Z',
  `first occurrence and inclusive midnight are fixed to Manila in ${zone}`);
  assert(Date.parse(weekly?.start.dateTime) + 7 * 86400000 > Date.parse('2026-12-22T15:59:59Z'),
    `next Wednesday is outside UNTIL in ${zone}`);
  assert(build(meeting('Tuesday'), '2026-12-22', '2026-12-22').length === 1,
    `one-day term with a matching meeting does emit a series in ${zone}`);
  assert(build(meeting('Wednesday'), '2026-12-22', '2026-12-22').length === 0,
    `one-day term without a matching meeting emits zero series in ${zone}`);
  const dates = config.flattenTermBlock({
    holidays: [{ date: '2025-12-29' }, { date: '2025-02-29' }, { date: '2026-01-05' }],
    vacations: [{ start: '2025-12-29', end: '2026-01-05' }],
    exams: [{ start: '2026-01-04', end: '2026-01-05' }]
  });
  const crossing = build(meeting('Monday'), '2025-12-22', '2026-01-12', dates)[0]?.payload;
  assert(dates.length === 8 &&
    crossing?.recurrence[1] === 'EXDATE;TZID=Asia/Manila:20251229T070000,20260105T070000',
  `cross-year holidays are validated and deduplicated in ${zone}`);
  const leap = build(meeting('Tuesday'), '2028-02-28', '2028-03-14', ['2028-02-29', '2028-02-29'])[0]?.payload;
  assert(leap?.recurrence[1] === 'EXDATE;TZID=Asia/Manila:20280229T070000',
    `leap day is excluded exactly once in ${zone}`);
}
if (before === undefined) delete process.env.TZ;
else process.env.TZ = before;

for (const [subject, start, end] of [
  [meeting('Tuesday'), '2026-12-22', '2026-12-15'],
  [meeting('Tuesday'), '2027-02-29', '2027-03-01'],
  [meeting('Tuesday', '08:60', '10:00'), '2026-12-15', '2026-12-22'],
  [meeting('Tuesday', '10:00', '09:00'), '2026-12-15', '2026-12-22'],
  [meeting('Unspecified'), '2026-12-15', '2026-12-22']
]) {
  assert(build(subject, start, end).length === 0 && !!U.calendarInputError([subject], start, end),
    'malformed input produces no events and gives the worker a validation error');
}

const lastEnd = ends.sort().pop();
const soon = new Date();
soon.setMonth(soon.getMonth() + 6);
if (lastEnd && lastEnd < soon.toISOString().slice(0, 10)) {
  console.warn(
    `WARN: bundled term dates end ${lastEnd}. Add the next school year (see docs/ANNUAL-UPKEEP.md).`
  );
}

console.log(`term-data: ${passed} passed, ${failed} failed (data through ${lastEnd})`);
process.exit(failed ? 1 : 0);
