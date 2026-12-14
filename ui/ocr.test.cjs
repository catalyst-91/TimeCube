'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recognizeCueLines } = require('./photo-ocr.js');

test('finds cue durations in recognized text and reports skipped lines', () => {
  assert.deepEqual(recognizeCueLines('OPENING RUN OF SHOW\nWelcome | 5 min\nPanel — 17.5 minutes\nDoors 19:00'), {
    cues: [{ name: 'Welcome', minutes: 5 }, { name: 'Panel', minutes: 17.5 }],
    skipped: 2, inferred: 0,
  });
});

test('interprets leading and trailing time ranges without treating a wall time as a duration', () => {
  assert.deepEqual(recognizeCueLines('09:10 – 09:40 Keynote\nOvernight change 23:55–00:10\nDoors 19:00'), {
    cues: [{ name: 'Keynote', minutes: 30 }, { name: 'Overnight change', minutes: 15 }],
    skipped: 1, inferred: 2,
  });
});
