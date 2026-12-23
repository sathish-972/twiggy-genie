import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// shadcn/ui Button, adapted to the storefront's rounded controls.
const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold text-sm transition disabled:pointer-events-none disabled:opacity-55 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-[#d63e00] text-white hover:bg-[#bd3500]',
        outline: 'border border-line bg-white hover:bg-cream',
        ghost: 'hover:bg-orange-50 hover:text-accent',
        soft: 'bg-orange-100 text-accent hover:bg-orange-200',
        dark: 'bg-ink text-white hover:bg-stone-700',
      },
      size: {
        default: 'min-h-11 px-5 py-2',
        sm: 'min-h-9 px-4 py-1.5',
        icon: 'size-11',
        lg: 'min-h-13 px-7 py-3 text-base',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : 'button';
  return (
    <Component
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
