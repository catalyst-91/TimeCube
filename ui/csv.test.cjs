'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseRundown, exportActuals } = require('./rundown-csv.js');

test('rundown CSV handles spreadsheet quoting, empty rows, and invalid timing', () => {
  assert.deepEqual(parseRundown('\uFEFFcue,duration_minutes\r\n"Welcome, ""Jay""",1.25\r\n\r\nDoors,0'), [
    { name: 'Welcome, "Jay"', minutes: 1.25 },
    { name: 'Doors', minutes: 0 },
  ]);
  assert.throws(() => parseRundown('cue,duration_minutes\nBad,-2'), /data row 1/);
  assert.throws(() => parseRundown('cue,duration_minutes\n"Bad,5'), /Unclosed/);
});

test('actuals export includes signed variance and neutralizes formula cells', () => {
  assert.equal(exportActuals([{ name: '=12+8', planned: 3000, actual: 2100 }]),
    'cue,planned_seconds,actual_seconds,variance_seconds\r\n"\'=12+8",3.000,2.100,-0.900\r\n');
});

test('imports common run-sheet headings and clock durations beneath a title row', () => {
  assert.deepEqual(parseRundown('Production meeting\nTime,Description,DUR\n12:00,Opening video,3:30\n12:04,Panel,15 min'), [
    { name: 'Opening video', minutes: 3.5 },
    { name: 'Panel', minutes: 15 },
  ]);
});
