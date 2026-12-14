'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readTable } = require('./run-sheet-pdf');

test('reads a production schedule with split times, explicit durations and untimed markers', () => {
  const line = (y, cells) => cells.map(([x, text]) => ({ x, y, text }));
  const items = [
    ...line(200, [[10, 'TIME'], [65, 'TIME'], [110, 'DUR'], [150, 'SECTION'], [220, 'DESCRIPTION'], [550, 'WHO']]),
    ...line(175, [[10, '12:00'], [65, '12:03'], [110, '3'], [150, 'Program'], [220, 'OPENING VIDEO']]),
    ...line(150, [[220, 'PRESENTER ADDRESS']]),
    ...line(142, [[10, '12:03'], [38, '-'], [65, '12:10'], [110, '9'], [150, 'Program'], [550, 'Presenter']]),
    ...line(133, [[220, ':: Presenter takes stage']]),
    ...line(110, [[10, '12:10'], [65, '12:20'], [150, 'Program'], [220, 'Panel']]),
    ...line(80, [[10, '12:20'], [38, '-'], [150, 'Program'], [220, 'Close']]),
  ];
  const { cues, conflicts, columns } = readTable(items);
  assert.deepEqual({ cues, conflicts }, {
    cues: [
      { name: 'OPENING VIDEO', minutes: 3 }, { name: 'PRESENTER ADDRESS', minutes: 9 },
      { name: 'Panel', minutes: 10 }, { name: 'Close', minutes: 0 },
    ],
    conflicts: 1,
  });
  const continuation = readTable(line(100, [[10, '13:00'], [65, '14:30'], [110, '1 hr 30 mins'], [220, 'Workshop']]), 2.5, columns);
  assert.deepEqual(continuation.cues, [{ name: 'Workshop', minutes: 90 }]);
});
