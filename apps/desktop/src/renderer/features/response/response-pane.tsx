import { formatBytes, formatDuration, type ExecutionError } from '@postbox/core';
import { CircleAlert, CircleSlash2, History } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { statusTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useTabs, type Tab } from '@/stores/tabs-store';
import type { ResponseView } from '../../../shared/ipc.ts';
import { BodyView } from './body-view.tsx';
import { ResponseCookies, ResponseHeaders } from './header-views.tsx';
import { TimingView } from './timing-view.tsx';

export function ResponsePane({ tab }: { tab: Tab }) {
  const { response, sending } = tab;
  return (
    <section
      aria-label="Response"
      aria-busy={sending !== undefined}
      className="bg-card relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border"
    >
      {sending ? (
        <Waiting startedAt={sending.startedAt} tabId={tab.id} />
      ) : response ? (
        <Response key={response.id} response={response} />
      ) : (
        <Centered>
          <Postmark />
          <p className="text-muted-foreground text-xs">Send the request to see the response here.</p>
        </Centered>
      )}
    </section>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="m-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">{children}</div>;
}

/** A blank cancellation mark, waiting for its date. */
function Postmark() {
  return (
    <svg
      viewBox="0 0 120 48"
      className="text-muted-foreground/45 h-12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <circle cx="26" cy="24" r="20" />
      <circle cx="26" cy="24" r="13" strokeDasharray="3 3" />
      <path
        d="M50 12c8-5 14 5 22 0s14 5 22 0 12 3 18 0M50 24c8-5 14 5 22 0s14 5 22 0 12 3 18 0M50 36c8-5 14 5 22 0s14 5 22 0 12 3 18 0"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Waiting({ startedAt, tabId }: { startedAt: number; tabId: string }) {
  const cancel = useTabs((state) => state.cancel);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <>
      <div className="progress-line absolute inset-x-0 top-0 h-0.5 overflow-hidden" />
      <Centered>
        <p role="status" className="text-[13px]">
          Waiting for the response…{' '}
          <span className="text-muted-foreground font-mono tabular-nums">
            {(Math.max(0, now - startedAt) / 1000).toFixed(1)} s
          </span>
        </p>
        <Button variant="outline" size="sm" onClick={() => cancel(tabId)}>
          Cancel request
        </Button>
      </Centered>
    </>
  );
}

function Response({ response }: { response: ResponseView }) {
  if (response.status === undefined) {
    return (
      <>
        <Summary response={response} />
        <Failure error={response.error} />
      </>
    );
  }
  return (
    <Tabs defaultValue="body" className="flex min-h-0 flex-1 flex-col gap-0">
      <div className="flex h-10 shrink-0 items-center border-b px-2">
        <TabsList variant="line" className="h-10 gap-1">
          <ViewTab value="body" label="Body" />
          <ViewTab value="headers" label="Headers" count={response.headers.length} />
          <ViewTab value="cookies" label="Cookies" count={response.cookies.length} />
          <ViewTab value="timing" label="Timing" />
        </TabsList>
        <span className="flex-1" />
        <Summary response={response} />
      </div>
      <TabsContent value="body" className="flex min-h-0 flex-col">
        {response.error ? <Failure error={response.error} /> : <BodyView response={response} />}
      </TabsContent>
      <TabsContent value="headers" className="scroll-area min-h-0 overflow-y-auto">
        <ResponseHeaders response={response} />
      </TabsContent>
      <TabsContent value="cookies" className="scroll-area min-h-0 overflow-y-auto">
        <ResponseCookies response={response} />
      </TabsContent>
      <TabsContent value="timing" className="scroll-area min-h-0 overflow-y-auto">
        <TimingView response={response} />
      </TabsContent>
    </Tabs>
  );
}

function ViewTab({ value, label, count = 0 }: { value: string; label: string; count?: number }) {
  return (
    <TabsTrigger value={value} className="flex-none px-2.5 text-xs">
      {label}
      {count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
    </TabsTrigger>
  );
}

function Summary({ response }: { response: ResponseView }) {
  const { status, statusText, timings, sizes, fromHistory, sentAt } = response;
  const isAlone = status === undefined;
  return (
    <div
      aria-label="Response summary"
      role="group"
      className={cn(
        'selectable flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums',
        isAlone && 'h-10 border-b px-3',
      )}
    >
      {fromHistory && (
        <Hint text={`Saved response from ${new Date(sentAt).toLocaleString()}`}>
          <span className="text-muted-foreground flex items-center gap-1 font-sans">
            <History className="size-3.5" /> From history
          </span>
        </Hint>
      )}
      <span className={cn('flex items-center gap-1.5 font-semibold', statusTone(status))}>
        <span className="size-1.5 rounded-full bg-current" />
        {isAlone ? 'No response' : `${status} ${statusText}`.trim()}
      </span>
      <span>{formatDuration(timings.total)}</span>
      {!isAlone && <span>{formatBytes(sizes.body)}</span>}
    </div>
  );
}

function Failure({ error }: { error: ExecutionError | undefined }) {
  const cancelled = error?.kind === 'cancelled';
  const Icon = cancelled ? CircleSlash2 : CircleAlert;
  return (
    <Centered>
      <Icon className={cn('size-7', cancelled ? 'text-muted-foreground' : 'text-destructive')} />
      <div role="alert" className="selectable space-y-1.5">
        <p className="text-sm font-medium">{error?.message ?? 'No response was received.'}</p>
        {error?.hint && <p className="text-muted-foreground text-xs text-balance">{error.hint}</p>}
        {error?.code && <p className="text-muted-foreground font-mono text-[11px]">{error.code}</p>}
      </div>
    </Centered>
  );
}
