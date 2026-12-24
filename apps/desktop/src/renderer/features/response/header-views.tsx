import { MASK } from '@postbox/core';
import { Eye, EyeOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { run } from '@/lib/notify';
import type { ResponseView } from '../../../shared/ipc.ts';

/** Shows a mask until the user asks for the value, which is fetched only then. */
export function MaskedValue({
  label,
  masked,
  reveal,
}: {
  label: string;
  masked: string;
  reveal: () => Promise<string>;
}) {
  const [shown, setShown] = useState<string | undefined>();
  const toggle = async () => setShown(shown === undefined ? await reveal() : undefined);
  return (
    <span className="flex min-w-0 items-start gap-1">
      <span className="selectable min-w-0 break-all">{shown ?? masked}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={shown === undefined ? `Show ${label}` : `Hide ${label}`}
        onClick={() => run(toggle())}
        className="text-muted-foreground -my-1 shrink-0"
      >
        {shown === undefined ? <Eye /> : <EyeOff />}
      </Button>
    </span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground p-8 text-center text-xs">{children}</p>;
}

export function ResponseHeaders({ response }: { response: ResponseView }) {
  if (response.headers.length === 0) return <Empty>The response has no headers.</Empty>;
  return (
    <table className="w-full font-mono text-xs" aria-label="Response headers">
      <tbody>
        {response.headers.map(({ name, value, revealable }, index) => (
          <tr key={index} className="border-b align-top">
            <th
              scope="row"
              className="text-muted-foreground selectable w-1/3 max-w-72 px-3 py-1.5 text-left font-normal break-all"
            >
              {name}
            </th>
            <td className="px-3 py-1.5">
              {revealable ? (
                <MaskedValue
                  label={name}
                  masked={value}
                  reveal={() => window.postbox.responses.revealHeader({ id: response.id, index })}
                />
              ) : (
                <span className="selectable break-all">{value}</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function formatExpiry(expiresAt: number | null): string {
  if (expiresAt === null) return 'Session';
  return expiresAt <= Date.now() ? 'Deleted' : new Date(expiresAt).toLocaleString();
}

export function ResponseCookies({ response }: { response: ResponseView }) {
  if (response.cookies.length === 0) {
    return (
      <Empty>{response.fromHistory ? 'Cookies are not kept in the history.' : 'This response set no cookies.'}</Empty>
    );
  }
  return (
    <table className="w-full text-xs" aria-label="Response cookies">
      <thead className="text-muted-foreground border-b text-left text-[11px]">
        <tr>
          {['Name', 'Value', 'Domain', 'Path', 'Expires', 'Flags'].map((heading) => (
            <th key={heading} scope="col" className="px-3 py-1.5 font-normal">
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="font-mono">
        {response.cookies.map((cookie, index) => (
          <tr key={index} className="border-b align-top">
            <td className="selectable px-3 py-1.5 break-all">
              {cookie.name}
              {cookie.rejected && (
                <span className="text-tone-amber block font-sans text-[11px]">Not kept: {cookie.rejected}</span>
              )}
            </td>
            <td className="px-3 py-1.5">
              {cookie.hasValue ? (
                <MaskedValue
                  label={cookie.name}
                  masked={MASK}
                  reveal={() => window.postbox.responses.revealCookie({ id: response.id, index })}
                />
              ) : (
                <span className="text-muted-foreground font-sans">empty</span>
              )}
            </td>
            <td className="px-3 py-1.5">{cookie.domain}</td>
            <td className="px-3 py-1.5">{cookie.path}</td>
            <td className="px-3 py-1.5 font-sans">{formatExpiry(cookie.expiresAt)}</td>
            <td className="px-3 py-1.5 font-sans">
              {[
                cookie.secure && 'Secure',
                cookie.httpOnly && 'HttpOnly',
                cookie.sameSite && `SameSite=${cookie.sameSite}`,
              ]
                .filter(Boolean)
                .join(', ')}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
