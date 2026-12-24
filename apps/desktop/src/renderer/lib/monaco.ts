import 'monaco-editor/features/bracketMatching/register.js';
import 'monaco-editor/features/clipboard/register.js';
import 'monaco-editor/features/codicon/register.js';
import 'monaco-editor/features/comment/register.js';
import 'monaco-editor/features/contextmenu/register.js';
import 'monaco-editor/features/find/register.js';
import 'monaco-editor/features/folding/register.js';
import 'monaco-editor/features/hover/register.js';
import 'monaco-editor/features/linesOperations/register.js';
import 'monaco-editor/features/multicursor/register.js';
import 'monaco-editor/features/suggest/register.js';
import 'monaco-editor/features/wordOperations/register.js';
import 'monaco-editor/languages/definitions/css/register.js';
import 'monaco-editor/languages/definitions/graphql/register.js';
import 'monaco-editor/languages/definitions/html/register.js';
import 'monaco-editor/languages/definitions/javascript/register.js';
import 'monaco-editor/languages/definitions/xml/register.js';
import { jsonDefaults } from 'monaco-editor/languages/features/json/register.js';
import * as monaco from 'monaco-editor/editor/editor.api.js';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';

self.MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : new EditorWorker()),
};

jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: false, schemas: [] });

const shared = { inherit: true, rules: [] };
monaco.editor.defineTheme('postbox-light', {
  ...shared,
  base: 'vs',
  colors: {
    'editor.background': '#ffffff',
    'editorGutter.background': '#ffffff',
    'editorLineNumber.foreground': '#9aa8a6',
    'editor.lineHighlightBackground': '#f2f7f5',
    'editor.selectionBackground': '#c3e4dd',
    'editorWidget.background': '#ffffff',
    'editorWidget.border': '#d5dedb',
    focusBorder: '#2b9184',
  },
});
monaco.editor.defineTheme('postbox-dark', {
  ...shared,
  base: 'vs-dark',
  colors: {
    'editor.background': '#192123',
    'editorGutter.background': '#192123',
    'editorLineNumber.foreground': '#5f7173',
    'editor.lineHighlightBackground': '#1f292b',
    'editor.selectionBackground': '#24544f',
    'editorWidget.background': '#212b2e',
    'editorWidget.border': '#364345',
    focusBorder: '#5cc4b4',
  },
});

export { monaco };
