'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { message, feedbackTitle } = require('./com.boothproductions.timecube.sdPlugin/plugin.js');

test('Stream Deck shows timer data and emits a padded OSC message', () => {
  const action = 'com.boothproductions.timecube.countdown';
  assert.equal(feedbackTitle(action, { status: 'live', running: true, current: 'Doors', remaining: -500 }), '−00:01\nHold');
  assert.equal(feedbackTitle(action, { status: 'stale' }), 'Time Cube\nStale');
  const packet = message('/timecube/start');
  assert.equal(packet.length, 20);
  assert.equal(packet.toString('ascii'), '/timecube/start\0,\0\0\0');
});
