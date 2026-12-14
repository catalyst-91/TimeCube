'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const messages = Object.create(null);
  const audience = byId('message-audience');
  const input = byId('stage-message');
  const status = byId('message-status');

  function send(value) {
    const cleaned = value.trim().slice(0, 160);
    const target = audience.value;
    if (cleaned) messages[target] = cleaned;
    else delete messages[target];
    input.value = cleaned;
    status.textContent = cleaned ? `Message set for ${audience.selectedOptions[0].text}` :
      `Message cleared for ${audience.selectedOptions[0].text}`;
  }

  audience.onchange = () => { input.value = messages[audience.value] || ''; };
  byId('message-form').onsubmit = event => {
    event.preventDefault();
    send(input.value);
  };
  byId('clear-message').onclick = () => send('');
  byId('standby-call').onclick = () => send('Stand by');
  byId('stage-call').onclick = () => send('Please come to stage');
  window.timeCubeMessages = () => ({ ...messages });
})();
