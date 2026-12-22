const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ctx = vm.createContext({});
for (const file of ['constants', 'utils']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../shared', file + '.js'), 'utf8'), ctx);
}
const U = vm.runInContext('PUPUtils', ctx);
const meetings = [
  { day: 'Thursday', time: { start: '10:00', end: '11:00' } },
  { day: 'Monday', time: { start: '12:00', end: '13:00' } }
];
const a = {subjectCode:'COMP 016', section:'A', meetings};
const b = {...a, section:'B'};
const reversed = {...a, meetings: [...meetings].reverse()};
const build = (...subjects) => U.buildCalendarEvents(subjects, '2026-09-01', '2026-12-19', {});
const controls = build(a,b);
assert.equal(new Set(controls.map(e=>e.eventKey)).size,4,'one key per section and meeting');
assert.equal(build(reversed)[1].eventKey,controls[0].eventKey);
assert.equal(build({...a,subjectCode:' comp  016 '})[0].eventKey,controls[0].eventKey);
const edits = {};
const move = {day:'Sunday', start:'11:00', end:'12:00'};
U.setMeetingOverride(a, edits, 0, move);
const [edited,other] = U.applyAllScheduleOverrides([reversed,b],{[U.subjectKey(a)]:edits});
assert.equal(edited.meetings[1].day,'Sunday');
assert.equal(edited.meetings[0].day,'Monday');
assert.equal(other.meetings[0].day,'Thursday');
assert.equal(build(edited)[1].eventKey,controls[0].eventKey);
assert.equal(build(edited)[1].payload.extendedProperties.private.pupsyncEventKey,controls[0].eventKey);
U.setMeetingOverride(reversed,edits,1,null);
assert.equal(Object.keys(edits).length,0);
assert.equal(U.normalizeDescriptionTemplate(''), '');
console.log('Meeting identity and description checks passed');
