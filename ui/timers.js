'use strict';

(() => {
  class IndependentTimer {
    constructor(mode, target) {
      this.mode = mode;
      this.target = target;
      this.elapsed = 0;
      this.started = null;
    }

    start(now) {
      if (this.mode !== 'absolute' && this.started === null) this.started = now;
    }

    hold(now) {
      if (this.started !== null) {
        this.elapsed += Math.max(0, now - this.started);
        this.started = null;
      }
    }

    reset() {
      this.elapsed = 0;
      this.started = null;
    }

    value(now, wallTime) {
      if (this.mode === 'absolute') return this.target - wallTime;
      const elapsed = this.elapsed + (this.started === null ? 0 : Math.max(0, now - this.started));
      return this.mode === 'up' ? elapsed : this.target - elapsed;
    }
  }

  function formatTimer(milliseconds, countUp) {
    const magnitude = Math.abs(milliseconds) / 1000;
    const seconds = countUp ? Math.floor(magnitude) : Math.ceil(magnitude);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const secondPart = String(seconds % 60).padStart(2, '0');
    const minutePart = String(minutes).padStart(2, '0');
    return `${milliseconds < 0 ? '−' : ''}${hours ? `${hours}:` : ''}${minutePart}:${secondPart}`;
  }

  if (typeof module !== 'undefined') module.exports = { IndependentTimer, formatTimer };
  if (typeof document === 'undefined') return;

  const get = id => document.getElementById(id);
  const entries = new Set();
  const form = get('timer-form');
  const mode = get('timer-mode');
  const minutes = get('timer-minutes');
  const targetTime = get('timer-target');
  const status = get('timer-status');

  function chooseFields() {
    minutes.disabled = mode.value !== 'down';
    targetTime.disabled = mode.value !== 'absolute';
    minutes.parentElement.hidden = minutes.disabled;
    targetTime.parentElement.hidden = targetTime.disabled;
  }

  function update(entry) {
    const displayed = entry.timer.value(performance.now(), Date.now());
    entry.clock.textContent = formatTimer(displayed, entry.timer.mode === 'up');
    entry.clock.classList.toggle('over', displayed < 0);
    entry.start.disabled = entry.timer.started !== null;
    entry.hold.disabled = entry.timer.started === null;
  }

  function makeButton(text, parent, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = action;
    parent.append(button);
    return button;
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (entries.size >= 12) {
      status.textContent = 'Remove a timer before adding another. The limit is 12.';
      return;
    }
    const target = mode.value === 'absolute' ? new Date(targetTime.value).getTime() :
      mode.value === 'down' ? minutes.valueAsNumber * 60000 : 0;
    if (!Number.isFinite(target) || (mode.value === 'down' && (target < 0 || target > 86400000))) {
      status.textContent = 'Enter a valid timer duration or target.';
      return;
    }
    const timer = new IndependentTimer(mode.value, target);
    const item = document.createElement('li');
    const heading = document.createElement('strong');
    const clock = document.createElement('output');
    const actions = document.createElement('div');
    actions.className = 'transport timer-actions';
    heading.textContent = get('timer-name').value.trim() || 'Timer';
    clock.setAttribute('aria-label', `${heading.textContent} time`);
    item.append(heading, clock, actions);
    const entry = { timer, clock };
    entry.start = makeButton('Start', actions, () => { timer.start(performance.now()); update(entry); });
    entry.hold = makeButton('Hold', actions, () => { timer.hold(performance.now()); update(entry); });
    if (timer.mode === 'absolute') {
      entry.start.hidden = true;
      entry.hold.hidden = true;
    } else {
      makeButton('Reset', actions, () => { timer.reset(); update(entry); });
    }
    makeButton('Remove', actions, () => { entries.delete(entry); item.remove(); });
    get('timer-list').append(item);
    entries.add(entry);
    update(entry);
    status.textContent = '';
  };

  mode.onchange = chooseFields;
  chooseFields();
  setInterval(() => entries.forEach(update), 200);
})();
