import type { ReactNode } from "react";
import { Bell } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { FranqosLogo } from "./franqos-logo";
import { BottomNav } from "./bottom-nav";
import { UnitSwitcher } from "./unit-switcher";
import { NotificationsBell } from "./notifications-bell";
import { TrialBanner } from "./trial-banner";
import type { Profile } from "@/hooks/use-profile";
import { useResumeSync } from "@/hooks/use-resume-sync";

export function MobileShell({
  profile,
  title,
  subtitle,
  unreadCount = 0,
  children,
}: {
  profile: Profile;
  title: string;
  subtitle?: string;
  unreadCount?: number;
  children: ReactNode;
}) {
  useResumeSync();
  const canSeeBellPopover = profile.role === "owner" || profile.role === "manager";
  return (
    <div className="min-h-screen bg-[oklch(0.98_0.01_240)] pb-[calc(6rem+env(safe-area-inset-bottom))]">
      <header className="bg-white border-b sticky top-0 z-30 pt-safe">
        <TrialBanner />
        <div className="mx-auto max-w-md grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FranqosLogo className="h-9 w-9 shrink-0 rounded-md" />
            <div className="leading-tight min-w-0">
              <div className="text-sm font-semibold truncate">{title}</div>
              {subtitle && <div className="text-[11px] text-muted-foreground truncate">{subtitle}</div>}
            </div>
          </div>
          {canSeeBellPopover ? (
            <NotificationsBell profile={profile} />
          ) : (
            <Link to="/notifications" className="relative p-2 text-muted-foreground shrink-0" aria-label="Avisos">
              <Bell size={20} />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </Link>
          )}
        </div>
        {profile.role === "owner" && (
          <div className="mx-auto max-w-md px-4 pb-2 flex justify-end">
            <UnitSwitcher profile={profile} />
          </div>
        )}
      </header>
      <main className="mx-auto max-w-md px-4 py-4 space-y-4">{children}</main>
      <BottomNav role={profile.role} />
    </div>
  );
}

