import { isSecretRef, type SecretValue } from '@postbox/core';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { VariableInput } from '@/components/variable-input';
import { run } from '@/lib/notify';

export const cell =
  'h-8 w-full min-w-0 bg-transparent px-2.5 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted-foreground/80 focus-visible:bg-accent/50';

interface ValueFieldProps {
  label: string;
  /** Null when no value was entered. */
  value: SecretValue | null;
  isSecret: boolean;
  placeholder: string;
  onChange: (value: string) => void;
}

/** A value that can be secret. A saved secret is fetched only when the user asks to see it. */
export function ValueField({ label, value, isSecret, placeholder, onChange }: ValueFieldProps) {
  /** Undefined while hidden. */
  const [shown, setShown] = useState<string | undefined>();
  const saved = isSecretRef(value) ? value : undefined;
  const isShown = shown !== undefined;
  const typed = typeof value === 'string' ? value : ((saved && shown) ?? '');

  const toggle = async () => {
    if (isShown) setShown(undefined);
    else setShown(saved ? await window.postbox.secrets.reveal(saved.$secret) : typed);
  };

  return (
    <>
      <VariableInput
        aria-label={label}
        masked={isSecret && !isShown}
        value={typed}
        placeholder={saved && !isShown ? '••••••••  saved, type to replace' : placeholder}
        onValueChange={(next) => {
          if (isShown) setShown(next);
          onChange(next);
        }}
        className={cell}
      />
      {isSecret && value !== '' && value !== null && (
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
