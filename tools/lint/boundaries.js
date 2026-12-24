import { builtinModules } from 'node:module';

const NODE = `(node:.*|(${builtinModules.filter((name) => !name.startsWith('_')).join('|')})(/.*)?)`;

/** Only imports that match one of `allowed` pass. Relative imports cannot leave the folder. */
function only(files, allowed, message) {
  const regex = `^(?!(${['\\./(?!.*\\.\\./).*', ...allowed].join('|')})$)`;
  return restrict(files, [{ regex, message }]);
}

function restrict(files, patterns) {
  return {
    files,
    rules: {
      'no-restricted-imports': ['error', { patterns }],
      // The rule above does not see imports that are made while the program runs.
      'no-restricted-syntax': [
        'error',
        ...patterns.map(({ regex, message }) => ({
          selector: `ImportExpression[source.value=/${regex.replaceAll('/', '\\/')}/]`,
          message,
        })),
        { selector: 'ImportExpression:not([source.type="Literal"])', message: 'Import a fixed module name.' },
        { selector: 'CallExpression[callee.name="require"]', message: 'Use an import.' },
      ],
    },
  };
}

/** The dependency rules of the plan. `boundaries.test.ts` checks that each of them works. */
export const boundaries = [
  only(
    ['packages/core/src/**'],
    ['zod'],
    'core is pure: it imports no Node modules, no Electron, no UI and no other package.',
  ),
  only(
    ['packages/http-engine/src/**'],
    ['@postbox/core', 'undici', 'tough-cookie', NODE],
    'http-engine imports only core and its network libraries. It works without Electron, the UI and storage.',
  ),
  only(
    ['packages/runner/src/**'],
    ['@postbox/core', '@postbox/http-engine'],
    'runner imports only core and http-engine. It works without Electron, the UI and storage.',
  ),
  only(
    ['packages/storage/src/**'],
    ['@postbox/core', 'better-sqlite3', 'zod', NODE],
    'storage imports only core and SQLite. It works without Electron and the UI.',
  ),
  only(
    ['apps/desktop/src/shared/**'],
    ['@postbox/core', 'zod'],
    'The IPC contract is shared with the UI, so it imports only core.',
  ),
  restrict(
    ['apps/desktop/src/renderer/**'],
    [
      {
        regex: `^(electron(/.*)?|undici|better-sqlite3|${NODE}|@postbox/(?!core$).*|(\\.\\./)+(main|preload)/.*)$`,
        message: 'The UI imports only core and the IPC contract. Reach everything else through window.postbox.',
      },
    ],
  ),
  restrict(
    ['apps/desktop/src/{main,preload}/**'],
    [
      {
        regex: '^(react(-dom)?(/.*)?|@/.*|(\\.\\./)+renderer/.*)$',
        message: 'The main process does not import the UI.',
      },
    ],
  ),
];
