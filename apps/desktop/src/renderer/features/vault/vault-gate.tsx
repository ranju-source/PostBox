import { useState, type FormEvent, type ReactNode } from 'react';
import { Confirm } from '@/components/confirm';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { run } from '@/lib/notify';
import { useApp } from '@/stores/app-store';
import type { VaultStatus } from '../../../shared/ipc.ts';
import { NewPassphraseForm } from './passphrase-form.tsx';

/** Shown before the workspace when saved secrets cannot be read or protected yet. */
export function VaultGate({ status }: { status: VaultStatus }) {
  const setVault = useApp((state) => state.setVault);
  const { vault } = window.postbox;
  switch (status) {
    case 'needs-setup':
      return (
        <Gate
          title="Choose how to protect secrets"
          text="This computer has no secure key store that Postbox can use. A passphrase keeps saved tokens, cookies and bodies encrypted instead."
        >
          <NewPassphraseForm onSubmit={async (passphrase) => setVault(await vault.setPassphrase(passphrase))} />
          <div className="border-t pt-4">
            <Button variant="outline" className="w-full" onClick={() => run(vault.useSessionOnly().then(setVault))}>
              Continue without saving secrets
            </Button>
            <p className="text-muted-foreground pt-2 text-xs">
              Tokens, cookies, request bodies and response bodies are then forgotten when you quit. Everything else is kept. You can set a
              passphrase later in Settings.
            </p>
          </div>
        </Gate>
      );
    case 'locked':
      return <Unlock />;
    default:
      return (
        <Gate
          title="Saved secrets cannot be read"
          text="Your system's key store did not give Postbox its key. It may be locked, or the key may be gone. Requests and history are safe."
        >
          <Button className="w-full" onClick={() => run(vault.retry().then(setVault))}>
            Try again
          </Button>
          <ResetSecrets />
        </Gate>
      );
  }
}

function Unlock() {
  const setVault = useApp((state) => state.setVault);
  const [passphrase, setPassphrase] = useState('');
  const [isWrong, setIsWrong] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    run(
      window.postbox.vault
        .unlock(passphrase)
        .then((status) => {
          setIsWrong(status === 'locked');
          setVault(status);
        })
        .finally(() => setIsBusy(false)),
    );
  };
  return (
    <Gate title="Unlock Postbox" text="Enter your passphrase to read saved secrets, cookies and responses.">
      <form onSubmit={submit} className="space-y-2.5">
        <Input
          type="password"
          autoFocus
          aria-label="Passphrase"
          placeholder="Passphrase"
          value={passphrase}
          aria-invalid={isWrong}
          onChange={(event) => setPassphrase(event.target.value)}
        />
        {isWrong && (
          <p role="alert" className="text-destructive text-xs">
            That is not the right passphrase.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={isBusy || passphrase === ''}>
          {isBusy ? 'Unlocking…' : 'Unlock'}
        </Button>
      </form>
      <ResetSecrets />
    </Gate>
  );
}

function ResetSecrets() {
  const setVault = useApp((state) => state.setVault);
  return (
    <Confirm
      title="Delete saved secrets?"
      description="This deletes saved tokens, cookies, request bodies and response bodies, so that Postbox can start with a new key. Addresses, settings and the rest of the history stay. It cannot be undone."
      action="Delete saved secrets"
      onConfirm={() => run(window.postbox.vault.reset().then(setVault))}
      trigger={
        <Button variant="ghost" className="text-muted-foreground w-full">
          Start again without the saved secrets
        </Button>
      }
    />
  );
}

function Gate({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <main className="flex h-full items-center justify-center p-6">
      <div className="bg-card w-full max-w-sm space-y-5 rounded-xl border p-7 shadow-sm">
        <div className="space-y-2">
          <Logo className="size-10" />
          <h1 className="pt-1 text-lg font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground text-[13px]">{text}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
