// The writing area: plain lines with bold, highlight and bullets.
// A note is stored as simple data, never as web page code:
//   [{ bullet: true, runs: [{ t: 'words', b: 1, m: 1 }] }]   b = bold, m = highlighted
const MARK = 'rgb(242, 220, 140)'; // app.css matches this colour to keep the words readable
const BLOCKS = new Set(['DIV', 'P', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3']);
const isClear = (colour) => colour === 'transparent' || colour === 'initial' || /,\s*0\)$/.test(colour);

export function read(root) {
  const lines = [];
  let line = null;
  const start = (style) => { if (!line) lines.push(line = style.li ? { bullet: true, runs: [] } : { runs: [] }); };
  const add = (t, style) => {
    if (!t) return;
    start(style);
    const last = line.runs.at(-1);
    if (last && !!last.b === style.b && !!last.m === style.m) { last.t += t; return; }
    line.runs.push({ t, ...(style.b && { b: 1 }), ...(style.m && { m: 1 }) });
  };
  (function visit(parent, outer) {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        node.data.replace(/\u200b/g, '').replace(/\u00a0/g, ' ').split('\n').forEach((part, i) => {
          if (i) { start(outer); line = null; }
          add(part, outer);
        });
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.tagName === 'BR') { start(outer); line = null; continue; }
      const style = { ...outer };
      if (node.tagName === 'B' || node.tagName === 'STRONG') style.b = true;
      const { fontWeight, backgroundColor } = node.style;
      if (fontWeight) style.b = fontWeight === 'bold' || Number(fontWeight) >= 600;
      if (backgroundColor) style.m = !isClear(backgroundColor);
      if (node.tagName === 'LI') style.li = true;
      const block = BLOCKS.has(node.tagName);
      if (block) line = null;
      visit(node, style);
      if (block) line = null;
    }
  })(root, { b: false, m: false, li: false });
  return lines;
}

export function write(root, lines) {
  root.replaceChildren();
  let list = null;
  for (const { bullet, runs } of lines) {
    const row = document.createElement(bullet ? 'li' : 'div');
    for (const { t, b, m } of runs) {
      let node = document.createTextNode(t);
      if (m) { const span = document.createElement('span'); span.style.backgroundColor = MARK; span.append(node); node = span; }
      if (b) { const bold = document.createElement('b'); bold.append(node); node = bold; }
      row.append(node);
    }
    if (!runs.length) row.append(document.createElement('br'));
    if (!bullet) { list = null; root.append(row); continue; }
    if (!list) root.append(list = document.createElement('ul'));
    list.append(row);
  }
}

export const fromPlain = (text) => text ? text.split('\n').map((t) => ({ runs: t ? [{ t }] : [] })) : [];
export const toPlain = (lines) => lines.map(({ bullet, runs }) => {
  const words = runs.map((r) => r.t).join('');
  return bullet && words ? `• ${words}` : words;
}).join('\n');

// The highlighted stretch around the caret, if any.
function marked(node) {
  let found = null;
  for (; node && node.id !== 'text'; node = node.parentNode)
    if (node.style?.backgroundColor && !isClear(node.style.backgroundColor)) found = node;
  return found;
}

// Browsers cannot switch highlighting off at the caret, so step out of the highlighted stretch.
// The invisible character gives the caret somewhere to stand. It is never saved.
function stepOut() {
  const selection = getSelection(), caret = selection.getRangeAt(0), stretch = marked(caret.startContainer);
  if (!stretch) return;
  const rest = document.createRange();
  rest.setStart(caret.startContainer, caret.startOffset);
  rest.setEndAfter(stretch);
  const after = rest.extractContents(), stand = document.createTextNode('\u200b');
  if (after.textContent) stretch.after(stand, after); else stretch.after(stand);
  selection.collapse(stand, 1);
}

export const state = {
  bold: () => document.queryCommandState('bold'),
  highlight: () => String(document.queryCommandValue('backColor')).replace(/\s/g, '').includes('242,220,140'),
  bullets: () => document.queryCommandState('insertUnorderedList'),
};
export const apply = {
  bold: () => document.execCommand('bold'),
  highlight: () => {
    const on = state.highlight(), selection = getSelection();
    if (on && selection.isCollapsed && marked(selection.anchorNode)) stepOut();
    else document.execCommand('hiliteColor', false, on ? 'transparent' : MARK);
  },
  bullets: () => document.execCommand('insertUnorderedList'),
};

// Anything pasted comes in as plain words.
export function keepSimple(area) {
  area.addEventListener('paste', (e) => {
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'));
  });
  area.addEventListener('drop', (e) => e.preventDefault());
  area.addEventListener('beforeinput', (e) => {
    if (/^format(?!Bold$)/.test(e.inputType) && !/BackColor|Remove/.test(e.inputType)) e.preventDefault();
  });
}
