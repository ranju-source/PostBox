import { createVariable, isSecretRef, variableNameProblem, type SecretValue, type Variable } from '@postbox/core';
import { Lock, LockOpen, RotateCcw, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cell, ValueField } from '@/components/value-field';
import { run } from '@/lib/notify';
import { cn } from '@/lib/utils';

interface VariableTableProps {
  variables: readonly Variable[];
  onChange: (variables: Variable[]) => void;
}

const COLUMNS = 'grid grid-cols-[2.25rem_minmax(6rem,2fr)_minmax(7rem,3fr)_minmax(7rem,3fr)_4.25rem]';

export function VariableTable({ variables, onChange }: VariableTableProps) {
  const [blank, setBlank] = useState(() => createVariable());
  const change = (next: Variable) => {
    if (next.id === blank.id) {
      onChange([...variables, next]);
      setBlank(createVariable());
    } else onChange(variables.map((variable) => (variable.id === next.id ? next : variable)));
  };
  const setSecret = async (variable: Variable, isSecret: boolean) => {
    // What was saved as a secret has to be read back before it can be shown and saved as plain text.
    const plain = (value: SecretValue | null) =>
      isSecretRef(value) && !isSecret ? window.postbox.secrets.reveal(value.$secret) : value;
    const [initial, current] = await Promise.all([plain(variable.initial), plain(variable.current)]);
    change({ ...variable, isSecret, initial, current });
  };

  return (
    <div className="scroll-area min-h-0 flex-1 overflow-y-auto border-t text-xs">
      <div role="table" aria-label="Variables">
        <div role="row" className={cn(COLUMNS, 'text-muted-foreground border-b text-[11px]')}>
          <span role="columnheader" aria-label="Enabled" />
          {['Name', 'Initial value', 'Current value'].map((name) => (
            <span key={name} role="columnheader" className="px-2.5 py-1.5">
              {name}
            </span>
          ))}
          <span role="columnheader" aria-label="Actions" />
        </div>
        {[...variables, blank].map((variable, index) => {
          const isBlank = variable.id === blank.id;
          const label = `Variable ${index + 1}`;
          const problem = isBlank || !variable.enabled ? undefined : problemOf(variable, variables, index);
          return (
            <div key={variable.id} role="row" className="group border-b">
              <div className={cn(COLUMNS, 'items-center', !variable.enabled && 'opacity-50')}>
                <span role="cell" className="flex justify-center">
                  {!isBlank && (
                    <Checkbox
                      aria-label={`Use ${label}`}
                      checked={variable.enabled}
                      onCheckedChange={(checked) => change({ ...variable, enabled: checked === true })}
                    />
                  )}
                </span>
                <span role="cell" className="border-l">
                  <input
                    aria-label={`${label} name`}
                    value={variable.key}
                    maxLength={1000}
                    spellCheck={false}
                    placeholder={isBlank ? 'Add a variable' : 'Name'}
                    onChange={(event) => change({ ...variable, key: event.target.value })}
                    className={cell}
                  />
                </span>
                <VariableValue
                  label={`${label} initial value`}
                  value={variable.initial}
                  isSecret={variable.isSecret}
                  placeholder={isBlank ? '' : 'Not set'}
                  onChange={(initial) => change({ ...variable, initial })}
                  clear={{ hint: 'Clear the initial value', icon: <X /> }}
                />
                <VariableValue
                  label={`${label} current value`}
                  value={variable.current}
                  isSecret={variable.isSecret}
                  placeholder={isBlank ? '' : variable.initial === null ? 'Not set' : 'Same as initial'}
                  onChange={(current) => change({ ...variable, current })}
                  clear={{ hint: 'Reset to the initial value', icon: <RotateCcw /> }}
                />
                <span role="cell" className="flex items-center justify-end gap-0.5 pr-1.5">
                  {!isBlank && (
                    <>
                      <Hint
                        text={
                          variable.isSecret
                            ? 'Secret. Click to treat it as ordinary text.'
                            : 'Treat as a secret: encrypted when saved, hidden in the app, the console and history.'
                        }
                      >
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Treat ${label} as secret`}
                          aria-pressed={variable.isSecret}
                          onClick={() => run(setSecret(variable, !variable.isSecret))}
                          className={variable.isSecret ? 'text-primary' : 'text-muted-foreground'}
                        >
                          {variable.isSecret ? <Lock /> : <LockOpen />}
                        </Button>
                      </Hint>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${label}`}
                        onClick={() => onChange(variables.filter(({ id }) => id !== variable.id))}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </span>
              </div>
              {problem && (
                <p role="alert" className="text-tone-amber bg-tone-amber/5 px-11.5 py-1 text-[11px]">
                  {problem}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function problemOf({ key }: Variable, variables: readonly Variable[], index: number): string | undefined {
  const isReplaced = variables.slice(index + 1).some((later) => later.enabled && later.key === key);
  return variableNameProblem(key) ?? (isReplaced ? 'Not used, because a later variable has the same name.' : undefined);
}

interface VariableValueProps {
  label: string;
  value: SecretValue | null;
  isSecret: boolean;
  placeholder: string;
  onChange: (value: string | null) => void;
  clear: { hint: string; icon: ReactNode };
}

function VariableValue({ label, value, isSecret, placeholder, onChange, clear }: VariableValueProps) {
  return (
    <span role="cell" className="flex min-w-0 items-center border-l">
      <ValueField
        label={label}
        value={value}
        isSecret={isSecret}
        placeholder={value === '' ? 'Empty text' : placeholder}
        onChange={onChange}
      />
      {value !== null && (
        <Hint text={clear.hint}>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`${clear.hint} of ${label.replace(/ (initial|current) value$/, '')}`}
            onClick={() => onChange(null)}
            className="text-muted-foreground mr-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          >
            {clear.icon}
          </Button>
        </Hint>
      )}
    </span>
  );
}
