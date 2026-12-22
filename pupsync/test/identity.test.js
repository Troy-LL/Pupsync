const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const root = path.join(__dirname, '..');
const load = (context, file) => vm.runInContext(
  fs.readFileSync(path.join(root, file), 'utf8'),
  context,
  { filename: file }
);

const firstId = '2099-12345-MN-0';
const secondId = '2099-12345-MN-1';
const name = (first, id = firstId) => `PEÑA, ${first} (${id})`;
const dom = vm.createContext({ document: {} });
load(dom, 'shared/utils.js');
load(dom, 'content/identity-scrape.js');

const parse = dom.PUPUtils.parseSiasStudentName;
for (const [input, expected] of [
  ['MARI\u0301A-JOSÉ', 'María-José'],
  ['ÑORA', 'Ñora'],
  ['D’ARCY', 'D’Arcy'],
  ['D\'ARCY', 'D\'Arcy'],
  ['A', 'A']
]) {
  const parsed = parse(name(input));
  assert.equal(parsed.firstName, expected);
  assert.equal(parsed.lastName, 'PEÑA');
  assert.equal(parsed.studentNumber, firstId);
}
assert.equal(parse('prefix: '+name('MARIA')), null);
assert.equal(parse(name('MARIA')+' suffix'), null);
assert.equal(parse(name('MARIA JOSÉ')).firstName, 'Maria');

const banner = (textContent, parentElement = null) => ({ textContent, parentElement });
function scan(...nodes) {
  dom.document.querySelectorAll = () => nodes;
  return dom.__PUPSYNC_SCRAPE_IDENTITY__();
}
for (const length of [139, 140, 141, 200]) {
  const text = name('W'.repeat(length - name('').length));
  assert.equal(text.length, length);
  assert.equal(scan(banner(text)).ok, true);
}
for (const length of [11, 12, 13]) {
  assert.equal(scan(banner('W'.repeat(length))).ok, false);
}
const wrapper = banner('Settings ' + name('MARIA'));
const child = banner(name('MARIA'), wrapper);
assert.equal(scan(wrapper, child).firstName, 'Maria');
assert.equal(scan(banner(name('MARIA')), banner(name('MARIA'))).ok, true);
assert.equal(scan(banner(name('MARIA')), banner(name('MARIA', secondId))).ambiguous, true);
assert.equal(scan().ok, false);

async function run() {
  const stored = {};
  let hostname = 'sis2.pup.edu.ph';
  let frames = [];
  let writes = 0;
  const chrome = {
    tabs: { get: async () => ({ url: 'https://' + hostname + '/student/grades' }) },
    storage: { local: {
      get: async (key) => ({ [key]: stored[key] }),
      set: async (data) => { ++writes; Object.assign(stored, data); }
    }},
    scripting: { executeScript: async ({ files }) => files ? [] : frames }
  };
  const worker = vm.createContext({ chrome, crypto: webcrypto, URL, TextEncoder });
  load(worker, 'shared/constants.js');
  load(worker, 'background/scrape-tab.js');
  const frame = (identity, grades, ownHost = hostname) => ({
    result: { hostname: ownHost, identity, grades }
  });
  const first = scan(banner(name('MARIA')));
  const second = scan(banner(name('MARIA', secondId)));
  frames = [frame(first)];
  const [one, same] = await Promise.all([
    worker.scrapeTabIdentity(7),
    worker.scrapeTabIdentity(7)
  ]);
  assert.match(one.identityKey, /^[0-9a-f]{64}$/);
  assert.equal(same.identityKey, one.identityKey);
  assert.equal(writes, 1);
  const restarted = vm.createContext({ chrome, crypto: webcrypto, URL, TextEncoder });
  load(restarted, 'shared/constants.js');
  load(restarted, 'background/scrape-tab.js');
  assert.equal((await restarted.scrapeTabIdentity(7)).identityKey, one.identityKey);
  assert.equal(writes, 1);
  for (const data of [one, stored]) {
    assert.ok(!JSON.stringify(data).includes(firstId));
    assert.ok(!JSON.stringify(data).includes(secondId));
  }

  frames = [frame(second)];
  const replacement = await worker.scrapeTabIdentity(7);
  assert.equal(replacement.firstName, one.firstName);
  assert.notEqual(replacement.identityKey, one.identityKey);

  hostname = 'sis1.pup.edu.ph';
  frames = [frame(first)];
  const otherCampus = await worker.scrapeTabIdentity(7);
  assert.notEqual(otherCampus.identityKey, one.identityKey);
  hostname = 'sis2.pup.edu.ph';

  frames = [frame(first), frame(second)];
  assert.equal((await worker.scrapeTabIdentity(7)).ok, false);
  frames = [frame(first), frame({ ok: false, ambiguous: true })];
  assert.equal((await worker.scrapeTabIdentity(7)).ok, false);
  frames = [frame(first, undefined, 'different.pup.edu.ph')];
  assert.equal((await worker.scrapeTabIdentity(7)).ok, false);

  const grades = { ok: true, semesters: [{ subjects: [{ grade: 1.23 }] }] };
  const otherGrades = { ok: true, semesters: [{ subjects: [{ grade: 1.86 }] }] };
  frames = [frame(first, grades)];
  const verifiedGrades = await worker.scrapeTabGrades(7);
  assert.equal(verifiedGrades.identityKey, one.identityKey);
  assert.ok(!JSON.stringify(verifiedGrades).includes(firstId));
  frames = [frame(first), frame(null, grades)];
  const unlabeledGrades = await worker.scrapeTabGrades(7);
  assert.equal(unlabeledGrades.ok, true);
  assert.equal(unlabeledGrades.identityKey, null);
  frames = [frame(first, grades), frame(first, grades)];
  assert.equal((await worker.scrapeTabGrades(7)).identityKey, one.identityKey);
  frames = [frame(first, grades), frame(second, otherGrades)];
  assert.equal((await worker.scrapeTabGrades(7)).ok, false);

  console.log('identity tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
