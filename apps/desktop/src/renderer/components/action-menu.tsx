import type { LucideIcon } from 'lucide-react';
import { Fragment, useRef, type ReactElement } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  run: () => void;
  destructive?: boolean;
  /** Draws a line above it. */
  startsGroup?: boolean;
}

interface ActionMenuProps {
  actions: readonly MenuAction[];
  /** The button that opens the menu, or the area that opens it with a right click. */
  children: ReactElement;
}

/** An action often moves the focus, for example into a name field, so it waits until the menu is gone. */
function useAfterClose() {
  const chosen = useRef<(() => void) | undefined>(undefined);
  return {
    choose: (action: MenuAction) => (chosen.current = action.run),
    onCloseAutoFocus: (event: Event) => {
      const run = chosen.current;
      chosen.current = undefined;
      if (!run) return;
      event.preventDefault();
      run();
    },
  };
}

export function ButtonMenu({ actions, children }: ActionMenuProps) {
  const { choose, onCloseAutoFocus } = useAfterClose();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-48"
        onCloseAutoFocus={onCloseAutoFocus}
        onClick={(event) => event.stopPropagation()}
      >
        {actions.map((action) => (
          <Fragment key={action.label}>
            {action.startsGroup && <DropdownMenuSeparator />}
            <DropdownMenuItem
              variant={action.destructive ? 'destructive' : 'default'}
              onSelect={() => choose(action)}
              className="text-xs"
            >
              <action.icon className="size-3.5" />
              {action.label}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RightClickMenu({ actions, children }: ActionMenuProps) {
  const { choose, onCloseAutoFocus } = useAfterClose();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        className="w-48"
        onCloseAutoFocus={onCloseAutoFocus}
        onClick={(event) => event.stopPropagation()}
      >
        {actions.map((action) => (
          <Fragment key={action.label}>
            {action.startsGroup && <ContextMenuSeparator />}
            <ContextMenuItem
              variant={action.destructive ? 'destructive' : 'default'}
              onSelect={() => choose(action)}
              className="text-xs"
            >
              <action.icon className="size-3.5" />
              {action.label}
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}
