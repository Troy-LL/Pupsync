// Rebuild the extension, site and store artwork from the approved Calendar Plus SVG.
const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');
const { PNG } = require('pngjs');

const root = path.resolve(__dirname, '../..');
const file = (name) => path.join(root, name);
const logo = fs.readFileSync(file('pupsync/popup/logo.svg'), 'utf8');
const paths = logo.replace(/<svg[^>]*>|<\/svg>/g, '').trim();
const svg = (w, h, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`;

function render(name, source, { opaque = false } = {}) {
  const pixels = new Resvg(source, { font: { loadSystemFonts: false } }).render();
  // Write the full-bleed promotional artwork as 24-bit RGB. Icons retain alpha.
  const data = opaque
    ? PNG.sync.write({ width: pixels.width, height: pixels.height, data: pixels.pixels }, { colorType: 2 })
    : pixels.asPng();
  fs.writeFileSync(file(name), data);
}

for (const size of [16, 32, 48, 128]) {
  // The Web Store expects a 96px mark centered in a 128px transparent canvas.
  const pad = size === 128 ? 16 : 0;
  const scale = (size - 2 * pad) / 96;
  render(`pupsync/icons/icon${size}.png`, svg(size, size,
    `<g transform="translate(${pad} ${pad}) scale(${scale})">${paths}</g>`));
}
fs.writeFileSync(file('site/logo.svg'), logo);
render('site/icon.png', svg(128, 128, `<g transform="scale(${128 / 96})">${paths}</g>`));

// Separate the maroon silhouette from the popup header and promotional backgrounds.
const outlined = `<path fill="#fffaf6" stroke="#fffaf6" stroke-width="12" stroke-linejoin="round"
  d="M0 24Q0 10 14 10H82Q96 10 96 24V70L70 96H16Q0 96 0 80Z"/>
${paths}`;
fs.writeFileSync(file('pupsync/icons/on-maroon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -3 108 108">\n${outlined}\n</svg>\n`);

// Timetable blocks along the edges. The opposite edge repeats the pattern rotated 180°.
const columns = [
  [-42, [60, '#e86872'], [65, '#ae1634'], [53, '#ffb337'], [72, '#c82c4b']],
  [-94, [68, '#c82c4b'], [98, '#f88684'], [38, '#9e1230'], [46, '#ae1634'], [80, '#ffbd53']],
  [-22, [73, '#ac1533'], [45, '#9e1230'], [79, '#c82c4b'], [68, '#ec6371']]
];
const edge = columns.map(([y, ...cells], i) => cells.map(([h, color]) => {
  const block = `<rect x="${44 * i - 16}" y="${y}" width="37" height="${h}" rx="7" fill="${color}"/>`;
  y += h + 7;
  return block;
}).join('')).join('');

// Outlined Bricolage Grotesque 800 keeps the wordmark deterministic offline.
const wordmark = fs.readFileSync(file('store/promo/wordmark.svg'), 'utf8');
function promo(name, width, height, markTransform, label = '') {
  const side = `<g transform="scale(${height / 280})">${edge}</g>`;
  render('store/promo/' + name, svg(width, height, `
    <rect width="100%" height="100%" fill="#7a0019"/>
    ${side}<g transform="translate(${width} ${height}) rotate(180)">${side}</g>
    <g transform="${markTransform}">${outlined}</g>${label}`), { opaque: true });
}
promo('promo-tile-440x280.png', 440, 280, 'translate(156 74) scale(1.333333)');
promo('marquee-1400x560.png', 1400, 560, 'translate(339 179) scale(2.041667)',
  `<g transform="translate(577 222)">${wordmark}</g>`);
