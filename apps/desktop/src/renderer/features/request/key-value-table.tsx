import { createKeyValue, isSecretRef, type KeyValue } from '@postbox/core';
import { Eye, EyeOff, Lock, LockOpen, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { run } from '@/lib/notify';
import { cn } from '@/lib/utils';

type TableRow = KeyValue;

interface KeyValueTableProps<Row extends TableRow> {
  label: string;
  rows: readonly Row[];
  onChange: (rows: Row[]) => void;
  /** Called with an empty row when the user starts typing in the last line. */
  createRow: (empty: KeyValue) => Row;
  isSensitiveName: (name: string) => boolean;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  suggestions?: readonly string[];
  problemOf?: (row: Row) => string | undefined;
  /** Replaces the value field, for example with a file picker. */
  renderValue?: (row: Row, change: (row: Row) => void) => ReactNode;
  renderExtra?: (row: Row, change: (row: Row) => void) => ReactNode;
  /** The rows follow the address: names are fixed and rows cannot be added or removed. */
  fixed?: boolean;
}

const cell =
  'h-8 w-full min-w-0 bg-transparent px-2.5 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted-foreground/80 focus-visible:bg-accent/50';

export function KeyValueTable<Row extends TableRow>(props: KeyValueTableProps<Row>) {
  const { label, rows, onChange, createRow, isSensitiveName, problemOf, fixed = false } = props;
  const [blank, setBlank] = useState(() => createKeyValue());
  const listId = useId();
  const visible = fixed ? rows : [...rows, createRow(blank)];

  const change = (next: Row) => {
    if (next.id === blank.id) {
      onChange([...rows, next]);
      setBlank(createKeyValue());
    } else {
      onChange(rows.map((row) => (row.id === next.id ? next : row)));
    }
  };

  return (
    <div role="table" aria-label={label} className="text-xs">
      {props.suggestions && (
        <datalist id={listId}>
          {props.suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
      <div
        role="row"
        className="text-muted-foreground grid grid-cols-[2.25rem_minmax(5rem,2fr)_minmax(7rem,3fr)_minmax(3.5rem,2fr)_4.25rem] border-b text-[11px]"
      >
        <span role="columnheader" aria-label="Enabled" />
        <span role="columnheader" className="px-2.5 py-1.5">
          Name
        </span>
        <span role="columnheader" className="px-2.5 py-1.5">
          Value
        </span>
        <span role="columnheader" className="px-2.5 py-1.5">
          Description
        </span>
        <span role="columnheader" aria-label="Actions" />
      </div>
      {visible.map((row, index) => {
        const isBlank = row.id === blank.id;
        const position = index + 1;
        const problem = row.enabled && !isBlank ? problemOf?.(row) : undefined;
        const forced = isSensitiveName(row.key);
        const isSecret = forced || row.secret === true;
        return (
          <div key={row.id} role="row" className="group border-b">
            <div
              className={cn(
                'grid grid-cols-[2.25rem_minmax(5rem,2fr)_minmax(7rem,3fr)_minmax(3.5rem,2fr)_4.25rem] items-center',
                !row.enabled && 'opacity-50',
              )}
            >
              <span role="cell" className="flex justify-center">
                {!isBlank && !fixed && (
                  <Checkbox
                    aria-label={`Send ${label} ${position}`}
                    checked={row.enabled}
                    onCheckedChange={(checked) => change({ ...row, enabled: checked === true })}
                  />
                )}
              </span>
              <span role="cell" className="border-l">
                <input
                  aria-label={`${label} ${position} name`}
                  value={row.key}
                  readOnly={fixed}
                  list={props.suggestions && listId}
                  placeholder={isBlank ? (props.keyPlaceholder ?? 'Name') : ''}
                  spellCheck={false}
                  onChange={(event) => change({ ...row, key: event.target.value })}
                  className={cell}
                />
              </span>
              <span role="cell" className="flex min-w-0 items-center border-l">
                {props.renderValue?.(row, change) ?? (
                  <ValueField
                    label={`${label} ${position} value`}
                    row={row}
                    isSecret={isSecret}
                    placeholder={isBlank ? (props.valuePlaceholder ?? 'Value') : ''}
                    onChange={(value) => change({ ...row, value })}
                  />
                )}
                {props.renderExtra?.(row, change)}
              </span>
              <span role="cell" className="border-l">
                <input
                  aria-label={`${label} ${position} description`}
                  value={row.description ?? ''}
                  placeholder={isBlank ? 'Note' : ''}
                  onChange={(event) => change({ ...row, description: event.target.value })}
                  className={cn(cell, 'font-sans')}
                />
              </span>
              <span role="cell" className="flex items-center justify-end gap-0.5 pr-1.5">
                {!isBlank && !props.renderValue?.(row, change) && (
                  <SecretToggle
                    label={`${label} ${position}`}
                    forced={forced}
                    isSecret={isSecret}
                    onToggle={() => change({ ...row, secret: !row.secret })}
                  />
                )}
                {!isBlank && !fixed && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${label} ${position}`}
                    onClick={() => onChange(rows.filter((other) => other.id !== row.id))}
                    className="text-muted-foreground hover:text-destructive opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 />
                  </Button>
                )}
              </span>
            </div>
            {problem && (
              <p role="alert" className="text-destructive bg-destructive/5 px-11.5 py-1 text-[11px]">
                {problem}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SecretToggle({
  label,
  forced,
  isSecret,
  onToggle,
}: {
  label: string;
  forced: boolean;
  isSecret: boolean;
  onToggle: () => void;
}) {
  if (forced) {
    return (
      <Hint text="Treated as a secret because of its name: encrypted when saved, hidden in the console and history.">
        <span
          className="text-primary flex size-6 items-center justify-center"
          aria-label={`${label} is secret`}
          role="img"
        >
          <Lock className="size-3" />
        </span>
      </Hint>
    );
  }
  return (
    <Hint
      text={
        isSecret
          ? 'Secret. Click to treat it as ordinary text.'
          : 'Treat as a secret: encrypted when saved, hidden in the console and history.'
      }
    >
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Treat ${label} as secret`}
        aria-pressed={isSecret}
        onClick={onToggle}
        className={cn(
          isSecret
            ? 'text-primary'
            : 'text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
        )}
      >
        {isSecret ? <Lock /> : <LockOpen />}
      </Button>
    </Hint>
  );
}

interface ValueFieldProps {
  label: string;
  row: KeyValue;
  isSecret: boolean;
  placeholder: string;
  onChange: (value: string) => void;
}

function ValueField({ label, row, isSecret, placeholder, onChange }: ValueFieldProps) {
  /** Undefined while hidden. A saved secret is fetched only when the user asks to see it. */
  const [shown, setShown] = useState<string | undefined>();
  const saved = isSecretRef(row.value) ? row.value : undefined;
  const isShown = shown !== undefined;
  const typed = typeof row.value === 'string' ? row.value : (shown ?? '');

  const toggle = async () => {
    if (isShown) setShown(undefined);
    else setShown(saved ? await window.postbox.secrets.reveal(saved.$secret) : typed);
  };

  return (
    <>
      <input
        aria-label={label}
        type={isSecret && !isShown ? 'password' : 'text'}
        autoComplete="off"
        spellCheck={false}
        value={typed}
        placeholder={saved && !isShown ? '••••••••  saved, type to replace' : placeholder}
        onChange={(event) => {
          if (isShown) setShown(event.target.value);
          onChange(event.target.value);
        }}
        className={cell}
      />
      {isSecret && row.value !== '' && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={isShown ? `Hide ${label}` : `Show ${label}`}
          onClick={() => run(toggle())}
          className="text-muted-foreground mr-1"
        >
          {isShown ? <EyeOff /> : <Eye />}
        </Button>
      )}
    </>
  );
}
