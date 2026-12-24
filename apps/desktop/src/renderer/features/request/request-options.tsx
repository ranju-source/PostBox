import type { RequestSettings } from '@postbox/core';
import { useId, type ReactNode } from 'react';
import { NumberField } from '@/components/number-field';
import { Switch } from '@/components/ui/switch';
import { useTabs, type Tab } from '@/stores/tabs-store';

export function RequestOptions({ tab }: { tab: Tab }) {
  const edit = useTabs((state) => state.edit);
  const { settings } = tab.request;
  const change = (changes: Partial<RequestSettings>) => edit(tab.id, { settings: { ...settings, ...changes } });
  return (
    <div className="max-w-2xl divide-y px-3">
      <Option
        title="Verify SSL certificate"
        note="Refuse servers whose certificate is self-signed, expired or for another host."
      >
        {(id) => <Switch id={id} checked={settings.verifySsl} onCheckedChange={(verifySsl) => change({ verifySsl })} />}
      </Option>
      <Option title="Follow redirects" note="Credentials are removed when a redirect leads to another server.">
        {(id) => (
          <Switch
            id={id}
            checked={settings.followRedirects}
            onCheckedChange={(followRedirects) => change({ followRedirects })}
          />
        )}
      </Option>
      {settings.followRedirects && (
        <Option title="Most redirects to follow">
          {(id) => (
            <NumberField
              id={id}
              value={settings.maxRedirects}
              min={0}
              max={100}
              onChange={(maxRedirects) => change({ maxRedirects })}
            />
          )}
        </Option>
      )}
      <Option
        title="Time limit in milliseconds"
        note="For the whole request, including redirects and the download. 0 means no limit."
      >
        {(id) => (
          <NumberField
            id={id}
            value={settings.timeoutMs}
            min={0}
            max={86_400_000}
            onChange={(timeoutMs) => change({ timeoutMs })}
          />
        )}
      </Option>
    </div>
  );
}

export function Option({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-6 py-2.5">
      <div>
        <label htmlFor={id} className="text-[13px]">
          {title}
        </label>
        {note && <p className="text-muted-foreground text-xs">{note}</p>}
      </div>
      {children(id)}
    </div>
  );
}
