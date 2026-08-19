import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

type SlideOverProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
};

export function SlideOver({ open, onOpenChange, title, children }: SlideOverProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content
          className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col shadow-2xl outline-none"
          style={{ background: 'var(--bg-panel)', borderLeft: '1px solid var(--border)' }}
        >
          <div
            className="flex items-center justify-between px-4 py-3"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <Dialog.Title
              className="text-sm font-semibold uppercase tracking-wide"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="rounded px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2"
              style={{ color: 'var(--text-secondary)', outlineColor: 'var(--signal)' }}
            >
              ✕
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto p-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
