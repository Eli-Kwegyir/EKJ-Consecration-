// The writing area: plain lines with bold, italic, underline, highlight and bullets.
// A note is stored as simple data, never as web page code:
//   [{ bullet: true, runs: [{ t: 'words', b: 1, m: 1 }] }]
//   b = bold, i = italic, u = underlined, m = highlight colour, 1 to 5
// Yellow, green, blue, pink, orange. app.css matches these to keep the words readable.
const MARKS = ['', 'rgb(242, 220, 140)', 'rgb(191, 224, 180)', 'rgb(181, 214, 239)', 'rgb(243, 192, 207)', 'rgb(245, 201, 154)'];
const tight = (colour) => String(colour).replace(/\s/g, '');
const markOf = (colour) => Math.max(0, MARKS.findIndex((m) => m && tight(m) === tight(colour)));
const BLOCKS = new Set(['DIV', 'P', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3']);
const LOOKS = ['b', 'i', 'u', 'm'];
const TAGS = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u' };
const isClear = (colour) => colour === 'transparent' || colour === 'initial' || /,\s*0\)$/.test(colour);

export function read(root) {
  const lines = [];
  let line = null;
  const start = (style) => { if (!line) lines.push(line = style.li ? { bullet: true, runs: [] } : { runs: [] }); };
  const add = (t, style) => {
    if (!t) return;
    start(style);
    const last = line.runs.at(-1);
    if (last && LOOKS.every((k) => (last[k] ?? 0) === (style[k] ?? 0))) { last.t += t; return; }
    const run = { t };
    for (const k of LOOKS) if (style[k]) run[k] = style[k];
    line.runs.push(run);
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
      if (TAGS[node.tagName]) style[TAGS[node.tagName]] = 1;
      const { fontWeight, fontStyle, backgroundColor } = node.style;
      const decoration = node.style.textDecorationLine || node.style.textDecoration;
      if (fontWeight) style.b = Number(fontWeight === 'bold' || Number(fontWeight) >= 600);
      if (fontStyle) style.i = Number(fontStyle !== 'normal');
      if (decoration?.includes('underline')) style.u = 1;
      if (backgroundColor) style.m = isClear(backgroundColor) ? 0 : markOf(backgroundColor) || 1;
      if (node.tagName === 'LI') style.li = true;
      const block = BLOCKS.has(node.tagName);
      if (block) line = null;
      visit(node, style);
      if (block) line = null;
    }
  })(root, {});
  return lines;
}

export function write(root, lines) {
  root.replaceChildren();
  let list = null;
  for (const { bullet, runs } of lines) {
    const row = document.createElement(bullet ? 'li' : 'div');
    for (const { t, b, i, u, m } of runs) {
      let node = document.createTextNode(t);
      if (m) { const span = document.createElement('span'); span.style.backgroundColor = MARKS[m] ?? MARKS[1]; span.append(node); node = span; }
      for (const [on, tag] of [[u, 'u'], [i, 'i'], [b, 'b']])
        if (on) { const wrap = document.createElement(tag); wrap.append(node); node = wrap; }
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
  const kept = ['bold', 'italic', 'underline'].filter((look) => document.queryCommandState(look));
  const rest = document.createRange();
  rest.setStart(caret.startContainer, caret.startOffset);
  rest.setEndAfter(stretch);
  const after = rest.extractContents(), stand = document.createTextNode('\u200b');
  if (after.textContent) stretch.after(stand, after); else stretch.after(stand);
  selection.collapse(stand, 1);
  for (const look of kept) if (!document.queryCommandState(look)) document.execCommand(look);
}

export const state = {
  bold: () => document.queryCommandState('bold'),
  italic: () => document.queryCommandState('italic'),
  underline: () => document.queryCommandState('underline'),
  highlight: () => markOf(document.queryCommandValue('backColor')), // which colour, or 0
  bullets: () => document.queryCommandState('insertUnorderedList'),
};
export const apply = {
  bold: () => document.execCommand('bold'),
  italic: () => document.execCommand('italic'),
  underline: () => document.execCommand('underline'),
  highlight: (mark) => {
    const selection = getSelection();
    if (!mark && selection.isCollapsed && marked(selection.anchorNode)) stepOut();
    else document.execCommand('hiliteColor', false, MARKS[mark] || 'transparent');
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
    if (/^format(?!(Bold|Italic|Underline)$)/.test(e.inputType) && !/BackColor|Remove/.test(e.inputType)) e.preventDefault();
  });
}
