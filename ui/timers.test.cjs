'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { IndependentTimer, formatTimer } = require('./timers.js');

test('independent timers hold, resume, reset, and use the right time source', () => {
  const down = new IndependentTimer('down', 5000);
  const up = new IndependentTimer('up', 0);
  const absolute = new IndependentTimer('absolute', 10000);
  down.start(0);
  up.start(2000);
  down.hold(3000);
  assert.equal(down.value(5000, 0), 2000);
  assert.equal(up.value(5000, 0), 3000);
  down.start(5000);
  assert.equal(down.value(8000, 0), -1000);
  assert.equal(absolute.value(60000, 9500), 500);
  down.reset();
  assert.equal(down.value(9000, 0), 5000);
  assert.equal(formatTimer(2999, true), '00:02');
  assert.equal(formatTimer(-1, false), '−00:01');
  assert.equal(formatTimer(3660000, false), '1:01:00');
});
