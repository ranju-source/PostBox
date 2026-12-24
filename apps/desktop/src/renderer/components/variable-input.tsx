import { findVariables, type VariableLookup } from '@postbox/core';
import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { VariableCard } from '@/components/variable-card';
import { cn } from '@/lib/utils';
import { nameBeingTyped, previewVariable, suggestVariables, useVariablesHere } from '@/lib/variables';

interface VariableInputProps extends Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> {
  value: string;
  onValueChange: (value: string) => void;
  /** Hides the text, and with it the marks and the preview. */
  masked?: boolean;
}

interface Typing {
  /** Where the name starts, just after `{{`. */
  from: number;
  to: number;
  text: string;
}

const PREVIEW_DELAY_MS = 200;
const keepFocus = (event: Event) => event.preventDefault();

/**
 * A text field that knows `{{variables}}`: it marks them, shows what they stand for, and
 * suggests names. The marks are drawn on a copy of the text that lies behind the field.
 */
export function VariableInput({ value, onValueChange, masked = false, className, ...props }: VariableInputProps) {
  const lookup = useVariablesHere();
  const input = useRef<HTMLInputElement>(null);
  const marks = useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = useState<
    { name: string; anchor: { getBoundingClientRect: () => DOMRect } } | undefined
  >();
  const [typing, setTyping] = useState<Typing | undefined>();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const align = () => {
    if (marks.current && input.current) marks.current.scrollLeft = input.current.scrollLeft;
  };
  useEffect(align);

  const hideCard = () => {
    window.clearTimeout(timer.current);
    setHovered(undefined);
  };
  const onMove = (x: number) => {
    const mark = [...(marks.current?.querySelectorAll<HTMLElement>('[data-variable]') ?? [])].find((element) => {
      const { left, right } = element.getBoundingClientRect();
      return x >= left && x <= right;
    });
    const name = mark?.dataset['variable'];
    if (name === hovered?.name) return;
    hideCard();
    if (mark && name !== undefined && !typing) {
      timer.current = window.setTimeout(() => {
        const rect = mark.getBoundingClientRect();
        setHovered({ name, anchor: { getBoundingClientRect: () => rect } });
      }, PREVIEW_DELAY_MS);
    }
  };

  const updateTyping = () => {
    const { value: text = '', selectionStart: at, selectionEnd } = input.current ?? {};
    const name = typeof at === 'number' && at === selectionEnd ? nameBeingTyped(text.slice(0, at)) : undefined;
    setTyping(name === undefined ? undefined : { from: at! - name.length, to: at!, text: name });
  };
  const accept = (name: string) => {
    if (!typing) return;
    // Replaces the rest of the old name too, when the caret is inside one.
    const rest = /^[^{}]*\}\}/.exec(value.slice(typing.to))?.[0].length ?? 0;
    const before = `${value.slice(0, typing.from)}${name}}}`;
    flushSync(() => onValueChange(before + value.slice(typing.to + rest)));
    input.current?.setSelectionRange(before.length, before.length);
    setTyping(undefined);
  };

  const list = useSuggestions(typing, lookup, accept);
  const tokens = useMemo(() => (masked ? [] : findVariables(value)), [masked, value]);

  return (
    <span className="relative flex min-w-0 flex-1">
      {tokens.length > 0 && (
        <span
          ref={marks}
          aria-hidden
          className={cn(className, 'pointer-events-none absolute inset-0 flex items-center overflow-hidden')}
        >
          <span className="whitespace-pre text-transparent">
            {tokens.map(({ name, start, end }, index) => (
              <span key={start}>
                {value.slice(tokens[index - 1]?.end ?? 0, start)}
                <mark
                  data-variable={name}
                  data-problem={previewVariable(name, lookup).problem !== undefined || undefined}
                  className="variable-mark text-transparent"
                >
                  {value.slice(start, end)}
                </mark>
              </span>
            ))}
            {value.slice(tokens.at(-1)!.end)}
          </span>
        </span>
      )}
      <input
        {...props}
        ref={input}
        type={masked ? 'password' : 'text'}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => {
          onValueChange(event.target.value);
          updateTyping();
          hideCard();
        }}
        onScroll={align}
        onSelect={(event) => {
          props.onSelect?.(event);
          if (typing) updateTyping();
        }}
        onBlur={(event) => {
          setTyping(undefined);
          props.onBlur?.(event);
        }}
        onMouseMove={(event) => onMove(event.clientX)}
        onMouseLeave={hideCard}
        onMouseDown={hideCard}
        onKeyDown={(event) => {
          if (!list.onKeyDown(event)) props.onKeyDown?.(event);
        }}
        {...(list.isOpen ? list.inputProps : {})}
        className={cn(className, 'relative min-w-0 flex-1')}
      />
      {hovered && !typing && (
        <Popover open>
          <PopoverAnchor virtualRef={{ current: hovered.anchor }} />
          <PopoverContent
            role="tooltip"
            side="bottom"
            onOpenAutoFocus={keepFocus}
            onCloseAutoFocus={keepFocus}
            className="pointer-events-none"
          >
            <VariableCard preview={previewVariable(hovered.name, lookup)} />
          </PopoverContent>
        </Popover>
      )}
      {list.isOpen && (
        <Popover open onOpenChange={(open) => !open && setTyping(undefined)}>
          <PopoverAnchor virtualRef={input} />
          <PopoverContent
            onOpenAutoFocus={keepFocus}
            onCloseAutoFocus={keepFocus}
            onInteractOutside={keepFocus}
            className="w-80 p-1"
          >
            {list.content}
          </PopoverContent>
        </Popover>
      )}
    </span>
  );
}

function useSuggestions(typing: Typing | undefined, lookup: VariableLookup, accept: (name: string) => void) {
  const id = useId();
  const [chosen, setChosen] = useState({ text: '', index: 0 });
  const names = useMemo(() => (typing ? suggestVariables(typing.text, lookup) : []), [typing, lookup]);
  const isOpen = typing !== undefined && names.length > 0;
  // Typing more starts again at the best match.
  const index = chosen.text === typing?.text ? Math.min(chosen.index, names.length - 1) : 0;
  const choose = (next: number) => setChosen({ text: typing?.text ?? '', index: (next + names.length) % names.length });

  const onKeyDown = (event: KeyboardEvent): boolean => {
    if (!isOpen) return false;
    if (event.key === 'ArrowDown') choose(index + 1);
    else if (event.key === 'ArrowUp') choose(index - 1);
    else if (event.key === 'Enter' || event.key === 'Tab') accept(names[index]!.name);
    else return false;
    event.preventDefault();
    return true;
  };

  const content = isOpen && (
    <ul id={id} role="listbox" aria-label="Variables" className="scroll-area max-h-64 overflow-y-auto">
      {names.map(({ name, detail, source }, position) => (
        <li
          key={name}
          id={`${id}-${position}`}
          role="option"
          aria-selected={position === index}
          ref={(element) => {
            if (position === index) element?.scrollIntoView({ block: 'nearest' });
          }}
          onMouseDown={(event) => {
            event.preventDefault();
            accept(name);
          }}
          className={cn('rounded-sm px-2 py-1.5 text-xs', position === index ? 'bg-accent' : 'hover:bg-accent/50')}
        >
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate font-mono">{name}</span>
            <span className="text-muted-foreground max-w-36 shrink-0 truncate text-[11px]">{source}</span>
          </span>
          <span className="text-muted-foreground block truncate text-[11px]">{detail}</span>
        </li>
      ))}
    </ul>
  );
  return {
    isOpen,
    content,
    onKeyDown,
    inputProps: {
      role: 'combobox',
      'aria-expanded': true,
      'aria-controls': id,
      'aria-activedescendant': `${id}-${index}`,
    } as const,
  };
}
