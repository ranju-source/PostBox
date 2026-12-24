import { useState } from 'react';
import { Input } from '@/components/ui/input';

interface NumberFieldProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** Applies a value while it is valid, and goes back to the last valid one on blur. */
export function NumberField({ id, value, min, max, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | undefined>();
  const text = draft ?? String(value);
  const isValid = (candidate: string) =>
    /^\d+$/.test(candidate) && Number(candidate) >= min && Number(candidate) <= max;
  return (
    <Input
      id={id}
      inputMode="numeric"
      value={text}
      aria-invalid={!isValid(text)}
      onChange={(event) => {
        setDraft(event.target.value);
        if (isValid(event.target.value)) onChange(Number(event.target.value));
      }}
      onBlur={() => setDraft(undefined)}
      className="h-8 w-28 text-right tabular-nums"
    />
  );
}
