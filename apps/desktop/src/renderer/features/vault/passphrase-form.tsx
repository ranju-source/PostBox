import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { notifyError } from '@/lib/notify';

const MIN_LENGTH = 8;

export function NewPassphraseForm({ onSubmit }: { onSubmit: (passphrase: string) => Promise<void> }) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (first.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
    if (first !== second) return setError('The two passphrases are different.');
    setIsBusy(true);
    onSubmit(first)
      .catch(notifyError)
      .finally(() => setIsBusy(false));
  };
  return (
    <form onSubmit={submit} className="space-y-2.5">
      <Input
        type="password"
        aria-label="New passphrase"
        placeholder="New passphrase"
        value={first}
        onChange={(e) => setFirst(e.target.value)}
      />
      <Input
        type="password"
        aria-label="Repeat passphrase"
        placeholder="Repeat passphrase"
        value={second}
        onChange={(e) => setSecond(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={isBusy}>
        {isBusy ? 'Setting up…' : 'Protect secrets with this passphrase'}
      </Button>
      <p className="text-muted-foreground text-xs">
        Postbox cannot recover it. If you forget it, saved secrets have to be entered again.
      </p>
    </form>
  );
}
