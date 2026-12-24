import {
  createExpander,
  DYNAMIC_VARIABLES,
  dynamicVariable,
  MASK,
  type VariableLookup,
  type VariableProblem,
  type VariableScope,
} from '@postbox/core';
import { createContext, useContext } from 'react';

const NOTHING: VariableLookup = new Map();

/** The variables that apply to the fields below. */
export const VariableContext = createContext<VariableLookup>(NOTHING);
export const useVariablesHere = () => useContext(VariableContext);

const SCOPE_NAMES: Record<VariableScope, string> = {
  global: 'Globals',
  collection: 'Collection',
  environment: 'Environment',
  data: 'Data file',
  local: 'Script',
};

/** Such as `Environment “Staging”`. */
export function describeSource({ scope, source }: { scope: VariableScope; source: string }): string {
  return scope === 'global' ? SCOPE_NAMES.global : `${SCOPE_NAMES[scope]} “${source}”`;
}

export function describeProblem({ name, kind }: VariableProblem): string {
  switch (kind) {
    case 'missing':
      return `{{${name}}} is not defined`;
    case 'no-value':
      return `{{${name}}} has no value`;
    case 'circular':
      return `{{${name}}} refers to itself`;
    case 'too-long':
      return `{{${name}}} is too long to fill in`;
  }
}

export interface VariablePreview {
  name: string;
  /** The value as it will be sent, with secrets masked. Undefined when there is none. */
  value: string | undefined;
  source: string | undefined;
  overrides: string[];
  problem: string | undefined;
}

export function previewVariable(name: string, lookup: VariableLookup): VariablePreview {
  const dynamic = dynamicVariable(name);
  if (dynamic) {
    return {
      name,
      value: undefined,
      source: `${dynamic.description}, new each time it is used`,
      overrides: [],
      problem: undefined,
    };
  }
  const entry = lookup.get(name);
  const { text, problems } = createExpander(lookup, { maskSecrets: true })(`{{${name}}}`);
  const [problem] = problems;
  return {
    name,
    value: !entry || entry.value === null || problem?.name === name ? undefined : entry.isSecret ? MASK : text,
    source: entry && describeSource(entry),
    overrides: entry?.overrides.map(describeSource) ?? [],
    problem: problem && describeProblem(problem),
  };
}

export interface VariableSuggestion {
  name: string;
  detail: string;
  source: string;
}

/** The name that is being typed at the end of `before`, if any. */
export function nameBeingTyped(before: string): string | undefined {
  return /\{\{([^{}\r\n]*)$/.exec(before)?.[1];
}

/** Names that contain what was typed. Those that start with it come first. */
export function suggestVariables(typed: string, lookup: VariableLookup): VariableSuggestion[] {
  const all = [
    ...[...lookup.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((entry) => ({
        name: entry.key,
        detail: previewVariable(entry.key, lookup).value ?? 'No value',
        source: describeSource(entry),
      })),
    ...DYNAMIC_VARIABLES.map(({ name, description }) => ({ name, detail: description, source: 'Generated' })),
  ];
  const wanted = typed.trim().toLowerCase();
  const starts = all.filter(({ name }) => name.toLowerCase().startsWith(wanted));
  const contains = all.filter(
    ({ name }) => !starts.some((s) => s.name === name) && name.toLowerCase().includes(wanted),
  );
  return [...starts, ...contains];
}
