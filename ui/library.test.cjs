'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, 'show-library.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

test('desktop library restores a draft and keeps Save as new separate', async () => {
  const controls = new Map();
  function node(id) {
    if (!controls.has(id)) {
      controls.set(id, {
        value: '',
        options: [],
        addEventListener(type, listener) { this[type] = listener; },
        replaceChildren(...options) { this.options = options; },
        add(option) { this.options.push(option); },
      });
    }
    return controls.get(id);
  }
  let payload = JSON.stringify({
    draft: { title: 'Rehearsal', cues: [{ name: 'Doors', minutes: 5 }] },
    shows: [{ id: 'original', title: 'Show', cues: [{ name: 'Welcome', minutes: 3 }] }],
  });
  let cues = [];
  const window = {
    __TAURI__: { core: {
      async invoke(command, args) {
        if (command === 'load_workspace') return payload;
        assert.equal(command, 'save_workspace');
        payload = args.payload;
      },
    } },
    timeCubeRundown: {
      read: () => cues,
      validate: value => value,
      load: value => { cues = value; },
      restore: value => { cues = value; },
      checkpoint: () => ({ index: 0, active: false, elapsed: 0, actuals: [] }),
    },
    addEventListener(type, listener) { this[type] = listener; },
  };
  vm.runInNewContext(source, {
    window, document: { getElementById: node }, crypto: { randomUUID: () => 'copy' },
    Option: function (title, value) { Object.assign(this, { title, value }); },
  });
  await flush();
  assert.equal(node('show-name').value, 'Rehearsal');
  assert.equal(cues[0].name, 'Doors');

  node('saved-shows').value = 'original';
  node('load-show').click();
  assert.equal(cues[0].name, 'Welcome');
  node('show-name').value = 'Show copy';
  node('save-copy').click();
  await flush();
  assert.deepEqual(JSON.parse(payload).shows.map(show => [show.id, show.title]), [
    ['original', 'Show'], ['copy', 'Show copy'],
  ]);
});
