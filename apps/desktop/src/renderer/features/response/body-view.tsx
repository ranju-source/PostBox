import { formatBytes, formatJson, formatXml, type ContentKind } from '@postbox/core';
import { Copy, Download, ExternalLink, Images, Search, WrapText } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { CodeEditor, type EditorHandle } from '@/components/code-editor';
import { Confirm } from '@/components/confirm';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import { notifyError, run } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { previewUrl } from '../../../shared/channels.ts';
import type { ResponseView } from '../../../shared/ipc.ts';

type View = 'pretty' | 'raw' | 'preview' | 'hex';

const FIRST_LOAD_BYTES = 2_000_000;
const FULL_LOAD_BYTES = 50_000_000;

const EMPTY_NOTES: Partial<Record<ResponseView['body']['state'], string>> = {
  empty: 'The response has no body.',
  none: 'The response has no body.',
  'too-large': 'This body was over 1 MB, so the history kept only its details. Send the request again to see it.',
  off: 'Saving response bodies was turned off when this request was sent.',
  'not-protected': 'This body was not saved, because there was no secure place for it.',
  lost: 'This body can no longer be read, because its encryption key was lost.',
};

interface Loaded {
  text: string;
  isText: boolean;
  complete: boolean;
}

export function BodyView({ response }: { response: ResponseView }) {
  const { body } = response;
  const note = EMPTY_NOTES[body.state];
  if (note) return <p className="text-muted-foreground m-auto max-w-sm p-6 text-center text-xs text-balance">{note}</p>;
  return <AvailableBody response={response} />;
}

function AvailableBody({ response }: { response: ResponseView }) {
  const { id, body } = response;
  const canPreview = body.kind === 'html' || body.kind === 'image';
  const [chosen, setChosen] = useState<View | undefined>();
  const [loaded, setLoaded] = useState<Loaded | undefined>();
  const [maxBytes, setMaxBytes] = useState(FIRST_LOAD_BYTES);
  const [wrap, setWrap] = useState(true);
  const editor = useRef<EditorHandle | null>(null);

  useEffect(() => {
    let current = true;
    window.postbox.responses
      .text({ id, maxBytes })
      .then((result) => current && setLoaded(result))
      .catch(notifyError);
    return () => {
      current = false;
    };
  }, [id, maxBytes]);

  if (!loaded) return null;
  const views: [View, string][] = loaded.isText
    ? [['pretty', 'Pretty'], ['raw', 'Raw'], ...(canPreview ? [['preview', 'Preview'] as [View, string]] : [])]
    : [...(canPreview ? [['preview', 'Preview'] as [View, string]] : []), ['hex', 'Hex']];
  const view = chosen ?? views[0]![0];

  const save = async () => {
    const path = await window.postbox.responses.save(id);
    if (path) toast.success(`Saved to ${path}`);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(editor.current?.getValue() ?? loaded.text);
    toast.success('Copied');
  };

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
        <div role="radiogroup" aria-label="View" className="bg-muted flex rounded-md p-0.5">
          {views.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={view === value}
              onClick={() => setChosen(value)}
              className={cn(
                'focus-visible:ring-ring/60 rounded-sm px-2 py-0.5 text-xs outline-none focus-visible:ring-2',
                view === value ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-muted-foreground truncate px-1.5 font-mono text-[11px]">{body.mime}</span>
        <span className="flex-1" />
        {view !== 'preview' && (
          <>
            <Tool label="Search in the body" onClick={() => run(openSearch(editor.current))}>
              <Search />
            </Tool>
            {view !== 'hex' && (
              <Tool
                label={wrap ? 'Stop wrapping long lines' : 'Wrap long lines'}
                pressed={wrap}
                onClick={() => setWrap(!wrap)}
              >
                <WrapText />
              </Tool>
            )}
            <Tool label="Copy" onClick={() => run(copy())}>
              <Copy />
            </Tool>
          </>
        )}
        <Tool label="Save to a file" onClick={() => run(save())}>
          <Download />
        </Tool>
      </div>
      {!loaded.complete && loaded.isText && (view === 'pretty' || view === 'raw') && (
        <Notice>
          Showing the first {formatBytes(maxBytes)} of {formatBytes(body.size)}, without formatting.
          {maxBytes < FULL_LOAD_BYTES && (
            <Button variant="link" size="xs" onClick={() => setMaxBytes(FULL_LOAD_BYTES)}>
              {body.size <= FULL_LOAD_BYTES ? 'Show everything' : `Show the first ${formatBytes(FULL_LOAD_BYTES)}`}
            </Button>
          )}
        </Notice>
      )}
      {view === 'preview' ? (
        <Preview response={response} />
      ) : view === 'hex' ? (
        <HexView id={id} onReady={(handle) => (editor.current = handle)} />
      ) : (
        <TextView
          loaded={loaded}
          kind={body.kind}
          pretty={view === 'pretty'}
          wrap={wrap}
          onReady={(handle) => (editor.current = handle)}
        />
      )}
    </>
  );
}

async function openSearch(editor: EditorHandle | null): Promise<void> {
  if (!editor) return;
  editor.focus();
  await editor.getAction('actions.find')?.run();
}

function Tool({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint text={label}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={pressed ? 'text-primary' : 'text-muted-foreground'}
      >
        {children}
      </Button>
    </Hint>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="bg-muted/60 text-muted-foreground flex shrink-0 items-center gap-1 border-b px-3 py-1 text-[11px]">
      {children}
    </p>
  );
}

const LANGUAGES: Partial<Record<ContentKind, string>> = {
  json: 'json',
  xml: 'xml',
  html: 'html',
  javascript: 'javascript',
  css: 'css',
};

interface TextViewProps {
  loaded: Loaded;
  kind: ContentKind;
  pretty: boolean;
  wrap: boolean;
  onReady: (editor: EditorHandle | null) => void;
}

function TextView({ loaded, kind, pretty, wrap, onReady }: TextViewProps) {
  const [formatted, setFormatted] = useState<{ source: string; text: string } | undefined>();
  const wantsFormat = pretty && loaded.complete;
  const effectiveKind = kind === 'text' || kind === 'binary' ? guessKind(loaded.text) : kind;

  useEffect(() => {
    if (!wantsFormat) return;
    let current = true;
    format(loaded.text, effectiveKind)
      .then((text) => current && setFormatted({ source: loaded.text, text }))
      .catch(notifyError);
    return () => {
      current = false;
    };
  }, [wantsFormat, loaded.text, effectiveKind]);

  if (wantsFormat && formatted?.source !== loaded.text) return null;
  return (
    <CodeEditor
      label="Response body"
      readOnly
      wrap={wrap}
      value={wantsFormat ? formatted!.text : loaded.text}
      language={pretty ? (LANGUAGES[effectiveKind] ?? 'plaintext') : 'plaintext'}
      onReady={onReady}
    />
  );
}

/** Many servers send JSON as plain text. */
function guessKind(text: string): ContentKind {
  return /^\s*[{[]/.test(text) && formatJson(text) !== undefined ? 'json' : 'text';
}

async function format(text: string, kind: ContentKind): Promise<string> {
  switch (kind) {
    case 'json':
      return formatJson(text) ?? text;
    case 'xml':
      return formatXml(text);
    case 'html':
    case 'css':
    case 'javascript': {
      const { default: beautify } = await import('js-beautify');
      const options = { indent_size: 2, wrap_line_length: 0 };
      if (kind === 'html') return beautify.html(text, options);
      return kind === 'css' ? beautify.css(text, options) : beautify.js(text, options);
    }
    default:
      return text;
  }
}

function HexView({ id, onReady }: { id: string; onReady: (editor: EditorHandle | null) => void }) {
  const [dump, setDump] = useState<{ text: string; complete: boolean } | undefined>();
  useEffect(() => {
    window.postbox.responses.hex(id).then(setDump).catch(notifyError);
  }, [id]);
  if (!dump) return null;
  return (
    <>
      {!dump.complete && <Notice>Showing the first 64 KB. Save the file to see the rest.</Notice>}
      <CodeEditor
        label="Response bytes"
        readOnly
        wrap={false}
        value={dump.text}
        language="plaintext"
        onReady={onReady}
      />
    </>
  );
}

function Preview({ response }: { response: ResponseView }) {
  const [remote, setRemote] = useState(false);
  if (response.body.kind === 'image') {
    return (
      <div className="scroll-area flex min-h-0 flex-1 overflow-auto p-4">
        <img src={previewUrl(response.id, false)} alt="Response" className="bg-checker m-auto max-w-full border" />
      </div>
    );
  }
  return (
    <>
      <div className="bg-muted/60 text-muted-foreground flex shrink-0 items-center gap-2 border-b px-3 py-1 text-[11px]">
        <span className="flex-1">
          Scripts and forms are blocked.{' '}
          {remote ? 'Remote images and styles are loaded.' : 'Nothing is loaded from the network.'}
        </span>
        <Button variant="ghost" size="xs" aria-pressed={remote} onClick={() => setRemote(!remote)}>
          <Images /> {remote ? 'Block remote images and styles' : 'Load remote images and styles'}
        </Button>
        <Confirm
          title="Open this page in your browser?"
          description="Its scripts will run there, and it can contact any server. Only continue if you trust where it came from."
          action="Open in browser"
          destructive={false}
          onConfirm={() => run(window.postbox.responses.openInBrowser(response.id))}
          trigger={
            <Button variant="ghost" size="xs">
              <ExternalLink /> Open in browser
            </Button>
          }
        />
      </div>
      <iframe
        key={String(remote)}
        title="Preview"
        sandbox=""
        referrerPolicy="no-referrer"
        src={previewUrl(response.id, remote)}
        className="min-h-0 w-full flex-1 bg-white"
      />
    </>
  );
}
