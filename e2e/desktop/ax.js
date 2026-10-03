#!/usr/bin/env osascript -l JavaScript
// Minimal accessibility driver for the desktop (macOS WKWebView) app.
//
// Uses AX actions and values only: it never moves the mouse or sends
// keystrokes, so it is safe to run while someone else uses the machine.
// WKWebView content is not part of `entireContents()`, so the tree is walked.
//
//   osascript -l JavaScript ax.js <process> texts
//   osascript -l JavaScript ax.js <process> press <label> [nth]
//   osascript -l JavaScript ax.js <process> set <field label> <value>
//   osascript -l JavaScript ax.js <process> focus <nth text field>
//   osascript -l JavaScript ax.js <process> pressafter <text>

function run(argv) {
  const [proc, action, ...rest] = argv;
  const win = Application('System Events').processes.byName(proc).windows[0];

  const safe = (f) => {
    try {
      const v = f();
      return v === null || v === undefined ? '' : String(v);
    } catch (e) {
      return '';
    }
  };
  const nodes = [];
  (function walk(el, depth) {
    if (depth > 30) return;
    let kids = [];
    try {
      kids = el.uiElements();
    } catch (e) {
      return;
    }
    for (const k of kids) {
      nodes.push({
        el: k,
        role: safe(() => k.role()),
        name: safe(() => k.name()),
        desc: safe(() => k.description()),
        value: safe(() => k.value()),
      });
      walk(k, depth + 1);
    }
  })(win, 0);

  if (action === 'texts') {
    return nodes
      .filter(
        (n) =>
          n.role === 'AXStaticText' ||
          n.role === 'AXButton' ||
          n.role === 'AXTextField'
      )
      .map(
        (n) =>
          `${n.role}: ${n.name || n.desc} ${n.role === 'AXStaticText' ? '' : '= ' + n.value}`
      )
      .join('\n');
  }

  if (action === 'press') {
    const [label, nthStr] = rest;
    const pressable = [
      'AXButton',
      'AXLink',
      'AXRadioButton',
      'AXCheckBox',
      'AXMenuItem',
      'AXSwitch',
    ];
    const hits = nodes.filter(
      (n) =>
        pressable.includes(n.role) &&
        (n.name === label ||
          n.desc === label ||
          (label && n.name.startsWith(label + ' ')))
    );
    const hit = hits[Number(nthStr || 0)];
    if (!hit) return `NOTFOUND ${label}`;
    hit.el.actions.byName('AXPress').perform();
    return `PRESSED ${hit.role} ${label}`;
  }

  if (action === 'focus') {
    // Focus the nth text field (for typing with key events afterwards).
    const fields = nodes.filter(
      (n) => n.role === 'AXTextField' || n.role === 'AXTextArea'
    );
    const hit = fields[Number(rest[0])];
    if (!hit) return `NOTFOUND field #${rest[0]} (have ${fields.length})`;
    hit.el.attributes.byName('AXFocused').value = true;
    return `FOCUSED #${rest[0]}`;
  }

  if (action === 'pressafter') {
    // Press the first button that follows the node labelled <text> (row actions).
    const i = nodes.findIndex((n) => n.name === rest[0] || n.value === rest[0]);
    const controls = ['AXButton', 'AXCheckBox', 'AXSwitch', 'AXRadioButton'];
    const hit =
      i < 0 ? null : nodes.slice(i + 1).find((n) => controls.includes(n.role));
    if (!hit) return `NOTFOUND after ${rest[0]}`;
    hit.el.actions.byName('AXPress').perform();
    return `PRESSED after ${rest[0]}`;
  }

  if (action === 'set') {
    const [label, value] = rest;
    const hit = nodes.find(
      (n) =>
        (n.role === 'AXTextField' || n.role === 'AXTextArea') &&
        (n.name === label || n.desc === label)
    );
    if (!hit) return `NOTFOUND field ${label}`;
    hit.el.attributes.byName('AXFocused').value = true;
    hit.el.attributes.byName('AXValue').value = value;
    return `SET ${label}`;
  }

  return `unknown action ${action}`;
}
