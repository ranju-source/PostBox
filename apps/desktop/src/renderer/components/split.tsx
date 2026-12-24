import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface SplitProps {
  direction: 'row' | 'column';
  first: ReactNode;
  second: ReactNode;
  /** Share of the first pane, from 0 to 1. */
  initial: number;
  minFirst: number;
  minSecond: number;
  label: string;
}

/** Two panes with a divider that works with the pointer and the arrow keys. */
export function Split({ direction, first, second, initial, minFirst, minSecond, label }: SplitProps) {
  const container = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(initial);
  const isRow = direction === 'row';

  const resizeTo = (next: number) => {
    const box = container.current!.getBoundingClientRect();
    const size = isRow ? box.width : box.height;
    setShare(Math.min(Math.max(next, minFirst / size), 1 - minSecond / size));
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = container.current!.getBoundingClientRect();
    resizeTo(
      isRow ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height,
    );
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -0.03, ArrowUp: -0.03, ArrowRight: 0.03, ArrowDown: 0.03 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    resizeTo(share + step);
  };

  return (
    <div ref={container} className={cn('flex min-h-0 min-w-0 flex-1', isRow ? 'flex-row' : 'flex-col')}>
      <div className="flex min-h-0 min-w-0" style={{ flex: `${share} 1 0px` }}>
        {first}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation={isRow ? 'vertical' : 'horizontal'}
        aria-valuenow={Math.round(share * 100)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        className={cn(
          'group relative z-10 flex shrink-0 items-center justify-center outline-none',
          isRow ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize',
        )}
      >
        <span
          className={cn(
            'bg-border group-hover:bg-primary/60 group-focus-visible:bg-primary rounded-full transition-colors',
            isRow ? 'h-10 w-0.75' : 'h-0.75 w-10',
          )}
        />
      </div>
      <div className="flex min-h-0 min-w-0" style={{ flex: `${1 - share} 1 0px` }}>
        {second}
      </div>
    </div>
  );
}
