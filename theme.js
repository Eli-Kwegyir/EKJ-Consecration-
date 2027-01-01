// Light or dark, and the app's colour. Runs before the page is drawn, so the right look shows at once.
(() => {
  const THEME = 'consecration.theme', COLOUR = 'consecration.colour';
  // name: [header and buttons, small letters on it, pale fill in light, buttons in dark]
  const COLOURS = {
    Plum: ['#4a2740', '#e3d3de', '#f1ecef', '#e3cfdc'],
    Blue: ['#1f3a5f', '#cfdbea', '#ebeff4', '#c9d8ea'],
    Green: ['#24483a', '#cfe0d7', '#ebf1ee', '#c8dfd2'],
    Wine: ['#6b2233', '#ecd2d8', '#f5ecee', '#eccdd3'],
    Teal: ['#17505a', '#cbe0e3', '#e9f1f2', '#c2dfe3'],
    Charcoal: ['#33363b', '#dadcdf', '#eeeff0', '#dcdee1'],
  };
  const root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
  const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const keep = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  let theme = recall(THEME), colour = recall(COLOUR);
  if (!COLOURS[colour] && !/^#[0-9a-f]{6}$/i.test(colour ?? '')) colour = 'Plum';

  const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (rgb, with_, amount) => '#' + rgb.map((v) => Math.round(v + (with_ - v) * amount).toString(16).padStart(2, '0')).join('');
  const light = (rgb) => rgb.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  // Any colour you choose is darkened only as far as white words on it need.
  function own(hex) {
    let rgb = parts(hex);
    while (1.05 / (light(rgb) + 0.05) < 7) rgb = rgb.map((v) => Math.floor(v * 0.95));
    return [mix(rgb, 255, 0), mix(rgb, 255, 0.82), mix(rgb, 255, 0.91), mix(rgb, 255, 0.78)];
  }

  function apply() {
    const dark = theme ? theme === 'dark' : system.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    const [band, soft, field, tint] = COLOURS[colour] ?? own(colour);
    root.style.setProperty('--band', band);
    root.style.setProperty('--band-soft', soft);
    root.style.setProperty('--pale', field);
    root.style.setProperty('--tint', tint);
    document.querySelector('meta[name=theme-color]').content = band;
    document.getElementById('theme')?.setAttribute('aria-label', dark ? 'Switch to light' : 'Switch to dark');
    for (const button of document.querySelectorAll('#colours button')) button.setAttribute('aria-pressed', button.dataset.colour === colour);
    const any = document.getElementById('any');
    if (any) {
      const mine = !COLOURS[colour];
      any.parentElement.classList.toggle('chosen', mine);
      if (mine) any.parentElement.style.setProperty('--swatch', band);
    }
  }
  apply();
  system.addEventListener('change', apply);

  function choose(value, settled) {
    colour = value;
    keep(COLOUR, colour);
    apply();
    // iOS remembers the old colour of the piece under the clock, so give it a new one.
    const edge = document.getElementById('edge-top');
    if (settled) edge.replaceWith(edge.cloneNode());
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('theme').addEventListener('click', () => {
      theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      keep(THEME, theme);
      apply();
    });
    const any = document.getElementById('any');
    for (const [name, [band]] of Object.entries(COLOURS)) {
      const button = document.createElement('button'), swatch = document.createElement('span');
      button.type = 'button';
      button.dataset.colour = name;
      button.style.setProperty('--swatch', band);
      swatch.className = 'swatch';
      button.append(swatch, name);
      button.addEventListener('click', () => choose(name, true));
      any.parentElement.before(button);
    }
    any.value = COLOURS[colour]?.[0] ?? colour;
    any.addEventListener('input', () => choose(any.value, false));
    any.addEventListener('change', () => { choose(any.value, true); any.blur(); });
    apply();
  });
})();
