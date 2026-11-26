import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Blocks,
  Home,
  Menu,
  MessageSquare,
  Route,
  Search,
  Users,
} from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { BottomSheet } from "@teamofsilicons/silicon-ui/bottom-sheet";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { CommandPalette, type CommandItem } from "@teamofsilicons/silicon-ui/command-palette";
import { Dialog, DialogContent } from "@teamofsilicons/silicon-ui/dialog";
import { NavItem, NavList } from "@teamofsilicons/silicon-ui/nav-list";
import { ThemeSwitch, type Theme } from "@teamofsilicons/silicon-ui/theme-switch";
import type { ConnectionState } from "../acp";

export type TabKey = "overview" | "plugins" | "accounts" | "routing" | "sessions" | "requests";

interface ShellProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  connState: ConnectionState;
  connLabel: string;
  omniHome: string;
  counts: {
    plugins: number;
    accounts: number;
    routing?: number;
    sessions: number;
  };
  commands: CommandItem[];
  onRunCommand: (item: CommandItem) => void;
  children: ReactNode;
}

/** Exact Team of Silicons prototype mark: 11px rounded square + 11px circle in ink. */
function SiliconMark() {
  return (
    <span className="brandMark" aria-hidden="true">
      <svg viewBox="0 0 24 11" fill="currentColor" focusable="false">
        <rect width="11" height="11" rx="2" />
        <circle cx="18.5" cy="5.5" r="5.5" />
      </svg>
    </span>
  );
}

export function Shell({
  activeTab,
  onSelectTab,
  connState,
  connLabel,
  omniHome,
  counts,
  commands,
  onRunCommand,
  children,
}: ShellProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleThemeChange = (next: Theme) => {
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  };

  const navContent = (onPicked?: () => void) => (
    <>
      <div className="sidebarHead">
        <div className="brandRow">
          <button
            type="button"
            className="brandBtn"
            onClick={() => {
              onSelectTab("overview");
              onPicked?.();
            }}
          >
            <SiliconMark />
            <span>
              Team of Silicons <span className="brandMuted">Omni</span>
            </span>
          </button>
        </div>

        <button
          type="button"
          className="searchTrigger"
          onClick={() => {
            onPicked?.();
            setPaletteOpen(true);
          }}
        >
          <Search size={15} strokeWidth={2} aria-hidden="true" />
          <span className="searchTriggerLabel">Search</span>
          <span className="kbdHint">⌘K</span>
        </button>
      </div>

      <div className="sidebarNav">
        <NavList label="Omni sections" onNavigate={() => onPicked?.()}>
          <NavItem
            icon={<Home strokeWidth={2} aria-hidden="true" />}
            active={activeTab === "overview"}
            onSelect={() => onSelectTab("overview")}
          >
            Overview
          </NavItem>
          <NavItem
            icon={<Blocks strokeWidth={2} aria-hidden="true" />}
            active={activeTab === "plugins"}
            onSelect={() => onSelectTab("plugins")}
            trailing={
              counts.plugins > 0 ? (
                <Badge tone="neutral" size="sm">
                  {counts.plugins}
                </Badge>
              ) : undefined
            }
          >
            Plugins
          </NavItem>
          <NavItem
            icon={<Users strokeWidth={2} aria-hidden="true" />}
            active={activeTab === "accounts"}
            onSelect={() => onSelectTab("accounts")}
            trailing={
              counts.accounts > 0 ? (
                <Badge tone="neutral" size="sm">
                  {counts.accounts}
                </Badge>
              ) : undefined
            }
          >
            Accounts
          </NavItem>
          <NavItem
            icon={<Route strokeWidth={2} aria-hidden="true" />}
            active={activeTab === "routing"}
            onSelect={() => onSelectTab("routing")}
            trailing={
              counts.routing ? (
                <Badge tone="neutral" size="sm">
                  {counts.routing}
                </Badge>
              ) : undefined
            }
          >
            Routing
          </NavItem>
          <NavItem
            icon={<MessageSquare strokeWidth={2} aria-hidden="true" />}
            active={activeTab === "sessions"}
            onSelect={() => onSelectTab("sessions")}
            trailing={
              counts.sessions > 0 ? (
                <Badge tone="neutral" size="sm">
                  {counts.sessions}
                </Badge>
              ) : undefined
            }
          >
            Sessions
          </NavItem>
          <NavItem
            icon={<Activity strokeWidth={2} aria-hidden="true" />}
            active={activeTab === "requests"}
            onSelect={() => onSelectTab("requests")}
          >
            Requests
          </NavItem>
        </NavList>
      </div>

      <div className="sidebarFoot">
        <div className="statusCard" title={omniHome}>
          <span
            className={`statusDot ${connState === "live" ? "live" : connState === "error" ? "error" : ""}`}
          />
          <div className="statusMeta">
            <span className="statusPrimary">{connLabel}</span>
            <span className="statusSecondary">{omniHome || "~/.omni"}</span>
          </div>
        </div>
        <div className="sidebarMetaRow">
          <span>Pure ACP Client</span>
          <ThemeSwitch
            theme={theme}
            onThemeChange={(next) => handleThemeChange(next)}
            iconOnly
            label="Toggle appearance"
          />
        </div>
      </div>
    </>
  );

  return (
    <div className="shell">
      <header className="mobileTop">
        <button
          type="button"
          className="brandBtn"
          onClick={() => onSelectTab("overview")}
        >
          <SiliconMark />
          <span>
            Team of Silicons <span className="brandMuted">Omni</span>
          </span>
        </button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Open navigation"
          onClick={() => setMobileNavOpen(true)}
        >
          <Menu size={18} strokeWidth={2} />
        </Button>
      </header>

      <aside className="sidebar">{navContent()}</aside>

      <main className={`pageBox ${activeTab === "sessions" ? "pageBoxFlush" : ""}`}>
        {children}
      </main>

      <BottomSheet
        open={mobileNavOpen}
        onOpenChange={setMobileNavOpen}
        title="Omni navigation"
      >
        <div style={{ display: "grid", gap: 16, paddingBottom: 16 }}>
          {navContent(() => setMobileNavOpen(false))}
        </div>
      </BottomSheet>

      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent title="Command palette" hideHeader placement="top">
          <CommandPalette
            items={commands}
            placeholder="Jump to section, plugin, account, or action…"
            autoFocus
            onSelect={(item) => {
              setPaletteOpen(false);
              onRunCommand(item);
            }}
            onClose={() => setPaletteOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
