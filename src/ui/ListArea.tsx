/**
 * A text box for comments that knows about dotted lists. It is an ordinary text box holding ordinary text:
 * a dash and a space at the start of a line becomes a dot, Enter starts the next item, Tab and Shift+Tab
 * move an item in and out, and Backspace right after a dot pulls the item back before the dot goes.
 * The rules themselves are in domain/lists.ts.
 */
import { useEffect, useRef, type ComponentProps, type Ref } from 'react';
import { dotted, nextItem, pullBack, shift, type Change } from '../domain/lists';

type Props = Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'ref'> & {
  value: string;
  onChange: (value: string) => void;
  ref?: Ref<HTMLTextAreaElement>;
};

/** Makes a change the way typing would, so undo steps back through it like any other edit. */
function make(el: HTMLTextAreaElement, change: Change): void {
  if (change.start !== change.end || change.text) {
    el.setSelectionRange(change.start, change.end);
    const done = change.text
      ? document.execCommand('insertText', false, change.text)
      : document.execCommand('delete');
    if (!done) {
      el.setRangeText(change.text, change.start, change.end, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  el.setSelectionRange(...change.select);
}

export function ListArea({ value, onChange, ref, ...rest }: Props) {
  const own = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = own.current;
    if (!el) return;
    // Enter and Backspace are caught before they happen, on phones as well as keyboards.
    const before = (event: InputEvent) => {
      if (event.isComposing) return;
      const { value: text, selectionStart: start, selectionEnd: end } = el;
      const change =
        event.inputType === 'deleteContentBackward'
          ? pullBack(text, start, end)
          : event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph'
            ? nextItem(text, start, end)
            : null;
      if (!change) return;
      event.preventDefault();
      make(el, change);
    };
    // The dash is looked for after it is typed, so it works however the keyboard put it there.
    const after = (event: Event) => {
      const input = event as InputEvent;
      if (input.isComposing || !input.inputType?.startsWith('insert')) return;
      const change = dotted(el.value, el.selectionStart);
      if (change) make(el, change);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const change = shift(el.value, el.selectionStart, el.selectionEnd, event.shiftKey);
      // Outside a list Tab is left alone, so it still moves on to the next field.
      if (!change) return;
      event.preventDefault();
      make(el, change);
    };
    el.addEventListener('beforeinput', before);
    el.addEventListener('input', after);
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('beforeinput', before);
      el.removeEventListener('input', after);
      el.removeEventListener('keydown', key);
    };
  }, []);

  return (
    <textarea
      ref={(el) => {
        own.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      {...rest}
    />
  );
}
