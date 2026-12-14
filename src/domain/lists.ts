/**
 * Dotted lists in comments.
 *
 * A comment is plain text. A line that starts with a dot is a list item, and the spaces before the dot say
 * how deep it sits. This module holds what typing does to that text (a dash and a space becomes a dot, Tab
 * and Backspace move an item in and out, Enter starts the next item) and how the text is read back into
 * lists for showing. It knows nothing about the page: each function takes the text and the cursor, and
 * answers with the change to make.
 */

/** What a list item starts with, in a comment being typed. */
export const DOT = '• ';
/** One level of depth. */
const STEP = '    ';
/** The deepest an item can be pushed. */
const DEEPEST = STEP.length * 4;
const ITEM = /^( *)• /;

/** A replacement to make in the text, and where the cursor should be afterwards. */
export interface Change {
  start: number;
  end: number;
  text: string;
  select: [number, number];
}

function lineAt(value: string, position: number) {
  const start = value.lastIndexOf('\n', position - 1) + 1;
  const stop = value.indexOf('\n', position);
  const end = stop < 0 ? value.length : stop;
  return { start, end, text: value.slice(start, end) };
}

/** Lists written with a dash or a star, by an agent or pasted in, shown with dots for editing. */
export function withDots(text: string): string {
  return text.replace(
    /^([ \t]*)[-*]([ \t]+)/gm,
    (_, indent: string) => `${indent.replace(/\t/g, STEP)}${DOT}`,
  );
}

/** A comment ready to keep: items left empty are dropped, and so is space at either end. */
export function tidy(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^ *• *$/.test(line))
    .join('\n')
    .trim();
}

/** Just after typing: a dash and a space at the start of a line turn into a dot. */
export function dotted(value: string, caret: number): Change | null {
  const line = lineAt(value, caret);
  const match = /^( *)- $/.exec(value.slice(line.start, caret));
  if (!match) return null;
  const at = line.start + match[1]!.length;
  return { start: at, end: caret, text: DOT, select: [caret, caret] };
}

/**
 * Backspace with the cursor right after a dot: the item is pulled back one level, and at the left edge the
 * dot itself goes, leaving an ordinary line. Anywhere else Backspace does what it always does.
 */
export function pullBack(value: string, start: number, end: number): Change | null {
  if (start !== end) return null;
  const line = lineAt(value, start);
  const match = ITEM.exec(line.text);
  if (!match) return null;
  const indent = match[1]!.length;
  if (start !== line.start + indent + DOT.length) return null;
  const cut = indent ? Math.min(STEP.length, indent) : DOT.length;
  return { start: line.start, end: line.start + cut, text: '', select: [start - cut, start - cut] };
}

/** Enter in a list item: the next item at the same depth. From an empty item it steps back out instead. */
export function nextItem(value: string, start: number, end: number): Change | null {
  const line = lineAt(value, start);
  const match = ITEM.exec(line.text);
  if (!match || start < line.start + match[0].length) return null;
  if (start === end && line.text.length === match[0].length) return pullBack(value, start, end);
  const text = `\n${match[1]}${DOT}`;
  return { start, end, text, select: [start + text.length, start + text.length] };
}

/**
 * Tab pushes the list items under the cursor one level in, Shift+Tab pulls them one level out. An item
 * goes no deeper than one level under the item above it. Answers null when the key should do what it
 * normally does, which is to move on to the next field: outside a list, or pulling out at the left edge.
 */
export function shift(value: string, start: number, end: number, out: boolean): Change | null {
  const first = lineAt(value, start);
  const last = lineAt(value, end > start && value[end - 1] === '\n' ? end - 1 : end);
  const lines = value.slice(first.start, last.end).split('\n');
  const depth = (line: string | undefined) =>
    line === undefined ? null : (ITEM.exec(line)?.[1]!.length ?? null);
  const depths = lines.map(depth);
  if (depths.every((d) => d === null)) return null;
  if (out && depths.every((d) => !d)) return null;

  let above = first.start ? depth(lineAt(value, first.start - 1).text) : null;
  const moved = lines.map((line, index) => {
    const here = depths[index]!;
    const before = above;
    above = depths[index] ?? null;
    if (depths[index] === null) return line;
    if (out) return line.slice(Math.min(STEP.length, here));
    return before !== null && here <= before && here < DEEPEST ? STEP + line : line;
  });
  const text = moved.join('\n');
  const head = moved[0]!.length - lines[0]!.length;
  const all = text.length - (last.end - first.start);
  const from = Math.max(first.start, start + head);
  return {
    start: first.start,
    end: last.end,
    text,
    select: [from, start === end ? from : Math.max(from, end + all)],
  };
}

/** A piece of a comment as shown: a run of ordinary text, or a list. */
export type Block = { kind: 'text'; text: string } | { kind: 'list'; items: Item[] };
export interface Item {
  text: string;
  items: Item[];
}

const LISTED = /^([ \t]*)[-*•][ \t]+(.*)$/;

/**
 * Reads a comment into text and lists for showing. A line that starts with a dot, a dash or a star and a
 * space is an item, so lists typed here and lists an agent wrote the usual way both show as lists. An
 * item indented further than the one above it sits inside that one.
 */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  let levels: { indent: number; items: Item[] }[] = [];
  let lines: string[] | null = null;
  const closeText = () => {
    const kept = lines?.join('\n').replace(/^\n+|\s+$/g, '');
    if (kept) out.push({ kind: 'text', text: kept });
    lines = null;
  };
  for (const line of text.split('\n')) {
    const match = LISTED.exec(line);
    if (!match) {
      levels = [];
      (lines ??= []).push(line);
      continue;
    }
    closeText();
    const indent = match[1]!.replace(/\t/g, STEP).length;
    if (!levels.length) {
      const items: Item[] = [];
      out.push({ kind: 'list', items });
      levels = [{ indent, items }];
    }
    while (levels.length > 1 && indent < levels.at(-1)!.indent) levels.pop();
    const level = levels.at(-1)!;
    const parent = level.items.at(-1);
    const item: Item = { text: match[2]!.trimEnd(), items: [] };
    if (indent > level.indent && parent) {
      parent.items.push(item);
      levels.push({ indent, items: parent.items });
    } else {
      level.items.push(item);
    }
  }
  closeText();
  return out;
}
