"use client";

import { useState } from "react";
import {
  Bell,
  Sparkles,
  Plus,
  LogOut,
  User,
  Settings as SettingsIcon,
  CreditCard,
} from "lucide-react";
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
import dynamic from "next/dynamic";

// Wizard hanya dimuat saat dibuka (P2 code-splitting): komponen ini besar
// dan sebelumnya ikut bundle First Load semua halaman dashboard.
const NewVideoWizard = dynamic(
  () => import("./new-video-wizard").then((m) => m.NewVideoWizard),
  { ssr: false },
);
import { OPEN_COPILOT_EVENT } from "./ai-copilot";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export function DashboardTopbar() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [wizardOpen, setWizardOpen] = useState(false);

  const handleSignOut = async () => {
    await signOut();
    toast.success("Signed out successfully");
    router.push("/auth/sign-in");
  };

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const fullName =
    typeof meta.full_name === "string" && meta.full_name.trim() ? meta.full_name.trim() : null;
  const avatarUrl =
    typeof meta.avatar_url === "string" && meta.avatar_url.trim() ? meta.avatar_url.trim() : null;
  const userName = fullName || user?.email?.split("@")[0] || "User";
  const initials = userName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-border/50 glass-strong pl-16 pr-3 sm:gap-4 sm:pr-4 lg:px-6">
      <div className="flex items-center gap-3">
        <span className="hidden truncate text-sm text-muted-foreground lg:block">
          Welcome back,{" "}
          <span className="font-medium text-foreground">{userName}</span>
        </span>
      </div>

      <div className="flex items-center gap-2 md:gap-3">
        <CommandPalette />

        <Button
          size="sm"
          className="hidden bg-gradient-to-r from-primary to-accent text-white hover:opacity-90 sm:flex"
          onClick={() => setWizardOpen(true)}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          New Video
        </Button>

        {/* Notifications */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="relative flex h-11 w-11 items-center justify-center rounded-lg glass transition-colors hover:text-primary sm:h-9 sm:w-9"
              title="Notifikasi belum tersedia"
            >
              <Bell className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[min(20rem,calc(100vw-2rem))]">
            <DropdownMenuLabel>Notifications</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <div className="px-2 py-3 text-sm text-muted-foreground">
              Sistem notifikasi belum tersedia, jadi tidak ada notifikasi yang
              ditampilkan di sini.
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* AI Copilot button */}
        <Button
          variant="outline"
          size="sm"
          className="hidden lg:flex"
          onClick={() => window.dispatchEvent(new Event(OPEN_COPILOT_EVENT))}
          title="Buka AI Copilot (antrean Muse)"
        >
          <Sparkles className="mr-1.5 h-4 w-4 text-primary" />
          AI Copilot
        </Button>

        {/* User menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2 rounded-lg glass p-1 pr-2 transition-colors hover:text-primary">
              <Avatar className="h-7 w-7">
                {avatarUrl && <AvatarImage src={avatarUrl} alt={userName} />}
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <span className="hidden max-w-[10rem] truncate text-sm font-medium xl:block">
                {userName}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <div>
                <p className="text-sm font-medium">{userName}</p>
                <p className="break-all text-xs text-muted-foreground">{user?.email}</p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => router.push("/dashboard/settings")}
            >
              <User className="mr-2 h-4 w-4" /> Profile
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => router.push("/dashboard/settings")}
            >
              <SettingsIcon className="mr-2 h-4 w-4" /> Settings
            </DropdownMenuItem>
            <DropdownMenuItem disabled title="Billing belum ada — CreatorOS masih mode pribadi">
              <CreditCard className="mr-2 h-4 w-4" /> Billing (belum ada)
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/dashboard/help")}>
              Help &amp; Support
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={handleSignOut}
              className="text-destructive"
            >
              <LogOut className="mr-2 h-4 w-4" /> Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {wizardOpen && <NewVideoWizard onClose={() => setWizardOpen(false)} />}
    </header>
  );
}
