// Runs before the page is drawn, so the right theme shows from the first moment.
(() => {
  const KEY = 'consecration.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let chosen = null;
  try { chosen = localStorage.getItem(KEY); } catch {}
  const current = () => chosen || (system.matches ? 'dark' : 'light');
  function apply() {
    const theme = current();
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#3a2034' : '#4a2740';
    const button = document.getElementById('theme');
    if (button) button.setAttribute('aria-label', theme === 'dark' ? 'Switch to light' : 'Switch to dark');
  }
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.getElementById('theme').addEventListener('click', () => {
      chosen = current() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, chosen); } catch {}
      apply();
    });
  });
})();
