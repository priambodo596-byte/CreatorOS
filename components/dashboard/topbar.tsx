"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { ChevronRight, HelpCircle, LogOut, Plus, Settings as SettingsIcon, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CommandPalette } from "./command-palette";
import { findActiveNav } from "./nav-presentation";
import { OPEN_COPILOT_EVENT } from "./ai-copilot";
import { useAuth } from "@/lib/auth-context";
import { toast } from "sonner";

// Formulir ide sederhana hanya dimuat saat dibuka: Rio memasukkan ide,
// agen pipeline mengerjakan sisanya sampai review di menu Approval.
const NewVideoIdeaDialog = dynamic(
  () => import("./new-video-idea-dialog").then((m) => m.NewVideoIdeaDialog),
  { ssr: false },
);

function Breadcrumb() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const active = findActiveNav(pathname, searchParams?.toString() ?? "");

  if (!active) {
    return <span className="truncate text-sm font-medium text-foreground">CreatorOS</span>;
  }

  const crumbs = [active.groupTitle, active.subGroupTitle].filter(Boolean);
  const isDashboardHome = active.item.href === "/dashboard";

  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
      {!isDashboardHome && (
        <>
          <Link
            href="/dashboard"
            className="hidden shrink-0 text-muted-foreground transition-colors hover:text-foreground md:inline"
          >
            Dashboard
          </Link>
          <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground/60 md:block" aria-hidden />
          {crumbs.map((crumb) => (
            <span key={crumb} className="hidden shrink-0 items-center gap-1.5 lg:flex">
              <span className="text-muted-foreground">{crumb}</span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" aria-hidden />
            </span>
          ))}
        </>
      )}
      <span aria-current="page" className="truncate font-medium text-foreground">
        {active.item.label}
      </span>
    </nav>
  );
}

export function DashboardTopbar() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [ideaOpen, setIdeaOpen] = useState(false);

  const handleSignOut = async () => {
    await signOut();
    toast.success("Sudah keluar. Sampai jumpa lagi.");
    router.push("/auth/sign-in");
  };

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const fullName =
    typeof meta.full_name === "string" && meta.full_name.trim() ? meta.full_name.trim() : null;
  const avatarUrl =
    typeof meta.avatar_url === "string" && meta.avatar_url.trim() ? meta.avatar_url.trim() : null;
  const userName = fullName || user?.email?.split("@")[0] || "Pengguna";
  const initials = userName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-card pl-16 pr-3 sm:gap-3 sm:pr-4 lg:px-6">
      <div className="min-w-0 flex-1">
        <Breadcrumb />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <CommandPalette />

        <Button
          size="sm"
          className="flex h-11 px-2.5 sm:h-9 sm:px-3"
          onClick={() => setIdeaOpen(true)}
          title="Video baru: tulis ide, agen yang mengerjakan"
        >
          <Plus className="mr-1 h-4 w-4 sm:mr-1.5" aria-hidden />
          Video baru
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="hidden h-9 lg:flex"
          onClick={() => window.dispatchEvent(new Event(OPEN_COPILOT_EVENT))}
          title="Buka AI Copilot (antrean Muse)"
        >
          <Sparkles className="mr-1.5 h-4 w-4 text-primary" aria-hidden />
          AI Copilot
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Menu pengguna ${userName}`}
              className="flex h-11 items-center gap-2 rounded-md border border-border bg-background p-1 pr-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
            >
              <Avatar className="h-7 w-7">
                {avatarUrl && <AvatarImage src={avatarUrl} alt={userName} />}
                <AvatarFallback className="bg-muted text-xs font-medium text-foreground">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span className="hidden max-w-[10rem] truncate text-sm font-medium xl:block">
                {userName}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{userName}</p>
                <p className="break-all text-xs font-normal text-muted-foreground">{user?.email}</p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/dashboard/settings")}>
              <SettingsIcon className="mr-2 h-4 w-4" aria-hidden /> Profil &amp; Pengaturan
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/dashboard/help")}>
              <HelpCircle className="mr-2 h-4 w-4" aria-hidden /> Bantuan
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleSignOut} className="text-destructive focus:text-destructive">
              <LogOut className="mr-2 h-4 w-4" aria-hidden /> Keluar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {ideaOpen && <NewVideoIdeaDialog onClose={() => setIdeaOpen(false)} />}
    </header>
  );
}
