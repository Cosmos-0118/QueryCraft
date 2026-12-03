'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import TileWaveCanvas from '@/shared/ui/marketing/TileWaveCanvas';
import { useThemeStore } from '@/shared/ui/theme/store';
import { THEME_OPTIONS } from '@/shared/ui/theme/theme';
import {
  ArrowRight,
  BookOpen,
  Check,
  CircuitBoard,
  FunctionSquare,
  Palette,
  PenTool,
  RefreshCw,
  Sigma,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

const tools: { title: string; description: string; href: string; icon: ReactNode; span?: string }[] = [
  { title: 'Guided Learn', description: 'Structured DBMS lessons with visual walkthroughs and 86+ copyable references.', href: '/learn', icon: <BookOpen size={18} suppressHydrationWarning />, span: 'sm:col-span-2' },
  { title: 'SQL Sandbox', description: 'Run SQL live with autocomplete, result tables, and query history.', href: '/sandbox', icon: <Terminal size={18} suppressHydrationWarning /> },
  { title: 'Table Generator', description: 'Generate realistic datasets and SQL INSERT statements instantly.', href: '/generator', icon: <Sparkles size={18} suppressHydrationWarning /> },
  { title: 'Relational Algebra', description: 'Compose expressions, inspect evaluations, and map to SQL.', href: '/algebra', icon: <Sigma size={18} suppressHydrationWarning /> },
  { title: 'Tuple Calculus', description: 'Use TRC notation with quantifiers and convert it to SQL.', href: '/tuple-calculus', icon: <FunctionSquare size={18} suppressHydrationWarning /> },
  { title: 'ER Builder', description: 'Design models visually and convert diagrams to relational schema.', href: '/er-builder', icon: <PenTool size={18} suppressHydrationWarning /> },
  { title: 'Normalizer Studio', description: 'Visualize table normalization from UNF to 5NF on a free canvas.', href: '/normalizer', icon: <RefreshCw size={18} suppressHydrationWarning />, span: 'lg:col-span-2' },
];

const STEPS: { title: string; description: string }[] = [
  { title: 'Learn the concept', description: 'Short, visual lessons on SQL, relational algebra, ER modeling, and normalization.' },
  { title: 'Run real queries', description: 'Practice in a live SQL sandbox that runs entirely in your browser.' },
  { title: 'See the theory', description: 'Map algebra to SQL, turn ER diagrams into schemas, and normalize tables step by step.' },
];

const FOOTER_LINKS: { heading: string; links: { label: string; href: string }[] }[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Learn', href: '/learn' },
      { label: 'SQL Sandbox', href: '/sandbox' },
      { label: 'Relational Algebra', href: '/algebra' },
      { label: 'ER Builder', href: '/er-builder' },
    ],
  },
  { heading: 'Company', links: [{ label: 'Our Team', href: '/our-team' }] },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms of Service', href: '/terms' },
    ],
  },
];

const CONTAINER = 'mx-auto w-full max-w-[1200px] px-6 lg:px-8';

const NAV_LINKS: { label: string; href: string }[] = [
  { label: 'Workspaces', href: '#workspaces' },
  { label: 'Learn', href: '/learn' },
  { label: 'Sandbox', href: '/sandbox' },
  { label: 'Team', href: '/our-team' },
];

const fadeUp = { hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0 } };

type ClickBurst = {
  id: number;
  x: number;
  y: number;
};

type NetworkConnection = {
  saveData?: boolean;
};

type NavigatorWithHints = Navigator & {
  connection?: NetworkConnection;
  deviceMemory?: number;
};

const shouldUseLiteMode = () => {
  if (typeof window === 'undefined') return false;

  const navigatorHints = window.navigator as NavigatorWithHints;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = navigatorHints.connection?.saveData ?? false;

  return prefersReducedMotion || saveData;
};

export default function Home() {
  const { theme, setTheme } = useThemeStore();
  const [clickBursts, setClickBursts] = useState<ClickBurst[]>([]);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const TRAIL_SEGMENTS = 7;
  const ringRef = useRef<HTMLDivElement | null>(null);
  const dotRef = useRef<HTMLDivElement | null>(null);
  const trailSegmentRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pointerTargetRef = useRef({ x: -120, y: -120 });
  const pointerTrailRef = useRef(Array.from({ length: TRAIL_SEGMENTS }, () => ({ x: -120, y: -120 })));
  const pointerInitializedRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  const liteMode = useSyncExternalStore(
    (onStoreChange) => {
      const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      const handlePreferenceChange = () => onStoreChange();

      mediaQuery.addEventListener('change', handlePreferenceChange);
      return () => {
        mediaQuery.removeEventListener('change', handlePreferenceChange);
      };
    },
    () => shouldUseLiteMode(),
    () => false
  );

  const showMouseFx = useSyncExternalStore(
    (onStoreChange) => {
      const mediaQuery = window.matchMedia('(pointer: coarse)');
      const handleModeChange = () => onStoreChange();

      mediaQuery.addEventListener('change', handleModeChange);
      return () => {
        mediaQuery.removeEventListener('change', handleModeChange);
      };
    },
    () => !liteMode && !window.matchMedia('(pointer: coarse)').matches,
    () => false
  );

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [themeMenuOpen]);

  useEffect(() => {
    if (!showMouseFx) return;

    const applyPointerPosition = (x: number, y: number) => {
      const ring = ringRef.current;
      const dot = dotRef.current;

      if (ring) {
        ring.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(45deg)`;
      }

      if (dot) {
        dot.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      }
    };

    const resetTrail = (x: number, y: number) => {
      pointerTrailRef.current.forEach((point) => {
        point.x = x;
        point.y = y;
      });
    };

    const animatePointer = () => {
      const segments = trailSegmentRefs.current;
      if (segments.length === 0) {
        frameRef.current = null;
        return;
      }

      const targetX = pointerTargetRef.current.x;
      const targetY = pointerTargetRef.current.y;
      const trailPoints = pointerTrailRef.current;

      for (let index = 0; index < trailPoints.length; index += 1) {
        const previousPoint = index === 0 ? { x: targetX, y: targetY } : trailPoints[index - 1];
        const point = trailPoints[index];
        const smoothing = index === 0 ? 0.45 : Math.max(0.2, 0.42 - index * 0.035);

        point.x += (previousPoint.x - point.x) * smoothing;
        point.y += (previousPoint.y - point.y) * smoothing;

        const segment = segments[index];
        if (segment) {
          segment.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) translate(-50%, -50%)`;
        }
      }

      const tailEnd = trailPoints[trailPoints.length - 1];
      const trailDelta = Math.abs(targetX - tailEnd.x) + Math.abs(targetY - tailEnd.y);

      // Sleep the animation loop while idle; pointermove restarts it.
      if (trailDelta < 0.2) {
        frameRef.current = null;
        return;
      }

      frameRef.current = window.requestAnimationFrame(animatePointer);
    };

    const scheduleAnimation = () => {
      if (frameRef.current === null) {
        frameRef.current = window.requestAnimationFrame(animatePointer);
      }
    };

    const updatePointer = (event: PointerEvent) => {
      pointerTargetRef.current.x = event.clientX;
      pointerTargetRef.current.y = event.clientY;
      applyPointerPosition(event.clientX, event.clientY);

      if (!pointerInitializedRef.current) {
        pointerInitializedRef.current = true;
        resetTrail(event.clientX, event.clientY);
      }

      scheduleAnimation();
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (liteMode) return;

      const burstId = event.timeStamp + Math.random();
      setClickBursts((previous) => [...previous.slice(-4), { id: burstId, x: event.clientX, y: event.clientY }]);

      window.setTimeout(() => {
        setClickBursts((previous) => previous.filter((burst) => burst.id !== burstId));
      }, 420);
    };

    const hidePointer = () => {
      pointerInitializedRef.current = false;
      pointerTargetRef.current.x = -120;
      pointerTargetRef.current.y = -120;

      applyPointerPosition(-120, -120);

      scheduleAnimation();
    };

    window.addEventListener('pointermove', updatePointer, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerleave', hidePointer);

    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      window.removeEventListener('pointermove', updatePointer);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerleave', hidePointer);
    };
  }, [liteMode, showMouseFx]);

  return (
    <div
      className={`relative min-h-[100svh] w-full select-none overflow-x-clip bg-background text-foreground ${liteMode ? 'qc-lite-mode' : ''}`}
      style={{ fontFamily: 'var(--font-geist-sans), system-ui, sans-serif', fontFeatureSettings: "'ss01', 'cv11'" }}
    >
      {/* Animated tile background, canvas-based for performance */}
      {!liteMode && <TileWaveCanvas theme={theme} />}

      {showMouseFx && (
        <>
          {Array.from({ length: TRAIL_SEGMENTS }, (_, index) => (
            <div
              key={`trail-${index}`}
              ref={(element) => {
                trailSegmentRefs.current[index] = element;
              }}
              aria-hidden
              className="pointer-events-none fixed left-0 top-0 z-[29] h-2 w-2 rounded-full bg-primary/70 will-change-transform"
              style={{
                opacity: Math.max(0.08, 0.32 - index * 0.035),
                scale: `${Math.max(0.45, 1 - index * 0.1)}`,
              }}
            />
          ))}

          <div
            ref={ringRef}
            aria-hidden
            className="pointer-events-none fixed left-0 top-0 z-30 h-8 w-8 border border-primary/60 will-change-transform"
          />
          <div
            ref={dotRef}
            aria-hidden
            className="pointer-events-none fixed left-0 top-0 z-30 h-1.5 w-1.5 bg-primary will-change-transform"
          />

          {clickBursts.map((burst) => (
            <motion.div
              key={burst.id}
              aria-hidden
              className="pointer-events-none fixed z-30 h-3 w-3 border border-primary"
              initial={{ x: burst.x, y: burst.y, scale: 0.2, opacity: 0.95, rotate: 20 }}
              animate={{ x: burst.x, y: burst.y, scale: 5.2, opacity: 0, rotate: 130 }}
              transition={{ duration: 0.42, ease: [0.18, 0.78, 0.2, 1] }}
              style={{ translateX: '-50%', translateY: '-50%' }}
            />
          ))}
        </>
      )}



      <div className="relative z-10">
        {/* Header */}
        <header className="sticky top-0 z-40 border-b border-border/40 bg-background/55 backdrop-blur-xl supports-[backdrop-filter]:bg-background/40">
          <div className="mx-auto grid h-14 w-full max-w-[1200px] grid-cols-[1fr_auto_1fr] items-center px-6 lg:px-8">
            <Link href="/" className="flex items-center gap-2 justify-self-start">
              <div className="qc-brand-mark flex h-6 w-6 items-center justify-center rounded-md">
                <CircuitBoard size={12} suppressHydrationWarning />
              </div>
              <span className="text-sm font-semibold tracking-tight text-foreground">
                Query<span className="text-primary">Craft</span>
              </span>
            </Link>

            <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  className="rounded-full px-3 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            <div className="col-start-3 flex items-center gap-1.5 justify-self-end">
              {/* Theme switcher */}
              <div className="relative" ref={themeMenuRef}>
                <button
                  onClick={() => setThemeMenuOpen(!themeMenuOpen)}
                  className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Switch theme"
                >
                  <Palette size={16} suppressHydrationWarning />
                </button>

                {themeMenuOpen && (
                  <div className="qc-popover absolute right-0 top-full z-[500] mt-2 w-[340px] overflow-hidden rounded-2xl">
                    <div className="p-3">
                      <div className="mb-3 flex items-center justify-between px-0.5">
                        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Appearance</p>
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary capitalize">
                          {theme.replace('-', ' ')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {THEME_OPTIONS.map((option) => {
                          const isActive = theme === option.value;
                          return (
                            <button
                              key={option.value}
                              onClick={() => { setTheme(option.value); setThemeMenuOpen(false); }}
                              className={`group relative flex flex-col items-start gap-2 rounded-xl p-2.5 text-left transition-all duration-150 ${
                                isActive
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

              <Link
                href="/dashboard"
                className="group inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-[13px] font-medium text-background transition hover:bg-foreground/90"
              >
                Launch App <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" suppressHydrationWarning />
              </Link>
            </div>
          </div>
        </header>

        <main className="relative flex flex-col">
          {/* Hero */}
          <section className="relative mx-auto flex min-h-[calc(100svh-3.5rem)] w-full max-w-[1400px] items-center justify-center px-6 py-16 lg:px-10">
            {/* Centered vignette so the copy stays readable over the animated tiles */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 -z-10"
              style={{
                background:
                  'radial-gradient(ellipse 55% 45% at 50% 50%, color-mix(in oklab, var(--background) 88%, transparent) 0%, color-mix(in oklab, var(--background) 55%, transparent) 55%, transparent 100%)',
              }}
            />
            <motion.div
              variants={fadeUp}
              initial="hidden"
              animate="show"
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="mx-auto flex w-full max-w-4xl flex-col items-center text-center"
            >
              <h1 className="w-full text-5xl font-semibold leading-[1.05] tracking-[-0.045em] text-foreground sm:text-6xl lg:text-7xl">
                <span className="block">Master SQL.</span>
                <span className="block bg-gradient-to-b from-foreground/80 to-foreground/40 bg-clip-text pb-1 text-transparent">
                  Understand the theory.
                </span>
              </h1>

              <p className="mx-auto mt-6 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
                One workspace for SQL, relational algebra, ER diagrams, and normalization, so every concept reinforces the next.
              </p>

              <div className="mt-10 flex w-full flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href="/dashboard"
                  className="group inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-6 text-sm font-medium text-background shadow-[0_8px_30px_-12px_color-mix(in_oklab,var(--primary)_60%,transparent)] transition hover:bg-foreground/90"
                >
                  Get Started
                  <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" suppressHydrationWarning />
                </Link>
                <Link
                  href="/learn"
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-border/60 bg-background/50 px-6 text-sm font-medium text-foreground/80 backdrop-blur-md transition hover:border-border hover:bg-background/80 hover:text-foreground"
                >
                  Browse SQL Reference
                </Link>
              </div>
            </motion.div>
          </section>

          {/* Everything below the hero sits on a solid surface so the tiles don't compete with content */}
          <div className="relative bg-background">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-32 h-32 bg-gradient-to-b from-transparent to-background" />

            {/* Workspaces */}
            <section id="workspaces" className={`${CONTAINER} scroll-mt-16 py-24`}>
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-80px' }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="mx-auto max-w-2xl text-center">
                  <p className="text-sm font-medium text-primary">Workspaces</p>
                  <h2 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
                    Everything you need to learn databases
                  </h2>
                  <p className="mt-4 text-pretty text-base leading-relaxed text-muted-foreground">
                    Seven focused tools covering SQL, relational algebra, ER modeling, and normalization.
                  </p>
                </div>

                <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-border/60 bg-border/60 sm:grid-cols-2 lg:grid-cols-3">
                  {tools.map((tool) => (
                    <Link
                      key={tool.title}
                      href={tool.href}
                      className={`group flex min-h-[200px] flex-col bg-background p-7 transition-colors duration-200 hover:bg-muted/30 ${tool.span ?? ''}`}
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border/70 bg-muted/30 text-foreground/80 transition-colors group-hover:border-primary/40 group-hover:text-primary">
                        {tool.icon}
                      </div>
                      <h3 className="mt-6 text-base font-semibold tracking-[-0.01em] text-foreground">{tool.title}</h3>
                      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">{tool.description}</p>
                      <span className="mt-auto inline-flex items-center gap-1 pt-6 text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                        Open
                        <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" suppressHydrationWarning />
                      </span>
                    </Link>
                  ))}
                </div>
              </motion.div>
            </section>

            {/* How it works */}
            <section className="border-t border-border/50">
              <div className={`${CONTAINER} py-24`}>
                <div className="mx-auto max-w-2xl text-center">
                  <p className="text-sm font-medium text-primary">How it works</p>
                  <h2 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
                    From concept to query in three steps
                  </h2>
                </div>
                <ol className="mt-14 grid gap-10 sm:grid-cols-3 sm:gap-8">
                  {STEPS.map((step, i) => (
                    <motion.li
                      key={step.title}
                      initial={{ opacity: 0, y: 12 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, margin: '-60px' }}
                      transition={{ duration: 0.5, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
                      className="border-t border-border/60 pt-6"
                    >
                      <span className="font-mono text-sm text-muted-foreground">0{i + 1}</span>
                      <h3 className="mt-3 text-lg font-semibold tracking-[-0.02em] text-foreground">{step.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
                    </motion.li>
                  ))}
                </ol>
              </div>
            </section>

            {/* CTA */}
            <section className={`${CONTAINER} pb-24`}>
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                className="relative overflow-hidden rounded-3xl border border-border/60 bg-muted/20 px-6 py-16 text-center sm:px-12 sm:py-20"
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0"
                  style={{ background: 'radial-gradient(ellipse 60% 80% at 50% 0%, color-mix(in oklab, var(--primary) 14%, transparent), transparent 70%)' }}
                />
                <h2 className="relative text-balance text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
                  Ready to build real database intuition?
                </h2>
                <p className="relative mx-auto mt-4 max-w-md text-base text-muted-foreground">Free to use. No credit card required.</p>
                <div className="relative mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                  <Link
                    href="/dashboard"
                    className="group inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-6 text-sm font-medium text-background transition hover:bg-foreground/90"
                  >
                    Start Learning
                    <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" suppressHydrationWarning />
                  </Link>
                  <Link
                    href="/sandbox"
                    className="inline-flex h-11 items-center rounded-full border border-border/70 px-6 text-sm font-medium text-foreground/80 transition hover:border-border hover:bg-muted/40 hover:text-foreground"
                  >
                    Open the Sandbox
                  </Link>
                </div>
              </motion.div>
            </section>
          </div>
        </main>

        {/* Footer */}
        <footer className="relative z-10 border-t border-border/50 bg-background">
          <div className={`${CONTAINER} py-14`}>
            <div className="grid gap-10 sm:grid-cols-[1.5fr_repeat(3,1fr)]">
              <div>
                <Link href="/" className="inline-flex items-center gap-2">
                  <div className="qc-brand-mark flex h-6 w-6 items-center justify-center rounded-md">
                    <CircuitBoard size={12} suppressHydrationWarning />
                  </div>
                  <span className="text-sm font-semibold tracking-tight text-foreground">
                    Query<span className="text-primary">Craft</span>
                  </span>
                </Link>
                <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
                  A visual workspace for learning SQL and database theory.
                </p>
              </div>
              {FOOTER_LINKS.map((group) => (
                <div key={group.heading}>
                  <p className="text-sm font-medium text-foreground">{group.heading}</p>
                  <ul className="mt-4 space-y-3">
                    {group.links.map((link) => (
                      <li key={link.label}>
                        <Link href={link.href} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-12 border-t border-border/50 pt-6 text-sm text-muted-foreground">© 2026 QueryCraft</div>
          </div>
        </footer>
      </div>
    </div>
  );
}
