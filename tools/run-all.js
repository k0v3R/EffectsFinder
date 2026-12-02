'use strict';
/* Run every test suite. tools/test-lib.js is the shared harness, not a suite. */
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawnSync;

var suites = fs.readdirSync(path.join(__dirname))
  .filter(function (f) { return /^test-.+\.js$/.test(f) && f !== 'test-lib.js'; })
  .sort();

var failed = 0;
for (var i = 0; i < suites.length; i++) {
  process.stdout.write('\n== ' + suites[i] + ' ==\n');
  var r = spawn(process.execPath, [path.join(__dirname, suites[i])], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}

console.log('\n' + suites.length + ' suites, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
