'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useThemeStore } from '@/shared/ui/theme/store';
import { THEME_OPTIONS } from '@/shared/ui/theme/theme';
import {
  LayoutDashboard, BookOpen, Terminal, Sigma, PenTool, RefreshCw,
  Palette, Sparkles, FunctionSquare,
  CircuitBoard, ChevronRight, Check,
} from 'lucide-react';

const NAV_ITEMS: { label: string; href: string; icon: ReactNode; group?: string }[] = [
  { label: 'Dashboard', href: '/dashboard', icon: <LayoutDashboard size={16} />, group: 'Main' },
  { label: 'Learn', href: '/learn', icon: <BookOpen size={16} />, group: 'Main' },
  { label: 'SQL Sandbox', href: '/sandbox', icon: <Terminal size={16} />, group: 'Labs' },
  { label: 'Table Generator', href: '/generator', icon: <Sparkles size={16} />, group: 'Labs' },
  { label: 'Algebra', href: '/algebra', icon: <Sigma size={16} />, group: 'Theory' },
  { label: 'Tuple Calculus', href: '/tuple-calculus', icon: <FunctionSquare size={16} />, group: 'Theory' },
  { label: 'ER Builder', href: '/er-builder', icon: <PenTool size={16} />, group: 'Theory' },
  { label: 'Normalizer', href: '/normalizer', icon: <RefreshCw size={16} />, group: 'Theory' },
];

const NAV_GROUPS = ['Main', 'Labs', 'Theory'];

function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split('/').filter(Boolean);

  return (
    <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
      {segments.map((seg, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRight size={12} className="opacity-40" />}
          <span className={i === segments.length - 1 ? 'font-semibold text-foreground' : ''}>
            {seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, ' ')}
          </span>
        </span>
      ))}
    </div>
  );
}

function SidebarLogo({ href }: { href: string }) {
  return (
    <div className="flex h-14 items-center gap-2.5 border-b border-border/60 px-4">
      <div className="qc-brand-mark flex h-7 w-7 items-center justify-center rounded-lg">
        <CircuitBoard size={14} />
      </div>
      <Link href={href} className="text-[15px] font-black tracking-tight text-foreground">
        Query<span className="text-primary">Craft</span>
      </Link>
    </div>
  );
}

function SidebarNav({ pathname, onClose }: { pathname: string; onClose?: () => void }) {
  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
      {NAV_GROUPS.map((group) => {
        const items = NAV_ITEMS.filter((i) => i.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="mb-3">
            <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground/70">{group}</p>
            {items.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  className={`group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150 ${isActive
                    ? 'qc-nav-active'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                    }`}
                >
                  {isActive && (
                    <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-primary" />
                  )}
                  <span className={`transition-colors ${isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'}`}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                  {isActive && <span className="ml-auto"><ChevronRight size={12} className="opacity-30" /></span>}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, setTheme } = useThemeStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const homeHref = '/dashboard';

  return (
    <div className="qc-app-shell flex h-[100svh] overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="qc-sidebar hidden h-[100svh] w-56 shrink-0 flex-col overflow-hidden border-r border-border/60 lg:flex">
        <SidebarLogo href={homeHref} />
        <SidebarNav pathname={pathname} />
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="qc-sidebar absolute left-0 top-0 flex h-full w-56 flex-col shadow-2xl">
            <SidebarLogo href={homeHref} />
            <SidebarNav pathname={pathname} onClose={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Topbar */}
        <header className="qc-topbar relative z-50 flex h-14 shrink-0 items-center justify-between px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted lg:hidden"
            >
              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
                <path d="M2 4.75A.75.75 0 012.75 4h14.5a.75.75 0 010 1.5H2.75A.75.75 0 012 4.75zm0 5A.75.75 0 012.75 9h14.5a.75.75 0 010 1.5H2.75A.75.75 0 012 9.75zm0 5a.75.75 0 01.75-.75h14.5a.75.75 0 010 1.5H2.75a.75.75 0 01-.75-.75z" />
              </svg>
            </button>
            <Breadcrumbs />
          </div>

          <div className="flex items-center gap-2">
            {/* Theme button */}
            <div className="relative">
              <button
                onClick={() => { setThemeMenuOpen(!themeMenuOpen); }}
                className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Palette size={16} />
              </button>
              {themeMenuOpen && (
                <div className="qc-popover absolute right-0 top-full z-[500] mt-2 w-[340px] overflow-hidden rounded-2xl">
                  <div className="p-3">
                    <div className="mb-3 flex items-center justify-between px-0.5">
                      <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Appearance</p>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary capitalize">{theme.replace('-', ' ')}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {THEME_OPTIONS.map((option) => {
                        const isActive = theme === option.value;
                        return (
                          <button
                            key={option.value}
                            onClick={() => { setTheme(option.value); setThemeMenuOpen(false); }}
                            className={`group relative flex flex-col items-start gap-2 rounded-xl p-2.5 text-left transition-all duration-150 ${isActive
                              ? 'bg-primary/10 ring-1 ring-inset ring-primary/40'
                              : 'hover:bg-muted/70 hover:ring-1 hover:ring-inset hover:ring-border/60'
                              }`}
                          >
                            <span
                              className="qc-theme-swatch h-10 w-full rounded-lg"
                              data-theme={option.value}
                            />
                            <span className={`block truncate text-[11px] font-semibold leading-tight ${isActive ? 'text-primary' : 'text-foreground/80'}`}>
                              {option.label}
                            </span>
                            {isActive && (
                              <span className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-primary">
                                <Check size={9} className="text-primary-foreground" strokeWidth={3} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page */}
        <main className="min-h-0 flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
