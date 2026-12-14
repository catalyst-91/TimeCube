'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { projectRundown } = require('./run-projection');

test('protects the fixed start, projects actual finish, and flags lateness', () => {
  const fixedStart = '2026-12-14T10:00';
  const fixed = new Date(fixedStart).getTime();
  const rundown = [{ minutes: 4 }, { minutes: 5, fixedStart }, { minutes: 1 }];
  const early = projectRundown(rundown, 0, fixed - 360000, 0, false, 0);
  assert.equal(early[1].start, fixed);
  assert.equal(early[1].lateBy, 0);
  const late = projectRundown(rundown, 0, fixed - 30000, 0, true, 90000);
  assert.equal(late[0].end, fixed + 60000);
  assert.equal(late[1].lateBy, 60000);
  assert.equal(late[2].start, fixed + 360000);
});
