'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Menu, X } from 'lucide-react';
import { AppLogoImage } from '@/components/landing/brand-mark';
import { NAV_GROUPS, findActiveNav } from './nav-presentation';
import { countPendingApprovals } from '@/lib/approval-inbox';
import { ownerStatus } from '@/lib/owner-users';
import { cn } from '@/lib/utils';

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="CreatorOS — ke Dashboard"
    >
      <AppLogoImage className="h-8 w-8 rounded-md" iconClassName="h-4 w-4" />
      {!collapsed && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[15px] font-semibold tracking-tight text-foreground">
            CreatorOS
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">
            Studio kreator pribadi
          </span>
        </span>
      )}
    </Link>
  );
}

function NavList({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? '';
  const searchParams = useSearchParams();
  const activeHref = findActiveNav(pathname, searchParams?.toString() ?? '')?.item.href;
  const navRef = useRef<HTMLElement>(null);
  const [approvalCount, setApprovalCount] = useState(0);
  const [isOwner, setIsOwner] = useState(false);
  const [newUserCount, setNewUserCount] = useState(0);

  // Badge jumlah menunggu di menu Approval, diperbarui berkala.
  // Menu Pengguna + badge pendaftar baru hanya untuk pemilik.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      countPendingApprovals()
        .then((n) => {
          if (!cancelled) setApprovalCount(n);
        })
        .catch(() => undefined);
      ownerStatus()
        .then((s) => {
          if (!cancelled) {
            setIsOwner(s.isOwner);
            setNewUserCount(s.newCount);
          }
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pathname]);

  // Menu aktif selalu digeser ke posisi terlihat di dalam sidebar
  // (desktop maupun drawer mobile), tanpa menggeser halaman utama.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !activeHref) return;
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const navRect = nav.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (activeRect.top < navRect.top || activeRect.bottom > navRect.bottom) {
      nav.scrollTop +=
        activeRect.top - navRect.top - nav.clientHeight / 2 + activeRect.height / 2;
    }
  }, [activeHref]);

  return (
    <nav
      ref={navRef}
      aria-label="Navigasi utama"
      className="sidebar-scroll min-h-0 flex-1 px-3 pb-4 pt-1"
    >
      {NAV_GROUPS.map((group, groupIdx) => (
        <div key={group.title} className={groupIdx > 0 ? 'mt-5' : undefined}>
          {!collapsed ? (
            <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {group.title}
            </p>
          ) : (
            groupIdx > 0 && <div className="mx-2 mb-3 border-t border-border" aria-hidden />
          )}
          {group.subGroups.map((sub) => (
            <div key={sub.title || group.title} className="mt-1 first:mt-0">
              {!collapsed && sub.title && (
                <p className="px-2.5 pb-0.5 pt-2 text-xs font-medium text-muted-foreground/80">
                  {sub.title}
                </p>
              )}
              <ul className="space-y-0.5">
                {sub.items
                  .filter((item) => (item.href !== '/dashboard/users' && item.href !== '/dashboard/billing') || isOwner)
                  .map((item) => {
                  const isActive = item.href === activeHref;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        aria-label={collapsed ? item.label : undefined}
                        className={cn(
                          'relative flex min-h-10 items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9',
                          collapsed && 'justify-center px-0',
                          isActive
                            ? 'bg-primary/10 font-semibold text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.25)]'
                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                        )}
                      >
                        {isActive && (
                          <span
                            aria-hidden
                            className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-primary"
                          />
                        )}
                        <item.icon
                          className={cn('h-4 w-4 shrink-0', isActive && 'text-primary')}
                          aria-hidden
                        />
                        {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                        {item.href === '/dashboard/approval' && approvalCount > 0 && (
                          <span
                            aria-label={`${approvalCount} menunggu approval`}
                            className={cn(
                              'shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold leading-none text-primary-foreground',
                              collapsed && 'absolute right-1 top-1 px-1',
                            )}
                          >
                            {approvalCount > 99 ? '99+' : approvalCount}
                          </span>
                        )}
                        {item.href === '/dashboard/users' && newUserCount > 0 && (
                          <span
                            aria-label={`${newUserCount} pengguna baru`}
                            className={cn(
                              'shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold leading-none text-primary-foreground',
                              collapsed && 'absolute right-1 top-1 px-1',
                            )}
                          >
                            {newUserCount > 99 ? '99+' : newUserCount}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="border-t border-border px-5 py-3.5">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Mode pribadi. Pekerjaan AI dikerjakan Muse lewat antrean AI Studio.
      </p>
      <Link
        href="/dashboard/ai-studio"
        onClick={onNavigate}
        className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
      >
        Lihat antrean AI Studio
      </Link>
    </div>
  );
}

export default function DashboardSidebar() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('sidebar-collapsed');
    if (stored) setCollapsed(stored === 'true');
  }, []);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('sidebar-collapsed', String(next));
  };

  return (
    <>
      <aside
        className={cn(
          'sticky top-0 z-30 hidden h-[100dvh] shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-border px-4',
            collapsed ? 'justify-center px-2' : 'justify-between',
          )}
        >
          <Brand collapsed={collapsed} />
          {!collapsed && (
            <button
              type="button"
              onClick={toggle}
              aria-label="Ciutkan sidebar"
              title="Ciutkan sidebar"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>

        <NavList collapsed={collapsed} />

        {collapsed ? (
          <div className="flex shrink-0 justify-center border-t border-border py-3">
            <button
              type="button"
              onClick={toggle}
              aria-label="Lebarkan sidebar"
              title="Lebarkan sidebar"
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ) : (
          <SidebarFooter />
        )}
      </aside>

      <MobileSidebar />
    </>
  );
}

function MobileSidebar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Tutup drawer setiap berpindah halaman.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open ]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Buka menu navigasi"
        aria-expanded={open}
        className="fixed left-3 top-1.5 z-40 flex h-11 w-11 items-center justify-center rounded-md border border-border bg-card text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-black/60 lg:hidden"
              aria-hidden
            />
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              aria-label="Menu navigasi"
              className="fixed left-0 top-0 z-50 flex h-[100dvh] w-[min(18rem,85vw)] flex-col border-r border-border bg-card shadow-xl lg:hidden"
            >
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
                <Brand />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Tutup menu navigasi"
                  className="flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-5 w-5" aria-hidden />
                </button>
              </div>
              <NavList onNavigate={() => setOpen(false)} />
              <SidebarFooter onNavigate={() => setOpen(false)} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
