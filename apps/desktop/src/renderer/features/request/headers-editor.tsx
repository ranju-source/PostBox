import { automaticHeaders, headerProblem, isSensitiveHeader } from '@postbox/core';
import { useTabs, type Tab } from '@/stores/tabs-store';
import { KeyValueTable } from './key-value-table.tsx';

const COMMON_HEADERS = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Content-Type',
  'Cookie',
  'If-Match',
  'If-Modified-Since',
  'If-None-Match',
  'Origin',
  'Range',
  'Referer',
  'User-Agent',
  'X-API-Key',
  'X-Correlation-ID',
  'X-Forwarded-For',
  'X-Request-ID',
  'X-Requested-With',
];

export function HeadersEditor({ tab }: { tab: Tab }) {
  const edit = useTabs((state) => state.edit);
  const { headers } = tab.request;
  return (
    <>
      <KeyValueTable
        label="Header"
        rows={headers}
        onChange={(rows) => edit(tab.id, { headers: rows })}
        createRow={(row) => row}
        isSensitiveName={isSensitiveHeader}
        keyPlaceholder="Add a header"
        suggestions={COMMON_HEADERS}
        problemOf={(row) => headerProblem(row.key, typeof row.value === 'string' ? row.value : undefined)}
      />
      <div className="px-3 pt-4 pb-3">
        <h3 className="text-muted-foreground pb-1.5 text-xs font-medium">Added when sending</h3>
        <dl className="selectable grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 font-mono text-[11.5px]">
          {automaticHeaders(tab.request).map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="truncate">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground pt-2 text-[11px]">
          Add a header with the same name to replace one of these. Matching cookies are added too.
        </p>
      </div>
    </>
  );
}
