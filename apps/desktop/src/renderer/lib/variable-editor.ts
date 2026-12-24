import { findVariables, formatJsonTemplate, type VariableLookup } from '@postbox/core';
import { monaco } from './monaco.ts';
import { nameBeingTyped, previewVariable, suggestVariables, type VariablePreview } from './variables.ts';

type Editor = monaco.editor.IStandaloneCodeEditor;
type Model = monaco.editor.ITextModel;

const LANGUAGES = ['json', 'xml', 'plaintext', 'html', 'javascript', 'graphql'];

/** Only editors whose text is filled in before it is sent are in here. */
const lookups = new Map<Model, VariableLookup>();

export interface VariableSupport {
  update(lookup: VariableLookup): void;
  dispose(): void;
}

/** Marks `{{variables}}` in an editor, and turns on their preview and suggestions. */
export function supportVariables(editor: Editor): VariableSupport {
  const model = editor.getModel()!;
  const decorations = editor.createDecorationsCollection();
  lookups.set(model, new Map());

  const mark = () => {
    const lookup = lookups.get(model)!;
    decorations.set(
      findVariables(model.getValue()).map(({ name, start, end }) => ({
        range: monaco.Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end)),
        options: {
          inlineClassName: `variable-mark${previewVariable(name, lookup).problem === undefined ? '' : ' has-problem'}`,
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      })),
    );
  };
  const listener = model.onDidChangeContent(mark);
  return {
    update: (lookup) => {
      lookups.set(model, lookup);
      mark();
    },
    dispose: () => {
      listener.dispose();
      lookups.delete(model);
    },
  };
}

monaco.languages.registerCompletionItemProvider(LANGUAGES, {
  triggerCharacters: ['{', '$'],
  provideCompletionItems: (model, position) => {
    const lookup = lookups.get(model);
    const line = model.getLineContent(position.lineNumber);
    const typed = nameBeingTyped(line.slice(0, position.column - 1));
    if (!lookup || typed === undefined) return { suggestions: [] };
    const rest = /^[^{}]*\}\}/.exec(line.slice(position.column - 1))?.[0].length ?? 0;
    const start = position.column - typed.length;
    return {
      suggestions: suggestVariables('', lookup).map(({ name, detail, source }, index) => ({
        label: { label: name, description: source },
        kind: monaco.languages.CompletionItemKind.Variable,
        detail,
        filterText: name,
        sortText: String(index).padStart(6, '0'),
        insertText: `${name}}}`,
        range: {
          insert: new monaco.Range(position.lineNumber, start, position.lineNumber, position.column),
          replace: new monaco.Range(position.lineNumber, start, position.lineNumber, position.column + rest),
        },
      })),
    };
  },
});

monaco.languages.registerHoverProvider(LANGUAGES, {
  provideHover: (model, position) => {
    const lookup = lookups.get(model);
    if (!lookup) return null;
    const at = position.column - 1;
    const token = findVariables(model.getLineContent(position.lineNumber)).find(
      ({ start, end }) => at >= start && at < end,
    );
    if (!token) return null;
    return {
      range: new monaco.Range(position.lineNumber, token.start + 1, position.lineNumber, token.end + 1),
      contents: describe(previewVariable(token.name, lookup)),
    };
  },
});

/** Values are shown as code, so that nothing in them is read as Markdown. */
function describe({ name, value, source, overrides, problem }: VariablePreview): monaco.IMarkdownString[] {
  const fence = '`'.repeat(Math.max(3, ...[...(value ?? '').matchAll(/`+/g)].map(([run]) => run.length + 1)));
  const code = (text: string) => ({ value: `${fence}text\n${text}\n${fence}` });
  return [
    code(value === undefined ? name : value === '' ? `${name} (empty text)` : `${name} = ${value}`),
    ...(source ? [code(source)] : []),
    ...(overrides.length > 0 ? [code(`Used instead of ${overrides.join(', ')}`)] : []),
    ...(problem ? [code(`${problem}. It is sent as typed.`)] : []),
  ];
}

// `{"id": {{id}}}` is fine once its variables are filled in, so it is not marked as broken.
monaco.editor.onDidChangeMarkers((changed) => {
  for (const uri of changed) {
    const model = monaco.editor.getModel(uri);
    if (!model || !lookups.has(model) || model.getLanguageId() !== 'json') continue;
    if (monaco.editor.getModelMarkers({ resource: uri, owner: 'json' }).length === 0) continue;
    const text = model.getValue();
    if (findVariables(text).length > 0 && formatJsonTemplate(text) !== undefined) {
      monaco.editor.setModelMarkers(model, 'json', []);
    }
  }
});
