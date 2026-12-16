'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Sparkles, Upload } from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { NAV_GROUPS } from './nav-presentation';

/**
 * Pencarian menu (Ctrl+K / Cmd+K). Isinya sama persis dengan sidebar —
 * semua item membuka halaman nyata, tidak ada aksi palsu.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  const navigate = (href: string) => {
    router.push(href);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Cari menu"
        title="Cari menu (Ctrl+K)"
        className="flex h-11 items-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="hidden lg:inline">Cari menu…</span>
        <kbd className="hidden items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium lg:inline-flex">
          Ctrl K
        </kbd>
      </button>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Cari menu atau halaman…" />
        <CommandList>
          <CommandEmpty>Tidak ada menu yang cocok.</CommandEmpty>
          <CommandGroup heading="Aksi cepat">
            <CommandItem onSelect={() => navigate('/dashboard/ai-studio?mode=chat')}>
              <Sparkles className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden />
              Mulai Chat AI
            </CommandItem>
            <CommandItem onSelect={() => navigate('/dashboard/publishing')}>
              <Upload className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden />
              Upload Video
            </CommandItem>
          </CommandGroup>
          {NAV_GROUPS.map((group) =>
            group.subGroups.map((sub) => (
              <CommandGroup
                key={`${group.title}-${sub.title}`}
                heading={sub.title ? `${group.title} · ${sub.title}` : group.title}
              >
                {sub.items.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${item.label} ${group.title} ${sub.title}`}
                    onSelect={() => navigate(item.href)}
                  >
                    <item.icon className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>{item.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )),
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}
