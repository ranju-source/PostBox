export function methodTone(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'text-tone-green';
    case 'POST':
      return 'text-tone-blue';
    case 'PUT':
      return 'text-tone-amber';
    case 'PATCH':
      return 'text-tone-violet';
    case 'DELETE':
      return 'text-tone-rose';
    default:
      return 'text-tone-slate';
  }
}

export function statusTone(status: number | null | undefined): string {
  if (status === null || status === undefined) return 'text-tone-rose';
  if (status < 300) return 'text-tone-green';
  if (status < 400) return 'text-tone-blue';
  if (status < 500) return 'text-tone-amber';
  return 'text-tone-rose';
}
