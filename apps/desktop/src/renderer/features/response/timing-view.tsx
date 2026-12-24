import { formatBytes, formatDuration, type Timings } from '@postbox/core';
import type { ReactNode } from 'react';
import { statusTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import type { ResponseView } from '../../../shared/ipc.ts';

const STEPS: [Exclude<keyof Timings, 'total'>, string, string][] = [
  ['dns', 'Find the host (DNS)', 'bg-tone-violet'],
  ['connect', 'Connect', 'bg-tone-blue'],
  ['tls', 'Set up encryption (TLS)', 'bg-tone-amber'],
  ['firstByte', 'Send and wait', 'bg-tone-green'],
  ['download', 'Download', 'bg-tone-slate'],
];

function layOut(timings: Timings) {
  const steps: { key: string; name: string; tone: string; value: number; start: number }[] = [];
  let sum = 0;
  for (const [key, name, tone] of STEPS) {
    const value = timings[key];
    if (value === undefined) continue;
    steps.push({ key, name, tone, value, start: sum });
    sum += value;
  }
  return { steps, sum: sum || 1 };
}

export function TimingView({ response }: { response: ResponseView }) {
  const { timings, sizes, redirects } = response;
  const { steps, sum } = layOut(timings);
  return (
    <div className="grid gap-x-10 gap-y-6 p-4 text-xs lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section title={redirects.length > 0 ? 'Time, including redirects' : 'Time'}>
        <dl className="space-y-1.5">
          {steps.map(({ key, name, tone, value, start }) => (
            <div key={key} className="grid grid-cols-[10.5rem_1fr_4.5rem] items-center gap-3">
              <dt className="text-muted-foreground">{name}</dt>
              <span className="bg-muted relative h-2 overflow-hidden rounded-full">
                <span
                  className={cn('absolute inset-y-0 min-w-0.5 rounded-full', tone)}
                  style={{ left: `${(start / sum) * 100}%`, width: `${(value / sum) * 100}%` }}
                />
              </span>
              <dd className="text-right font-mono tabular-nums">{formatDuration(value)}</dd>
            </div>
          ))}
          <Line name="Total" value={formatDuration(timings.total)} />
        </dl>
      </Section>
      <Section title="Size">
        <dl className="space-y-1.5">
          <Line name="Response body" value={formatBytes(sizes.body)} />
          {sizes.transferred !== undefined && sizes.transferred !== sizes.body && (
            <Line name="Received, compressed" value={formatBytes(sizes.transferred)} />
          )}
          {sizes.responseHeaders !== undefined && (
            <Line name="Response headers" value={formatBytes(sizes.responseHeaders)} />
          )}
          {sizes.requestBody !== undefined && <Line name="Request body" value={formatBytes(sizes.requestBody)} />}
        </dl>
      </Section>
      {redirects.length > 0 && (
        <Section title="Redirects">
          <ol className="space-y-1 font-mono">
            {redirects.map((hop, index) => (
              <li key={index} className="selectable flex gap-3">
                <span className={cn('font-semibold', statusTone(hop.status))}>{hop.status}</span>
                <span className="min-w-0 flex-1 break-all">
                  {hop.method} {hop.url}
                </span>
                <span className="tabular-nums">{formatDuration(hop.durationMs)}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="pb-2 font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Line({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="font-mono tabular-nums">{value}</dd>
    </div>
  );
}
