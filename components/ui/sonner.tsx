'use client';

import { useTheme } from 'next-themes';
import { Toaster as Sonner } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'light' } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            'group toast rounded-lg group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-md',
          title: 'group-[.toast]:text-sm group-[.toast]:font-semibold',
          description:
            'group-[.toast]:text-sm group-[.toast]:leading-relaxed group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:min-h-9 group-[.toast]:rounded-md group-[.toast]:bg-primary group-[.toast]:px-3 group-[.toast]:font-medium group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:min-h-9 group-[.toast]:rounded-md group-[.toast]:bg-secondary group-[.toast]:px-3 group-[.toast]:font-medium group-[.toast]:text-secondary-foreground',
          closeButton:
            'group-[.toast]:border-border group-[.toast]:bg-card group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
