'use strict';
/* Run every test suite. tools/test-lib.js is the shared harness, not a suite;
   tools/check-es3.js is the static ES3/BOM check and runs first. */
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawnSync;

var runs = ['check-es3.js'];
runs = runs.concat(
  fs.readdirSync(path.join(__dirname))
    .filter(function (f) { return /^test-.+\.js$/.test(f) && f !== 'test-lib.js'; })
    .sort()
);

var failed = 0;
for (var i = 0; i < runs.length; i++) {
  process.stdout.write('\n== ' + runs[i] + ' ==\n');
  var r = spawn(process.execPath, [path.join(__dirname, runs[i])], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}

process.exit(failed ? 1 : 0);
