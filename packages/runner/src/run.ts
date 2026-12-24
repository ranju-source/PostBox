import {
  createExpander,
  fillRequest,
  findVariables,
  mergeVariables,
  type ExecutionError,
  type ResolvedRequest,
  type VariableProblem,
  type VariableSource,
} from '@postbox/core';
import type { EngineResult, HttpEngine } from '@postbox/http-engine';

export interface RunOptions {
  engine: Pick<HttpEngine, 'execute'>;
  /** The variables of every scope that applies. Their order does not matter. */
  sources: readonly VariableSource[];
  signal?: AbortSignal;
}

export interface RunOutcome {
  /** What was sent, with its variables filled in. Rows that used a secret variable are marked as secret. */
  request: ResolvedRequest;
  result: EngineResult;
  problems: VariableProblem[];
}

/** The one path that every request takes to the network, whoever starts it. */
export async function run(definition: ResolvedRequest, options: RunOptions): Promise<RunOutcome> {
  const { request, problems } = fillRequest(definition, createExpander(mergeVariables(options.sources)));
  const result = await options.engine.execute(request, options.signal ? { signal: options.signal } : {});
  if (result.error) result.error = explain(result.error, request.url, problems);
  return { request, result, problems };
}

/** An address that still holds `{{name}}` is the likely reason why no server was found. */
function explain(error: ExecutionError, url: string, problems: readonly VariableProblem[]): ExecutionError {
  if (!['invalid-request', 'dns', 'connection'].includes(error.kind)) return error;
  const left = new Set(findVariables(url).map((token) => token.name));
  const names = problems.filter(({ name }) => left.has(name)).map(({ name }) => `{{${name}}}`);
  if (names.length === 0) return error;
  const verb = names.length === 1 ? 'has' : 'have';
  return {
    ...error,
    hint: `${names.join(' and ')} ${verb} no value here. Check the name and the selected environment.`,
  };
}
