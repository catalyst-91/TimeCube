'use strict';

for (const status of ['needed', 'received', 'tested']) {
  const input = document.getElementById(`media-${status}-color`);
  const key = `timecube-media-${status}`;
  try {
    const saved = localStorage.getItem(key);
    if (/^#[a-f0-9]{6}$/i.test(saved ?? '')) input.value = saved;
  } catch {
    // The current browser session can still use the selected colour.
  }
  function apply() {
    document.documentElement.style.setProperty(`--media-${status}`, input.value);
  }
  apply();
  input.oninput = () => {
    apply();
    try { localStorage.setItem(key, input.value); } catch {
      document.getElementById('status').textContent = 'Colour applied for this session';
    }
  };
}
