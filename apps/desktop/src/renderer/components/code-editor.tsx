import { useEffect, useRef } from 'react';
import type { VariableLookup } from '@postbox/core';
import { monaco } from '@/lib/monaco';
import { supportVariables, type VariableSupport } from '@/lib/variable-editor';
import { cn } from '@/lib/utils';
import { useIsDark } from '@/stores/app-store';

export type EditorHandle = monaco.editor.IStandaloneCodeEditor;

interface CodeEditorProps {
  value: string;
  language: string;
  label: string;
  onChange?: (value: string) => void;
  onReady?: (editor: EditorHandle | null) => void;
  readOnly?: boolean;
  wrap?: boolean;
  /** Given when `{{variables}}` in the text are filled in before it is used. */
  variables?: VariableLookup;
  className?: string;
}

export function CodeEditor({
  value,
  language,
  label,
  onChange,
  onReady,
  readOnly = false,
  wrap = true,
  variables,
  className,
}: CodeEditorProps) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle | null>(null);
  const latest = useRef({ value, onChange, onReady });
  const support = useRef<VariableSupport | undefined>(undefined);
  const isDark = useIsDark();

  useEffect(() => {
    latest.current = { value, onChange, onReady };
  });

  useEffect(() => {
    const created = monaco.editor.create(container.current!, {
      automaticLayout: true,
      fixedOverflowWidgets: true,
      fontFamily: "'Geist Mono Variable', ui-monospace, monospace",
      fontSize: 12.5,
      lineHeight: 20,
      minimap: { enabled: false },
      padding: { top: 10, bottom: 10 },
      renderLineHighlight: 'line',
      renderLineHighlightOnlyWhenFocus: true,
      scrollBeyondLastLine: false,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
      stickyScroll: { enabled: false },
      tabSize: 2,
      unicodeHighlight: { ambiguousCharacters: false },
      occurrencesHighlight: 'off',
      links: false,
    });
    created.onDidChangeModelContent(() => {
      const text = created.getValue();
      if (text !== latest.current.value) latest.current.onChange?.(text);
    });
    editor.current = created;
    latest.current.onReady?.(created);
    return () => {
      support.current?.dispose();
      support.current = undefined;
      latest.current.onReady?.(null);
      editor.current = null;
      created.getModel()?.dispose();
      created.dispose();
    };
  }, []);

  useEffect(() => {
    if (!variables) return;
    support.current ??= supportVariables(editor.current!);
    support.current.update(variables);
  }, [variables]);

  useEffect(() => {
    monaco.editor.setTheme(isDark ? 'postbox-dark' : 'postbox-light');
  }, [isDark]);

  useEffect(() => {
    editor.current?.updateOptions({ readOnly, wordWrap: wrap ? 'on' : 'off', ariaLabel: label, domReadOnly: readOnly });
  }, [readOnly, wrap, label]);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (model) monaco.editor.setModelLanguage(model, language);
  }, [language]);

  useEffect(() => {
    if (editor.current && editor.current.getValue() !== value) editor.current.setValue(value);
  }, [value]);

  return (
    <div
      ref={container}
      aria-label={label}
      role="group"
      className={cn('min-h-0 min-w-0 flex-1 overflow-hidden', className)}
    />
  );
}
