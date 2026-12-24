import {
  formatBytes,
  formatJsonTemplate,
  formatXml,
  isSensitiveField,
  RAW_LANGUAGES,
  type BodyMode,
  type FileRef,
  type FormPart,
  type KeyValue,
  type RawLanguage,
  type RequestBody,
} from '@postbox/core';
import { FileUp, Paperclip, WandSparkles, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { CodeEditor } from '@/components/code-editor';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { run } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { useVariablesHere } from '@/lib/variables';
import { useTabs, type Tab } from '@/stores/tabs-store';
import { KeyValueTable } from './key-value-table.tsx';

const MODES: [BodyMode, string][] = [
  ['none', 'None'],
  ['raw', 'Raw'],
  ['form-data', 'Form data'],
  ['urlencoded', 'URL-encoded'],
  ['binary', 'File'],
  ['graphql', 'GraphQL'],
];

const LANGUAGE_NAMES: Record<RawLanguage, string> = {
  json: 'JSON',
  xml: 'XML',
  text: 'Text',
  html: 'HTML',
  javascript: 'JavaScript',
};

export function BodyEditor({ tab }: { tab: Tab }) {
  const { edit, setBodyMode } = useTabs();
  const { body } = tab.request;
  const change = (next: RequestBody) => edit(tab.id, { body: next });
  return (
    <>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-2 py-1">
        <div role="radiogroup" aria-label="Body type" className="bg-muted flex rounded-md p-0.5">
          {MODES.map(([mode, name]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={body.mode === mode}
              onClick={() => setBodyMode(tab.id, mode)}
              className={cn(
                'focus-visible:ring-ring/60 rounded-sm px-2.5 py-1 text-xs whitespace-nowrap outline-none focus-visible:ring-2',
                body.mode === mode ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        {body.mode === 'raw' && <RawTools body={body} onChange={change} />}
      </div>
      <BodyContent body={body} onChange={change} />
    </>
  );
}

function RawTools({
  body,
  onChange,
}: {
  body: Extract<RequestBody, { mode: 'raw' }>;
  onChange: (body: RequestBody) => void;
}) {
  const beautify = () => {
    const text = body.language === 'xml' ? formatXml(body.text) : formatJsonTemplate(body.text);
    if (text === undefined) toast.error('This is not valid JSON, so it cannot be formatted.');
    else onChange({ ...body, text });
  };
  return (
    <>
      <Select
        value={body.language}
        onValueChange={(language) => onChange({ ...body, language: language as RawLanguage })}
      >
        <SelectTrigger size="sm" aria-label="Language" className="h-7! text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RAW_LANGUAGES.map((language) => (
            <SelectItem key={language} value={language} className="text-xs">
              {LANGUAGE_NAMES[language]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="flex-1" />
      {(body.language === 'json' || body.language === 'xml') && (
        <Button variant="ghost" size="xs" onClick={beautify}>
          <WandSparkles /> Format
        </Button>
      )}
    </>
  );
}

function BodyContent({ body, onChange }: { body: RequestBody; onChange: (body: RequestBody) => void }) {
  const variables = useVariablesHere();
  switch (body.mode) {
    case 'none':
      return <p className="text-muted-foreground m-auto p-6 text-xs">This request has no body.</p>;
    case 'raw':
      return (
        <CodeEditor
          label="Request body"
          variables={variables}
          value={body.text}
          language={body.language === 'text' ? 'plaintext' : body.language}
          onChange={(text) => onChange({ ...body, text })}
        />
      );
    case 'graphql':
      return (
        <div className="flex min-h-0 flex-1 divide-x">
          <EditorColumn title="Query">
            <CodeEditor
              label="GraphQL query"
              variables={variables}
              value={body.query}
              language="graphql"
              onChange={(query) => onChange({ ...body, query })}
            />
          </EditorColumn>
          <EditorColumn title="Variables (JSON)">
            <CodeEditor
              label="GraphQL variables"
              variables={variables}
              value={body.variables}
              language="json"
              onChange={(variables) => onChange({ ...body, variables })}
            />
          </EditorColumn>
        </div>
      );
    case 'urlencoded':
      return (
        <div className="scroll-area min-h-0 flex-1 overflow-y-auto">
          <KeyValueTable
            label="Field"
            rows={body.fields}
            onChange={(fields) => onChange({ ...body, fields })}
            createRow={(row) => row}
            isSensitiveName={isSensitiveField}
            keyPlaceholder="Add a field"
          />
        </div>
      );
    case 'binary':
      return <BinaryBody file={body.file} onChange={(file) => onChange({ ...body, file })} />;
    case 'form-data':
      return <FormDataBody parts={body.parts} onChange={(parts) => onChange({ ...body, parts })} />;
  }
}

function EditorColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <h3 className="text-muted-foreground px-3 pt-2 text-[11px]">{title}</h3>
      {children}
    </div>
  );
}

/** Accepts files dropped from the desktop. */
function DropArea({
  onFiles,
  className,
  children,
}: {
  onFiles: (files: FileRef[]) => void;
  className?: string;
  children: ReactNode;
}) {
  const [isOver, setIsOver] = useState(false);
  return (
    <div
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        setIsOver(false);
        const dropped = [...event.dataTransfer.files];
        if (dropped.length === 0) return;
        event.preventDefault();
        run(window.postbox.files.fromDrop(dropped).then((files) => files.length > 0 && onFiles(files)));
      }}
      className={cn(isOver && 'bg-accent/60 ring-primary ring-2 ring-inset', className)}
    >
      {children}
    </div>
  );
}

function BinaryBody({ file, onChange }: { file: FileRef | null; onChange: (file: FileRef | null) => void }) {
  const pick = async () => {
    const [picked] = await window.postbox.files.pick({ multiple: false });
    if (picked) onChange(picked);
  };
  return (
    <DropArea
      onFiles={(files) => onChange(files[0]!)}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6"
    >
      {file ? (
        <>
          <FileChip file={file} onRemove={() => onChange(null)} />
          <Button variant="outline" size="sm" onClick={() => run(pick())}>
            Choose another file
          </Button>
        </>
      ) : (
        <>
          <p className="text-muted-foreground text-xs">Send a file as the whole body. Drop it here or choose one.</p>
          <Button variant="outline" size="sm" onClick={() => run(pick())}>
            <FileUp /> Choose a file
          </Button>
        </>
      )}
    </DropArea>
  );
}

function FileChip({ file, onRemove }: { file: FileRef; onRemove: () => void }) {
  return (
    <span className="bg-secondary flex h-6 max-w-64 items-center gap-1.5 rounded-sm pr-0.5 pl-2 text-xs">
      <span className="truncate" title={file.path}>
        {file.name}
      </span>
      <span className="text-muted-foreground shrink-0">{formatBytes(file.size)}</span>
      <button
        type="button"
        aria-label={`Remove ${file.name}`}
        onClick={onRemove}
        className="hover:bg-accent focus-visible:ring-ring/60 rounded-sm p-0.5 outline-none focus-visible:ring-2"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

type FormRow = KeyValue & { files?: FileRef[]; contentType?: string | undefined };

function toRow(part: FormPart): FormRow {
  if (part.type === 'text') {
    const { type: _type, ...row } = part;
    return row;
  }
  const { type: _type, ...row } = part;
  return { ...row, value: '' };
}

function toPart({ files, ...row }: FormRow): FormPart {
  if (!files) return { ...row, type: 'text' };
  const { value: _value, secret: _secret, ...rest } = row;
  return { ...rest, type: 'file', files };
}

function FormDataBody({ parts, onChange }: { parts: FormPart[]; onChange: (parts: FormPart[]) => void }) {
  const add = (files: FileRef[]) =>
    onChange([...parts, { type: 'file', id: crypto.randomUUID(), key: 'file', enabled: true, files }]);
  return (
    <DropArea onFiles={add} className="scroll-area min-h-0 flex-1 overflow-y-auto">
      <KeyValueTable<FormRow>
        label="Form field"
        rows={parts.map(toRow)}
        onChange={(rows) => onChange(rows.map(toPart))}
        createRow={(row) => row}
        isSensitiveName={isSensitiveField}
        keyPlaceholder="Add a field"
        valuePlaceholder="Text, or attach files"
        renderValue={(row, change) => {
          if (!row.files) return undefined;
          const files = row.files;
          return (
            <span className="flex min-w-0 flex-1 flex-wrap gap-1 px-1.5 py-1">
              {files.map((file, index) => (
                <FileChip
                  key={`${file.path}-${index}`}
                  file={file}
                  onRemove={() => {
                    const rest = files.filter((_, other) => other !== index);
                    const { files: _files, ...text } = row;
                    change(rest.length > 0 ? { ...row, files: rest } : text);
                  }}
                />
              ))}
            </span>
          );
        }}
        renderExtra={(row, change) => (
          <Hint text="Attach files">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Attach files to ${row.key || 'a new field'}`}
              className="text-muted-foreground mr-1"
              onClick={() =>
                run(
                  window.postbox.files.pick({ multiple: true }).then((picked) => {
                    if (picked.length > 0) {
                      change({ ...row, key: row.key || 'file', value: '', files: [...(row.files ?? []), ...picked] });
                    }
                  }),
                )
              }
            >
              <Paperclip />
            </Button>
          </Hint>
        )}
      />
      <p className="text-muted-foreground px-3 py-2.5 text-[11px]">You can also drop files anywhere in this table.</p>
    </DropArea>
  );
}
