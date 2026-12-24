import { isSensitiveField } from '@postbox/core';
import { useTabs, type Tab } from '@/stores/tabs-store';
import { KeyValueTable } from './key-value-table.tsx';

export function ParamsEditor({ tab }: { tab: Tab }) {
  const { setQuery, edit } = useTabs();
  const { query, pathVariables } = tab.request;
  return (
    <>
      <KeyValueTable
        label="Query parameter"
        rows={query}
        onChange={(rows) => setQuery(tab.id, rows)}
        createRow={(row) => row}
        isSensitiveName={isSensitiveField}
        keyPlaceholder="Add a parameter"
      />
      {pathVariables.length > 0 && (
        <>
          <h3 className="text-muted-foreground px-3 pt-4 pb-1 text-xs font-medium">Path variables</h3>
          <KeyValueTable
            label="Path variable"
            rows={pathVariables}
            onChange={(rows) => edit(tab.id, { pathVariables: rows })}
            createRow={(row) => row}
            isSensitiveName={isSensitiveField}
            fixed
          />
        </>
      )}
    </>
  );
}
