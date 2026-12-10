/* Tiny test runner: no dependencies. Every test prints PASS/FAIL; process exits 1 on any failure. Skipped tests are counted as SKIPPED, never as passed. */
const assert = require('node:assert/strict');
let pass = 0, fail = 0, skip = 0; const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
function skipTest(name, why) { queue.push({ name, skip: why }); }
async function run(suite) {
  for (const t of queue) {
    if (t.skip) { skip++; console.log('  SKIPPED  ' + t.name + ' (' + t.skip + ')'); continue; }
    try { await t.fn(); pass++; console.log('  PASS     ' + t.name); }
    catch (e) { fail++; console.log('  FAIL     ' + t.name + '\n           ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n           ')); }
  }
  console.log(suite + ': ' + pass + ' passed, ' + fail + ' failed, ' + skip + ' skipped');
  if (fail) process.exitCode = 1;
  return { pass, fail, skip };
}
module.exports = { assert, test, skipTest, run };
