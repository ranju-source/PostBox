import type { KeyValue, RequestDefinition } from '@postbox/core';
import { TriangleAlert } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTabs, type RequestSection, type Tab } from '@/stores/tabs-store';
import { AddressBar } from './address-bar.tsx';
import { BodyEditor } from './body-editor.tsx';
import { HeadersEditor } from './headers-editor.tsx';
import { ParamsEditor } from './params-editor.tsx';
import { RequestOptions } from './request-options.tsx';

export function RequestPane({ tab }: { tab: Tab }) {
  const showSection = useTabs((state) => state.showSection);
  const { request } = tab;
  return (
    <section aria-label="Request" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <AddressBar tab={tab} />
      {tab.incomplete && (
        <p role="status" className="bg-tone-amber/10 text-tone-amber flex items-center gap-2 rounded-md px-3 py-1.5 text-xs">
          <TriangleAlert className="size-3.5 shrink-0" />
          Secret values and the body of this request were not saved. Enter them again before sending.
        </p>
      )}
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

function SectionTab({ value, label, count = 0, dot = false }: { value: RequestSection; label: string; count?: number; dot?: boolean }) {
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
