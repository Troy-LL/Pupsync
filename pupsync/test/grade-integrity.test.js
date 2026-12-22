/** Grade math, chronological summary, status precedence and duplicate table regressions. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const context = { console, Node: { DOCUMENT_POSITION_FOLLOWING: 4 } };
context.globalThis = context;
vm.createContext(context);
for (const file of ['shared/constants.js', 'shared/utils.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const U = context.PUPUtils;
const subject = (subjectCode, units, grade, gradeText = String(grade), status = '') => ({
  subjectCode,
  units: String(units),
  grade,
  gradeText,
  status
});
const semester = (schoolYearCode, term, subjects, label = `School Year ${schoolYearCode} - ${term} Semester`) => ({
  schoolYearCode,
  semester: term,
  label,
  subjects
});

let passed = 0;
function check(value, message) {
  assert.ok(value, message);
  passed++;
}

const weighted = U.computeAcademicStanding([
  semester('2526', 'First', [subject('A', 3, 1), subject('B', 1, 2)])
]);
check(weighted.gwa === 1.25 && weighted.totalUnits === 4, '3u at 1.00 plus 1u at 2.00 gives 1.25 / 4 units');

const yearSems = [
  semester('2526', 'First', [subject('A', 3, 1), subject('B', 3, 1.25)]),
  semester('2526', 'Second', [subject('C', 3, 1)])
];
const yearBreakdown = U.buildGradesBreakdown(yearSems);
check(yearBreakdown.standing.gwa === 1.08, 'cumulative average is rounded after all grade points');
check(yearBreakdown.years[0].gwa === yearBreakdown.standing.gwa, 'year total uses unrounded semester grade points');

const harshGrade = U.computeAcademicStanding([
  semester('2526', 'First', [subject('LOW', 3, 2.51)])
]);
check(harshGrade.disqualifiers[0].includes('worse than the 2.50 honors cutoff'), 'cutoff reason describes the grade direction correctly');

const shuffled = [
  semester('2627', 'Summer', [subject('NEW', 1, 2)]),
  semester('2425', 'First', [subject('OLD', 3, 1)])
];
check(U.buildGradesHomeSnapshot(shuffled).subjectsAsOf.includes('2627'), 'Home selects latest chronological term');

const statusResult = U.computeAcademicStanding([
  semester('2526', 'First', [subject('DRP 1', 3, 1.5, '1.50', 'DRP')])
]);
check(statusResult.disqualified && statusResult.totalUnits === 0, 'withdrawal status overrides a stale numeric grade');
check(U.buildGradesBreakdown([
  semester('2526', 'First', [subject('DRP 1', 3, 1.5, '1.50', 'DRP')])
]).years[0].semesters[0].subjects[0].grade === null, 'breakdown displays the status instead of a stale numeric mark');
check(U.buildGradesHomeSnapshot(shuffled).unitsCounted === '4', 'Home reports units counted in GWA');

// Minimal DOM surface for exercising the injected scraper without a browser or live SIAS.
function cell(text) { return { textContent: text }; }
function row(values) {
  const cells = values.map(cell);
  return { querySelectorAll: () => cells };
}
function table(rows, markup) {
  return {
    outerHTML: markup,
    querySelectorAll: (selector) => selector === 'tr' ? rows : [],
    compareDocumentPosition: (other) => other.position > this.position ? 4 : 0
  };
}
const header = ['Subject Code', 'Description', 'Units', 'Final Grade', 'Grade Status'];
const markup = '<table><tr>header</tr><tr>G 1</tr></table>';
const tables = [
  table([row(header), row(['G 001', 'Grade', '3', '1.00', 'Passed'])], markup),
  table([row(header), row(['G 001', 'Grade', '3', '1.00', 'Passed'])], markup)
];
tables.forEach((t, i) => (t.position = i + 2));
const banner = { textContent: 'School Year 2526 - First Semester', position: 1,
  compareDocumentPosition: (other) => other.position > 1 ? 4 : 0 };
context.document = {
  querySelectorAll: (selector) => selector === 'table' ? tables : selector === ':scope *' ? [] : [banner]
};
vm.runInContext(fs.readFileSync(path.join(root, 'content/grades-scrape.js'), 'utf8'), context);
const scraped = context.__PUPSYNC_SCRAPE_GRADES__();
check(scraped.semesters.length === 1 && scraped.standing.totalUnits === 3, 'identical same-term table markup is counted once');

const popup = fs.readFileSync(path.join(root, 'popup/popup.js'), 'utf8');
const markupPopup = fs.readFileSync(path.join(root, 'popup/popup.html'), 'utf8');
check(!popup.includes("Fool's bronze") && popup.includes('This is an estimate.') &&
  markupPopup.includes('Only the registrar can confirm honors eligibility.'), 'honors copy is neutral and states estimate limits');
console.log(`grade-integrity: ${passed} checks passed`);
