'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/lib/utils';

export function Modal({
  title,
  close,
  children,
  drawer = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  drawer?: boolean;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed z-50 w-full max-w-md overflow-auto bg-cream p-5 shadow-xl',
            drawer
              ? 'inset-y-0 right-0'
              : 'left-1/2 top-1/2 max-h-[90dvh] w-[94vw] -translate-x-1/2 -translate-y-1/2 rounded-3xl',
          )}
        >
          <div className="row mb-4">
            <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button size="icon" variant="outline" aria-label="Close">
                <X size={18} />
              </Button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
