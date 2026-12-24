import { maskUrl, methodProblem } from '@postbox/core';
import { Check, ChevronDown, Save, SendHorizontal, Square } from 'lucide-react';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { VariableInput } from '@/components/variable-input';
import { run } from '@/lib/notify';
import { methodTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useCollections } from '@/stores/collections-store';
import { useTabs, type Tab } from '@/stores/tabs-store';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export function AddressBar({ tab }: { tab: Tab }) {
  const { edit, setUrl, send, cancel, save } = useTabs();
  const [isEditing, setIsEditing] = useState(false);
  const { method, url, query } = tab.request;

  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        run(send(tab.id));
      }}
    >
      <div className="bg-card focus-within:border-ring focus-within:ring-ring/40 flex min-w-0 flex-1 items-center rounded-lg border transition-shadow focus-within:ring-[3px]">
        <MethodPicker method={method} onChange={(next) => edit(tab.id, { method: next })} />
        <span className="bg-border h-5 w-px" />
        <VariableInput
          aria-label="Request URL"
          placeholder="Enter a URL, such as localhost:3000/users"
          // A name that is being entered in the sidebar keeps the focus.
          autoFocus={url === '' && useCollections.getState().renaming === null}
          // Credentials in the address are readable only while it is being edited.
          value={isEditing ? url : maskUrl(url, query)}
          onFocus={({ currentTarget }) => {
            const { selectionStart, selectionEnd, value } = currentTarget;
            const isAllSelected = value !== '' && selectionStart === 0 && selectionEnd === value.length;
            flushSync(() => setIsEditing(true));
            // Showing the real address would otherwise drop the selection that Tab makes.
            if (isAllSelected) currentTarget.select();
          }}
          onBlur={() => setIsEditing(false)}
          onValueChange={(value) => setUrl(tab.id, value)}
          className="placeholder:text-muted-foreground h-9.5 bg-transparent px-3 font-mono text-[12.5px] outline-none placeholder:font-sans"
        />
      </div>
      {tab.sending ? (
        <Button type="button" variant="outline" className="h-10 w-26" onClick={() => cancel(tab.id)}>
          <Square className="fill-current" /> Cancel
        </Button>
      ) : (
        <Button type="submit" className="h-10 w-26">
          Send <SendHorizontal />
        </Button>
      )}
      <Hint text={tab.itemId === null ? 'Save to a collection' : 'Save the changes'}>
        <Button
          type="button"
          variant="outline"
          className={cn('h-10', tab.changed && 'border-primary/60')}
          onClick={() => run(save(tab.id))}
        >
          <Save /> Save
        </Button>
      </Hint>
    </form>
  );
}

function MethodPicker({ method, onChange }: { method: string; onChange: (method: string) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const problem = custom === '' ? undefined : methodProblem(custom);
  const applyCustom = () => {
    if (custom === '' || problem) return;
    onChange(custom);
    setIsOpen(false);
  };
  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        setCustom(METHODS.includes(method) ? '' : method);
      }}
    >
      <DropdownMenuTrigger
        aria-label="Method"
        className="hover:bg-accent focus-visible:ring-ring/60 ml-1 flex h-8 max-w-36 items-center gap-1.5 rounded-md px-2.5 outline-none focus-visible:ring-2"
      >
        <span className={cn('truncate font-mono text-xs font-semibold', methodTone(method))}>{method}</span>
        <ChevronDown className="text-muted-foreground size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {METHODS.map((name) => (
          <DropdownMenuItem key={name} onSelect={() => onChange(name)}>
            <span className={cn('font-mono text-xs font-semibold', methodTone(name))}>{name}</span>
            {name === method && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className="p-1.5">
          <Input
            aria-label="Custom method"
            placeholder="Custom, then Enter"
            value={custom}
            spellCheck={false}
            aria-invalid={problem !== undefined}
            onChange={(event) => setCustom(event.target.value)}
            onKeyDown={(event) => {
              // Keeps the menu from treating letters as a search.
              if (event.key !== 'Escape') event.stopPropagation();
              if (event.key === 'Enter') applyCustom();
            }}
            className="h-7.5 font-mono text-xs md:text-xs"
          />
          {problem && <p className="text-destructive px-1 pt-1 text-[11px]">{problem}</p>}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
