const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const drawing = [];
const context2d = {
  measureText: s => ({ width: [...s].length * 7 }),
  fillText: (text, x, y) => drawing.push({ text, x, y }),
  scale() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  strokeRect() {}, roundRect() {}, fill() {}, save() {}, restore() {}, rect() {}, clip() {}
};
const document = { createElement(tag) {
  if (tag === 'canvas') return { width: 0, height: 0, getContext: () => context2d };
  return { set innerHTML(value) { this.firstElementChild = { markup: value }; } };
} };
const ctx = vm.createContext({ document });
for (const file of ['shared/constants.js', 'shared/utils.js', 'shared/schedule-grid-image.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), ctx);
}
const U = ctx.PUPUtils, G = ctx.PUPGridImage;
const slots = [
  { day: 'Monday', startMin: 540, endMin: 600 },
  { day: 'Monday', startMin: 540, endMin: 600 },
  { day: 'Monday', startMin: 600, endMin: 660 },
  { day: 'Tuesday', startMin: 540, endMin: 600 }
];
U.assignBlockLanes(slots);
assert.deepEqual(slots.map(x => x.laneCount), [2, 2, 1, 1]);
assert.notEqual(slots[0].lane, slots[1].lane);
// Connected overlaps must preserve a stable lane for the entire interval.
const connected = [
  {day:'Monday', startMin:0, endMin:60},
  {day:'Monday', startMin:30, endMin:90},
  {day:'Monday', startMin:60, endMin:120}
];
U.assignBlockLanes(connected);
assert.deepEqual(connected.map(x => x.laneCount), [2,2,2]);
for (const {hex} of ctx.PUPSYNC.COLORS) {
  const lum = c => { let n = parseInt(c,16)/255; return n <= 0.04045 ? n/12.92 : ((n+0.055)/1.055)**2.4; };
  const L = .2126*lum(hex.slice(1,3))+.7152*lum(hex.slice(3,5))+.0722*lum(hex.slice(5,7));
  const ratio = G.textColorForHex(hex) === '#000000' ? (L+.05)/.05 : 1.05/(L+.05);
  assert.ok(ratio >= 4.5, `${hex}: ${ratio}`);
}
const block = {subjectCode:'TEST 1', subjectKey:'TEST 1::A', description:'Long course', section:'Section A', day:'Monday', timeLabel:'9:00AM–10:00AM', type:'Lab', colorHex:'#33B679', top:0, height:40, widthPct:20, leftPct:0};
const model = { days:['Monday'], totalHeight:100, hourLabels:[], blocks:[block] };
const svg = G.buildWeekGridSvg(model).markup;
assert.match(svg, /role="group"/);
assert.match(svg, /data-subject-key="TEST 1::A"/);
assert.match(svg, /aria-label="[^"]*Edit schedule: TEST 1, Long course, Section A, Monday, 9:00AM–10:00AM, Lab"/);
const visible = G.blockTextLines(block, (840 - 54 - 8) * .2 - 4, 38).lines.map(line => line.text).join(' ');
assert.ok(svg.includes(`aria-label="${visible}. Edit schedule:`));
assert.match(svg, /clip-path="url\(#schedule-block-clip-0\)"/);
const long = 'LongUnbroken'.repeat(30);
const agenda = G.agendaLines(context2d, { blocks:[{...block, description:long}] }, 100);
assert.ok(agenda.every(line => context2d.measureText(line).width <= 100));
assert.ok(agenda.join('').includes(long));
for (const width of [8, 26, 38, 44, 45, 72]) {
  const fitted = G.blockTextLines({...block, chipLabel:'Very long label'}, width, 80);
  assert.equal(fitted.padX, width < 45 ? 2 : 6);
  if (width >= 38) assert.ok(fitted.lines.length, 'leave room for a short label');
  for (const line of fitted.lines) {
    assert.notEqual(line.text, '…');
    assert.ok(G.measureTextWidth(line.text, line.size, line.weight) + 2 * fitted.padX <= width);
  }
}
const canvas = G.drawWeekGridCanvas(model, { scale:1, footer:'footer' });
assert.ok(canvas.height > G.layout(model).height);
assert.ok(drawing.some(x => x.text.includes('Long course')));
const dense = { ...model, blocks:Array.from({length:159}, () => block) };
const denseCanvas = G.drawWeekGridCanvas(dense, {scale:2});
assert.ok(denseCanvas.height <= 32767, `height ${denseCanvas.height}`);
console.log('Grid regression tests passed');
