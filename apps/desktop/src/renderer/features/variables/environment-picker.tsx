import { Braces, Check, ChevronDown, Settings2 } from 'lucide-react';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useApp } from '@/stores/app-store';
import { useActiveEnvironment, useVariables } from '@/stores/variables-store';

/** Chooses whose variables the next request uses. */
export function EnvironmentPicker() {
  const environments = useVariables((state) => state.environments);
  const manage = useVariables((state) => state.manage);
  const updateSettings = useApp((state) => state.updateSettings);
  const active = useActiveEnvironment();
  return (
    <div className="mb-1.5 ml-auto flex shrink-0 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-label={`Environment: ${active?.name ?? 'none'}`}
            className="bg-card w-44 justify-between text-xs font-normal"
          >
            <span className={cn('truncate', !active && 'text-muted-foreground')}>
              {active?.name ?? 'No environment'}
            </span>
            <ChevronDown className="text-muted-foreground size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-96 w-60">
          {[null, ...environments].map((environment) => (
            <DropdownMenuItem
              key={environment?.id ?? ''}
              onSelect={() => updateSettings({ activeEnvironmentId: environment?.id ?? null })}
              className="text-xs"
            >
              <span className={cn('truncate', !environment && 'text-muted-foreground')}>
                {environment?.name ?? 'No environment'}
              </span>
              {(environment?.id ?? null) === (active?.id ?? null) && <Check className="ml-auto size-3.5" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => manage(active ? { scope: 'environment', id: active.id } : undefined)}
            className="text-xs"
          >
            <Settings2 className="size-3.5" />
            Manage environments…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Hint text="Variables">
        <Button variant="ghost" size="icon-sm" aria-label="Variables" onClick={() => manage()}>
          <Braces />
        </Button>
      </Hint>
    </div>
  );
}
