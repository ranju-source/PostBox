import { MASK, type CookieRecord } from '@postbox/core';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Confirm } from '@/components/confirm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { formatExpiry, MaskedValue } from '@/features/response/header-views';
import { notifyError, run } from '@/lib/notify';
import { useApp } from '@/stores/app-store';
import type { CookieSummary } from '../../../shared/ipc.ts';

type Editing = { cookie: CookieRecord; replaces?: CookieSummary };

const NEW_COOKIE: CookieRecord = {
  domain: '',
  path: '/',
  name: '',
  value: '',
  expiresAt: null,
  secure: false,
  httpOnly: false,
  sameSite: null,
  hostOnly: true,
};

export function CookieManager() {
  const { dialog, openDialog } = useApp();
  return (
    <Dialog open={dialog === 'cookies'} onOpenChange={(open) => openDialog(open ? 'cookies' : null)}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-4 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Cookies</DialogTitle>
          <DialogDescription>Saved from responses and sent back to matching addresses.</DialogDescription>
        </DialogHeader>
        <CookieList />
      </DialogContent>
    </Dialog>
  );
}

function CookieList() {
  const [cookies, setCookies] = useState<CookieSummary[] | undefined>();
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<Editing | undefined>();
  const load = useCallback(() => window.postbox.cookies.list().then(setCookies), []);
  useEffect(() => {
    load().catch(notifyError);
  }, [load]);
  if (!cookies) return null;

  if (editing) {
    return (
      <CookieForm
        editing={editing}
        onDone={() => {
          setEditing(undefined);
          run(load());
        }}
      />
    );
  }

  const startEditing = async (summary: CookieSummary) => {
    const { hasValue: _hasValue, ...rest } = summary;
    const value = await window.postbox.cookies.reveal(keyOf(summary));
    setEditing({ cookie: { ...rest, value }, replaces: summary });
  };
  const visible = cookies.filter((cookie) =>
    `${cookie.domain} ${cookie.name}`.toLowerCase().includes(filter.toLowerCase()),
  );
  const domains = [...new Set(visible.map((cookie) => cookie.domain))];

  return (
    <>
      <div className="flex items-center gap-2">
        <Input
          aria-label="Filter cookies"
          placeholder="Filter by domain or name"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="h-8"
        />
        <Button size="sm" onClick={() => setEditing({ cookie: NEW_COOKIE })}>
          <Plus /> Add cookie
        </Button>
        {cookies.length > 0 && (
          <Confirm
            title="Delete all cookies?"
            description="You may be signed out of the servers that set them."
            action="Delete all"
            onConfirm={() => run(window.postbox.cookies.clear().then(load))}
            trigger={
              <Button size="sm" variant="outline">
                Delete all
              </Button>
            }
          />
        )}
      </div>
      <div className="scroll-area -mx-1 min-h-40 flex-1 overflow-y-auto px-1">
        {visible.length === 0 && (
          <p className="text-muted-foreground py-12 text-center text-xs">
            {cookies.length === 0 ? 'No cookies yet.' : 'No cookie matches.'}
          </p>
        )}
        {domains.map((domain) => (
          <section key={domain} className="pb-4">
            <h3 className="pb-1 text-xs font-medium">{domain}</h3>
            <ul className="divide-y rounded-md border">
              {visible
                .filter((cookie) => cookie.domain === domain)
                .map((cookie) => (
                  <li key={`${cookie.name}|${cookie.path}`} className="flex items-start gap-3 px-3 py-2 text-xs">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-start gap-2 font-mono">
                        <span className="selectable shrink-0 font-medium">{cookie.name}</span>
                        {cookie.hasValue && (
                          <MaskedValue
                            label={cookie.name}
                            masked={MASK}
                            reveal={() => window.postbox.cookies.reveal(keyOf(cookie))}
                          />
                        )}
                      </div>
                      <p className="text-muted-foreground text-[11px]">
                        {[
                          `Path ${cookie.path}`,
                          cookie.expiresAt === null ? 'Session cookie' : `Expires ${formatExpiry(cookie.expiresAt)}`,
                          !cookie.hostOnly && 'Subdomains too',
                          cookie.secure && 'Secure',
                          cookie.httpOnly && 'HttpOnly',
                          cookie.sameSite && `SameSite=${cookie.sameSite}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Edit ${cookie.name}`}
                      onClick={() => run(startEditing(cookie))}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Delete ${cookie.name}`}
                      onClick={() => run(window.postbox.cookies.remove(keyOf(cookie)).then(load))}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function keyOf({ domain, path, name }: CookieSummary) {
  return { domain, path, name };
}

function CookieForm({ editing, onDone }: { editing: Editing; onDone: () => void }) {
  const [cookie, setCookie] = useState(editing.cookie);
  const [error, setError] = useState<string | undefined>();
  const change = (changes: Partial<CookieRecord>) => setCookie((current) => ({ ...current, ...changes }));

  const save = (event: FormEvent) => {
    event.preventDefault();
    const domain = cookie.domain.trim().toLowerCase().replace(/^\./, '');
    if (!/^[^\s/:;]+$/.test(domain)) return setError('Enter a domain without a scheme or port, such as localhost.');
    if (!/^[^\s=;,]+$/.test(cookie.name)) return setError('A name cannot be empty or contain spaces, "=", ";" or ",".');
    if (/[;\r\n]/.test(cookie.value)) return setError('A value cannot contain ";" or a line break.');
    if (!cookie.path.startsWith('/')) return setError('A path starts with "/".');
    const replaces = editing.replaces && keyOf(editing.replaces);
    run(window.postbox.cookies.put({ cookie: { ...cookie, domain }, ...(replaces ? { replaces } : {}) }).then(onDone));
  };

  return (
    <form onSubmit={save} className="space-y-4 text-[13px]">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Domain">
          <Input
            autoFocus
            aria-label="Domain"
            value={cookie.domain}
            placeholder="localhost"
            onChange={(e) => change({ domain: e.target.value })}
          />
        </Field>
        <Field label="Path">
          <Input aria-label="Path" value={cookie.path} onChange={(e) => change({ path: e.target.value })} />
        </Field>
        <Field label="Name">
          <Input aria-label="Name" value={cookie.name} onChange={(e) => change({ name: e.target.value })} />
        </Field>
        <Field label="Value">
          <Input
            aria-label="Value"
            value={cookie.value}
            spellCheck={false}
            onChange={(e) => change({ value: e.target.value })}
          />
        </Field>
        <Field label="Expires (empty for a session cookie)">
          <Input
            type="datetime-local"
            aria-label="Expires"
            value={cookie.expiresAt === null ? '' : toLocalInput(cookie.expiresAt)}
            onChange={(e) => change({ expiresAt: e.target.value === '' ? null : new Date(e.target.value).getTime() })}
          />
        </Field>
        <Field label="SameSite">
          <Select
            value={cookie.sameSite ?? 'unset'}
            onValueChange={(value) =>
              change({ sameSite: value === 'unset' ? null : (value as CookieRecord['sameSite']) })
            }
          >
            <SelectTrigger aria-label="SameSite" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unset">Not set</SelectItem>
              <SelectItem value="lax">Lax</SelectItem>
              <SelectItem value="strict">Strict</SelectItem>
              <SelectItem value="none">None</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-6">
        <Flag label="Send to subdomains too" checked={!cookie.hostOnly} onChange={(on) => change({ hostOnly: !on })} />
        <Flag label="Secure (HTTPS only)" checked={cookie.secure} onChange={(secure) => change({ secure })} />
        <Flag label="HttpOnly" checked={cookie.httpOnly} onChange={(httpOnly) => change({ httpOnly })} />
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <div className="flex justify-between">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          <ArrowLeft /> Back to all cookies
        </Button>
        <Button type="submit" size="sm">
          Save cookie
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </div>
  );
}

function Flag({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <Switch size="sm" checked={checked} onCheckedChange={onChange} />
      {label}
    </label>
  );
}

function toLocalInput(time: number): string {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
