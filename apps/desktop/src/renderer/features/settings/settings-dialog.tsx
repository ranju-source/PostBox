import type { AppSettings } from '@postbox/core';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { NumberField } from '@/components/number-field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Option } from '@/features/request/request-options';
import { NewPassphraseForm } from '@/features/vault/passphrase-form';
import { useApp } from '@/stores/app-store';
import { useHistory } from '@/stores/history-store';
import { saveAllDrafts } from '@/stores/tabs-store';

export function SettingsDialog() {
  const { dialog, openDialog, settings, updateSettings, info } = useApp();
  return (
    <Dialog open={dialog === 'settings'} onOpenChange={(open) => openDialog(open ? 'settings' : null)}>
      <DialogContent className="scroll-area max-h-[85vh] gap-5 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription className="sr-only">Appearance, history and how secrets are protected</DialogDescription>
        </DialogHeader>
        <Section title="Appearance">
          <Option title="Theme">
            {(id) => (
              <Choice
                id={id}
                value={settings.theme}
                options={{ system: 'Same as the system', light: 'Light', dark: 'Dark' }}
                onChange={(theme) => updateSettings({ theme })}
              />
            )}
          </Option>
          <Option title="Response position">
            {(id) => (
              <Choice
                id={id}
                value={settings.layout}
                options={{ below: 'Below the request', beside: 'Beside the request' }}
                onChange={(layout: AppSettings['layout']) => updateSettings({ layout })}
              />
            )}
          </Option>
        </Section>
        <Section title="History">
          <Option title="Requests to keep" note="From 10 to 50,000. The oldest are deleted first.">
            {(id) => (
              <NumberField
                id={id}
                value={settings.historyLimit}
                min={10}
                max={50_000}
                onChange={(historyLimit) => updateSettings({ historyLimit })}
              />
            )}
          </Option>
          <Option title="Save response bodies" note="Up to 1 MB each, encrypted.">
            {(id) => (
              <Switch
                id={id}
                checked={settings.saveResponseBodies}
                onCheckedChange={(saveResponseBodies) => updateSettings({ saveResponseBodies })}
              />
            )}
          </Option>
        </Section>
        <Section title="Secrets">
          <SecretProtection />
        </Section>
        {info && (
          <Section title="About">
            <dl className="selectable grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 py-2.5 text-xs">
              <dt className="text-muted-foreground">Postbox</dt>
              <dd>{info.version}</dd>
              <dt className="text-muted-foreground">Electron</dt>
              <dd>{info.electron}</dd>
              <dt className="text-muted-foreground">SQLite</dt>
              <dd>{info.sqlite}</dd>
              <dt className="text-muted-foreground">Data folder</dt>
              <dd className="break-all">{info.dataFolder}</dd>
            </dl>
          </Section>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SecretProtection() {
  const { vault, setVault } = useApp();
  const [isSettingUp, setIsSettingUp] = useState(false);
  if (vault !== 'session') {
    return (
      <p className="text-muted-foreground py-2.5 text-xs">
        {vault === 'passphrase'
          ? 'Encrypted with a key that your passphrase protects.'
          : "Encrypted with a key that your system's key store protects."}{' '}
        Tokens, cookies, request bodies and response bodies are never written as readable text.
      </p>
    );
  }
  if (!isSettingUp) {
    return (
      <div className="flex items-center justify-between gap-6 py-2.5">
        <p className="text-muted-foreground text-xs">
          Not saved. Tokens, cookies and bodies are forgotten when you quit, because this computer has no secure key
          store.
        </p>
        <Button variant="outline" size="sm" onClick={() => setIsSettingUp(true)}>
          Set a passphrase
        </Button>
      </div>
    );
  }
  return (
    <div className="py-3">
      <NewPassphraseForm
        onSubmit={async (passphrase) => {
          setVault(await window.postbox.vault.setPassphrase(passphrase));
          await saveAllDrafts();
          await useHistory.getState().refresh();
          toast.success('Secrets are saved and encrypted from now on.');
        }}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-muted-foreground border-b pb-1.5 text-xs font-medium">{title}</h3>
      <div className="divide-y">{children}</div>
    </section>
  );
}

interface ChoiceProps<Value extends string> {
  id: string;
  value: Value;
  options: Record<Value, string>;
  onChange: (value: Value) => void;
}

function Choice<Value extends string>({ id, value, options, onChange }: ChoiceProps<Value>) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as Value)}>
      <SelectTrigger id={id} size="sm" className="w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(Object.entries(options) as [Value, string][]).map(([key, name]) => (
          <SelectItem key={key} value={key}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
