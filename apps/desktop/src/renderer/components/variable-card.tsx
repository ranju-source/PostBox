import { TriangleAlert } from 'lucide-react';
import type { VariablePreview } from '@/lib/variables';

/** What `{{name}}` stands for: its value, where that comes from, and what is wrong with it. */
export function VariableCard({ preview }: { preview: VariablePreview }) {
  const { name, value, source, overrides, problem } = preview;
  return (
    <div className="max-w-80 space-y-1.5 px-3 py-2 text-xs">
      <p className="font-mono text-[11px] font-semibold break-all">{name}</p>
      {value !== undefined &&
        (value === '' ? (
          <p className="text-muted-foreground italic">Empty text</p>
        ) : (
          <p className="line-clamp-6 font-mono break-all whitespace-pre-wrap">{value}</p>
        ))}
      {source && <p className="text-muted-foreground">{source}</p>}
      {overrides.length > 0 && <p className="text-muted-foreground">Used instead of {overrides.join(', ')}</p>}
      {problem && (
        <p className="text-tone-amber flex items-start gap-1.5">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" />
          {problem}. It is sent as typed.
        </p>
      )}
    </div>
  );
}
