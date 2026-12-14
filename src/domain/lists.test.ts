import { describe, expect, it } from 'vitest';
import { blocks, dotted, nextItem, pullBack, shift, tidy, withDots, type Change } from './lists';

/** Text with `|` for the cursor, or two of them round a selection. */
function at(marked: string) {
  const start = marked.indexOf('|');
  const rest = marked.slice(0, start) + marked.slice(start + 1);
  const second = rest.indexOf('|');
  return second < 0
    ? { value: rest, start, end: start }
    : { value: rest.slice(0, second) + rest.slice(second + 1), start, end: second };
}
/** The text after a change, with the cursor marked the same way. */
function after(marked: string, change: (value: string, start: number, end: number) => Change | null) {
  const { value, start, end } = at(marked);
  const made = change(value, start, end);
  if (!made) return null;
  const text = value.slice(0, made.start) + made.text + value.slice(made.end);
  const [from, to] = made.select;
  return from === to
    ? `${text.slice(0, from)}|${text.slice(from)}`
    : `${text.slice(0, from)}|${text.slice(from, to)}|${text.slice(to)}`;
}
const typed = (marked: string) => after(marked, (value, start) => dotted(value, start));
const tab = (marked: string) => after(marked, (v, s, e) => shift(v, s, e, false));
const untab = (marked: string) => after(marked, (v, s, e) => shift(v, s, e, true));

describe('typing a list in a comment', () => {
  it('turns a dash and a space at the start of a line into a dot', () => {
    expect(typed('- |')).toBe('• |');
    expect(typed('Notes\n- |')).toBe('Notes\n• |');
    expect(typed('    - |')).toBe('    • |');
    // Not in the middle of a line, and not without the space.
    expect(typed('well - |')).toBeNull();
    expect(typed('-|')).toBeNull();
    expect(typed('-- |')).toBeNull();
  });

  it('starts the next item on Enter, and steps out of the list from an empty one', () => {
    expect(after('• milk|', nextItem)).toBe('• milk\n• |');
    expect(after('    • milk|', nextItem)).toBe('    • milk\n    • |');
    expect(after('• mi|lk', nextItem)).toBe('• mi\n• |lk');
    expect(after('• milk\n    • |', nextItem)).toBe('• milk\n• |');
    expect(after('• milk\n• |', nextItem)).toBe('• milk\n|');
    // An ordinary line is left alone.
    expect(after('milk|', nextItem)).toBeNull();
  });

  it('pulls an item back with Backspace before taking its dot away', () => {
    expect(after('• a\n        • |b', pullBack)).toBe('• a\n    • |b');
    expect(after('• a\n    • |b', pullBack)).toBe('• a\n• |b');
    expect(after('• a\n• |b', pullBack)).toBe('• a\n|b');
    // Only right after the dot. Elsewhere Backspace deletes as usual.
    expect(after('• a\n• b|', pullBack)).toBeNull();
    expect(after('• a\n|• b', pullBack)).toBeNull();
    expect(after('• |a|', pullBack)).toBeNull();
  });

  it('pushes an item in with Tab, no deeper than one level under the item above', () => {
    expect(tab('• a\n• b|')).toBe('• a\n    • b|');
    expect(tab('• a\n    • b|')).toBe('• a\n    • b|');
    expect(tab('• a|')).toBe('• a|');
    expect(tab('• a\n    • b\n    • |c')).toBe('• a\n    • b\n        • |c');
  });

  it('pulls an item out with Shift+Tab', () => {
    expect(untab('• a\n    • b|')).toBe('• a\n• b|');
    expect(untab('• a\n  • b|')).toBe('• a\n• b|');
  });

  it('leaves Tab alone outside a list, and Shift+Tab at the left edge, so the keyboard can move on', () => {
    expect(tab('just words|')).toBeNull();
    expect(untab('• a|')).toBeNull();
    expect(untab('words\n|more')).toBeNull();
  });

  it('moves every selected item together', () => {
    expect(tab('• a\n|• b\n• c|')).toBe('• a\n    |• b\n    • c|');
    expect(untab('• a\n|    • b\n    • c|')).toBe('• a\n|• b\n• c|');
  });

  it('drops items left empty when the comment is kept', () => {
    expect(tidy('Plan:\n• one\n• \n    • two\n• \n')).toBe('Plan:\n• one\n    • two');
    expect(tidy('  \n• ')).toBe('');
  });

  it('shows a dashed or starred list with dots when a comment is opened for editing', () => {
    expect(withDots('Plan:\n- one\n  - two\n* three\nnot - this')).toBe(
      'Plan:\n• one\n  • two\n• three\nnot - this',
    );
  });
});

describe('reading a comment into text and lists', () => {
  it('keeps ordinary text as it is', () => {
    expect(blocks('Called them.\nNo answer.')).toEqual([{ kind: 'text', text: 'Called them.\nNo answer.' }]);
    expect(blocks('')).toEqual([]);
  });

  it('reads dots, dashes and stars as one list, nested by how far in they sit', () => {
    expect(blocks('Next:\n• call\n    • before noon\n    • ask for Sam\n- email\n\nThen wait.')).toEqual([
      { kind: 'text', text: 'Next:' },
      {
        kind: 'list',
        items: [
          {
            text: 'call',
            items: [
              { text: 'before noon', items: [] },
              { text: 'ask for Sam', items: [] },
            ],
          },
          { text: 'email', items: [] },
        ],
      },
      { kind: 'text', text: 'Then wait.' },
    ]);
  });

  it('copes with two-space nesting, steps back out, and a first item that starts indented', () => {
    const list = blocks('  - a\n    - b\n      - c\n  - d\n- e')[0];
    expect(list).toEqual({
      kind: 'list',
      items: [
        { text: 'a', items: [{ text: 'b', items: [{ text: 'c', items: [] }] }] },
        { text: 'd', items: [] },
        { text: 'e', items: [] },
      ],
    });
  });

  it('does not take a dash inside a sentence, or a rule of dashes, for a list', () => {
    expect(blocks('-5 degrees\n---\nwell - maybe')).toEqual([
      { kind: 'text', text: '-5 degrees\n---\nwell - maybe' },
    ]);
  });
});
