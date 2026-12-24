import type { KeyValue, RequestDefinition } from '@postbox/core';
import { createExpander, fillRequest } from '@postbox/core';
import { Braces, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { describeProblem, useVariablesHere } from '@/lib/variables';
import { useTabs, type RequestSection, type Tab } from '@/stores/tabs-store';
import { useVariables } from '@/stores/variables-store';
import { BodyEditor } from './body-editor.tsx';
import { HeadersEditor } from './headers-editor.tsx';
import { ParamsEditor } from './params-editor.tsx';
import { RequestOptions } from './request-options.tsx';

const SHOWN_PROBLEMS = 3;

export function RequestPane({ tab }: { tab: Tab }) {
  const showSection = useTabs((state) => state.showSection);
  const { request } = tab;
  return (
    <section aria-label="Request" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      {tab.incomplete && (
        <p
          role="status"
          className="bg-tone-amber/10 text-tone-amber flex items-center gap-2 rounded-md px-3 py-1.5 text-xs"
        >
          <TriangleAlert className="size-3.5 shrink-0" />
          Secret values and the body of this request were not saved. Enter them again before sending.
        </p>
      )}
      <VariableWarning request={request} />
      <Tabs
        value={tab.section}
        onValueChange={(section) => showSection(tab.id, section as RequestSection)}
        className="bg-card flex min-h-0 flex-1 flex-col gap-0 overflow-hidden rounded-lg border"
      >
        <TabsList variant="line" className="h-9 w-full shrink-0 justify-start gap-1 border-b px-2">
          <SectionTab value="params" label="Params" count={count([...request.query, ...request.pathVariables])} />
          <SectionTab value="headers" label="Headers" count={count(request.headers)} />
          <SectionTab value="body" label="Body" dot={hasBody(request)} />
          <SectionTab value="settings" label="Settings" />
        </TabsList>
        <TabsContent value="params" className="scroll-area min-h-0 overflow-y-auto">
          <ParamsEditor tab={tab} />
        </TabsContent>
        <TabsContent value="headers" className="scroll-area min-h-0 overflow-y-auto">
          <HeadersEditor tab={tab} />
        </TabsContent>
        <TabsContent value="body" className="flex min-h-0 flex-col">
          <BodyEditor tab={tab} />
        </TabsContent>
        <TabsContent value="settings" className="scroll-area min-h-0 overflow-y-auto">
          <RequestOptions tab={tab} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

/** Says before sending which variables will not be filled in. */
function VariableWarning({ request }: { request: RequestDefinition }) {
  const lookup = useVariablesHere();
  const manage = useVariables((state) => state.manage);
  const problems = useMemo(
    () => fillRequest(request, createExpander(lookup, { maskSecrets: true })).problems,
    [request, lookup],
  );
  if (problems.length === 0) return null;
  const rest = problems.length - SHOWN_PROBLEMS;
  return (
    <div
      role="status"
      aria-label="Unresolved variables"
      className="bg-tone-amber/10 text-tone-amber flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-xs"
    >
      <TriangleAlert className="size-3.5 shrink-0" />
      <p className="min-w-0 flex-1 py-0.5 break-words">
        {problems.slice(0, SHOWN_PROBLEMS).map(describeProblem).join(', ')}
        {rest > 0 && ` and ${rest} more`}. {problems.length === 1 ? 'It is' : 'They are'} sent as typed.
      </p>
      <Button variant="ghost" size="xs" onClick={() => manage()}>
        <Braces /> Edit variables
      </Button>
    </div>
  );
}

function SectionTab({
  value,
  label,
  count = 0,
  dot = false,
}: {
  value: RequestSection;
  label: string;
  count?: number;
  dot?: boolean;
}) {
  return (
    <TabsTrigger value={value} className="flex-none px-2.5 text-xs">
      {label}
      {count > 0 && <span className="text-primary tabular-nums">{count}</span>}
      {dot && <span className="bg-primary size-1.5 rounded-full" />}
    </TabsTrigger>
  );
}

function count(rows: readonly KeyValue[]): number {
  return rows.filter((row) => row.enabled && row.key !== '').length;
}

function hasBody({ body }: RequestDefinition): boolean {
  return body.mode !== 'none';
}
