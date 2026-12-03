/**
 * QueryCraft theme engine.
 *
 * Every theme is a small, curated palette in the style of an editor color theme:
 *
 *   - a layered set of near-neutral surfaces (sidebar < base < elevated, plus
 *     hover/active/input) that carry only a hint of the theme's hue;
 *   - three text tiers (primary, muted, dim) and one border;
 *   - ONE accent (with its hover and foreground) plus a single harmonious
 *     secondary taken from the same palette;
 *   - eight tones (the theme's own red, orange, yellow, green, cyan, blue,
 *     purple and pink) used for status, badges and categorical color;
 *   - a syntax palette for code.
 *
 * Everything the UI consumes (`--background`, `--card`, `--sandbox-*`, the
 * Tailwind hue scales, the editor colors) is derived from those few inputs,
 * so color relationships stay consistent instead of being hand-tuned per token.
 */

export type ResolvedAppearance = 'light' | 'dark';

type ToneName = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'pink';

type SyntaxPalette = {
  keyword: string;
  string: string;
  number: string;
  comment: string;
  func: string;
  type: string;
  variable: string;
  property: string;
  operator: string;
};

export type ThemeDefinition = {
  id: string;
  label: string;
  description: string;
  appearance: ResolvedAppearance;
  surface: {
    base: string;
    sidebar: string;
    panel: string;
    elevated: string;
    hover: string;
    active: string;
    input: string;
    border: string;
  };
  text: { primary: string; muted: string; dim: string };
  accent: { base: string; hover: string; fg: string };
  /** A second color from the same palette, used sparingly next to the accent. */
  secondary: string;
  tones: Record<ToneName, string>;
  syntax: SyntaxPalette;
};

const THEME_DEFINITIONS = [
  {
    id: 'querycraft-dark',
    label: 'QueryCraft Dark',
    description: 'Graphite surfaces with the QueryCraft teal.',
    appearance: 'dark',
    surface: {
      base: '#1a1c20',
      sidebar: '#16181b',
      panel: '#15171a',
      elevated: '#212429',
      hover: '#272a30',
      active: '#2e333b',
      input: '#131518',
      border: '#2b2f36',
    },
    text: { primary: '#e3e7ec', muted: '#9aa3ae', dim: '#6b7380' },
    accent: { base: '#34d1b6', hover: '#5ee0c9', fg: '#06201b' },
    secondary: '#6cb6ff',
    tones: {
      red: '#f47174',
      orange: '#f0a35e',
      yellow: '#e6c068',
      green: '#7fd18b',
      cyan: '#56d4dd',
      blue: '#6cb6ff',
      purple: '#b796f5',
      pink: '#f08cc0',
    },
    syntax: {
      keyword: '#b796f5',
      string: '#9ad48b',
      number: '#f0a35e',
      comment: '#6b7380',
      func: '#34d1b6',
      type: '#e6c068',
      variable: '#e3e7ec',
      property: '#8fd3e8',
      operator: '#9aa3ae',
    },
  },
  {
    id: 'vscode-dark-plus',
    label: 'Dark+',
    description: 'The familiar editor default: neutral greys, blue accent.',
    appearance: 'dark',
    surface: {
      base: '#1e1f22',
      sidebar: '#18191c',
      panel: '#16171a',
      elevated: '#26282e',
      hover: '#2a2d35',
      active: '#323743',
      input: '#141518',
      border: '#2e3139',
    },
    text: { primary: '#e4e7ee', muted: '#9da5b4', dim: '#727a88' },
    accent: { base: '#2f81f7', hover: '#4b93f8', fg: '#ffffff' },
    secondary: '#c586c0',
    tones: {
      red: '#f48771',
      orange: '#ce9178',
      yellow: '#dcdcaa',
      green: '#73c991',
      cyan: '#4ec9b0',
      blue: '#569cd6',
      purple: '#c586c0',
      pink: '#d670d6',
    },
    syntax: {
      keyword: '#569cd6',
      string: '#ce9178',
      number: '#b5cea8',
      comment: '#75a862',
      func: '#dcdcaa',
      type: '#4ec9b0',
      variable: '#9cdcfe',
      property: '#9cdcfe',
      operator: '#d4d4d4',
    },
  },
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
    description: 'Indigo night with soft neon accents.',
    appearance: 'dark',
    surface: {
      base: '#1a1b26',
      sidebar: '#15161f',
      panel: '#15161f',
      elevated: '#23273a',
      hover: '#252a3f',
      active: '#2f354f',
      input: '#13141d',
      border: '#2b3048',
    },
    text: { primary: '#d5dcf8', muted: '#9aa5ce', dim: '#6e78a4' },
    accent: { base: '#7aa2f7', hover: '#8eb0fb', fg: '#11121a' },
    secondary: '#bb9af7',
    tones: {
      red: '#f7768e',
      orange: '#ff9e64',
      yellow: '#e0af68',
      green: '#9ece6a',
      cyan: '#7dcfff',
      blue: '#7aa2f7',
      purple: '#bb9af7',
      pink: '#f29fd0',
    },
    syntax: {
      keyword: '#bb9af7',
      string: '#9ece6a',
      number: '#ff9e64',
      comment: '#6b75a2',
      func: '#7aa2f7',
      type: '#2ac3de',
      variable: '#c0caf5',
      property: '#73daca',
      operator: '#89ddff',
    },
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    description: 'Warm pastels on a deep mauve base.',
    appearance: 'dark',
    surface: {
      base: '#1e1e2e',
      sidebar: '#181825',
      panel: '#181825',
      elevated: '#2a2b3d',
      hover: '#2e3044',
      active: '#383a52',
      input: '#141421',
      border: '#33354a',
    },
    text: { primary: '#dce2fa', muted: '#a6adc8', dim: '#7c819a' },
    accent: { base: '#cba6f7', hover: '#d7b9fa', fg: '#11111b' },
    secondary: '#89b4fa',
    tones: {
      red: '#f38ba8',
      orange: '#fab387',
      yellow: '#f9e2af',
      green: '#a6e3a1',
      cyan: '#94e2d5',
      blue: '#89b4fa',
      purple: '#cba6f7',
      pink: '#f5c2e7',
    },
    syntax: {
      keyword: '#cba6f7',
      string: '#a6e3a1',
      number: '#fab387',
      comment: '#7c819a',
      func: '#89b4fa',
      type: '#f9e2af',
      variable: '#cdd6f4',
      property: '#94e2d5',
      operator: '#89dceb',
    },
  },
  {
    id: 'one-dark-pro',
    label: 'One Dark Pro',
    description: 'Balanced slate with clear, saturated syntax hues.',
    appearance: 'dark',
    surface: {
      base: '#23272e',
      sidebar: '#1d2026',
      panel: '#1d2026',
      elevated: '#2b303a',
      hover: '#2e3440',
      active: '#383f4d',
      input: '#191c22',
      border: '#343a46',
    },
    text: { primary: '#cfd6e2', muted: '#939ba8', dim: '#717988' },
    accent: { base: '#61afef', hover: '#78bcf2', fg: '#181a1f' },
    secondary: '#c678dd',
    tones: {
      red: '#e06c75',
      orange: '#d19a66',
      yellow: '#e5c07b',
      green: '#98c379',
      cyan: '#56b6c2',
      blue: '#61afef',
      purple: '#c678dd',
      pink: '#de8fcf',
    },
    syntax: {
      keyword: '#c678dd',
      string: '#98c379',
      number: '#d19a66',
      comment: '#757e8e',
      func: '#61afef',
      type: '#e5c07b',
      variable: '#e06c75',
      property: '#d19a66',
      operator: '#56b6c2',
    },
  },
  {
    id: 'github-dark-dimmed',
    label: 'GitHub Dimmed',
    description: 'Low-contrast grey-blue that is easy on the eyes.',
    appearance: 'dark',
    surface: {
      base: '#22272e',
      sidebar: '#1c2128',
      panel: '#1c2128',
      elevated: '#2b3139',
      hover: '#2d333b',
      active: '#373e47',
      input: '#191e24',
      border: '#373e47',
    },
    text: { primary: '#cdd9e5', muted: '#8b949e', dim: '#6c7682' },
    accent: { base: '#539bf5', hover: '#6cb6ff', fg: '#ffffff' },
    secondary: '#b083f0',
    tones: {
      red: '#f47067',
      orange: '#f69d50',
      yellow: '#daaa3f',
      green: '#6bc46d',
      cyan: '#39c5cf',
      blue: '#539bf5',
      purple: '#b083f0',
      pink: '#e275ad',
    },
    syntax: {
      keyword: '#f47067',
      string: '#96d0ff',
      number: '#6cb6ff',
      comment: '#7e8b99',
      func: '#dcbdfb',
      type: '#f69d50',
      variable: '#cdd9e5',
      property: '#6cb6ff',
      operator: '#f47067',
    },
  },
  {
    id: 'nord',
    label: 'Nord',
    description: 'Arctic blue-grey with frost accents.',
    appearance: 'dark',
    surface: {
      base: '#2e3440',
      sidebar: '#2a303b',
      panel: '#2a303b',
      elevated: '#353c4a',
      hover: '#3b4252',
      active: '#434c5e',
      input: '#272c36',
      border: '#3e4554',
    },
    text: { primary: '#eceff4', muted: '#aeb6c5', dim: '#7b8598' },
    accent: { base: '#88c0d0', hover: '#9fcfdc', fg: '#2e3440' },
    secondary: '#b48ead',
    tones: {
      red: '#d0737c',
      orange: '#d08770',
      yellow: '#ebcb8b',
      green: '#a3be8c',
      cyan: '#8fbcbb',
      blue: '#81a1c1',
      purple: '#b48ead',
      pink: '#c895bf',
    },
    syntax: {
      keyword: '#81a1c1',
      string: '#a3be8c',
      number: '#b48ead',
      comment: '#6f7c95',
      func: '#88c0d0',
      type: '#8fbcbb',
      variable: '#e5e9f0',
      property: '#d8dee9',
      operator: '#81a1c1',
    },
  },
  {
    id: 'rose-pine',
    label: 'Rosé Pine',
    description: 'Muted iris, gold and rose on a dusky base.',
    appearance: 'dark',
    surface: {
      base: '#191724',
      sidebar: '#16141f',
      panel: '#16141f',
      elevated: '#1f1d2e',
      hover: '#26233a',
      active: '#403d52',
      input: '#14121c',
      border: '#2a273f',
    },
    text: { primary: '#e0def4', muted: '#908caa', dim: '#6e6a86' },
    accent: { base: '#c4a7e7', hover: '#d2bcee', fg: '#191724' },
    secondary: '#ebbcba',
    tones: {
      red: '#eb6f92',
      orange: '#f2a477',
      yellow: '#f6c177',
      green: '#a7d3b6',
      cyan: '#9ccfd8',
      blue: '#5ea3c4',
      purple: '#c4a7e7',
      pink: '#ebbcba',
    },
    syntax: {
      keyword: '#3e8fb0',
      string: '#f6c177',
      number: '#ebbcba',
      comment: '#6e6a86',
      func: '#ebbcba',
      type: '#9ccfd8',
      variable: '#e0def4',
      property: '#c4a7e7',
      operator: '#908caa',
    },
  },
  {
    id: 'gruvbox-dark',
    label: 'Gruvbox',
    description: 'Retro warm browns with earthy, punchy hues.',
    appearance: 'dark',
    surface: {
      base: '#282828',
      sidebar: '#1d2021',
      panel: '#1d2021',
      elevated: '#32302f',
      hover: '#3c3836',
      active: '#504945',
      input: '#202020',
      border: '#3c3836',
    },
    text: { primary: '#ebdbb2', muted: '#bdae93', dim: '#928374' },
    accent: { base: '#d79921', hover: '#fabd2f', fg: '#1d2021' },
    secondary: '#83a598',
    tones: {
      red: '#fb4934',
      orange: '#fe8019',
      yellow: '#fabd2f',
      green: '#b8bb26',
      cyan: '#8ec07c',
      blue: '#83a598',
      purple: '#d3869b',
      pink: '#e396a8',
    },
    syntax: {
      keyword: '#fb4934',
      string: '#b8bb26',
      number: '#d3869b',
      comment: '#928374',
      func: '#8ec07c',
      type: '#fabd2f',
      variable: '#ebdbb2',
      property: '#83a598',
      operator: '#fe8019',
    },
  },
  {
    id: 'querycraft-light',
    label: 'QueryCraft Light',
    description: 'Soft daylight greys with a deep teal accent.',
    appearance: 'light',
    surface: {
      base: '#fbfcfd',
      sidebar: '#f3f5f7',
      panel: '#f3f5f7',
      elevated: '#ffffff',
      hover: '#eceff3',
      active: '#e1e6ec',
      input: '#ffffff',
      border: '#dce1e7',
    },
    text: { primary: '#1d2530', muted: '#566170', dim: '#7f8995' },
    accent: { base: '#0d7f70', hover: '#0a6b5e', fg: '#ffffff' },
    secondary: '#2b6cb0',
    tones: {
      red: '#c2414b',
      orange: '#b8612a',
      yellow: '#9a6410',
      green: '#2f8a52',
      cyan: '#1f7f8c',
      blue: '#2b6cb0',
      purple: '#7a4fc2',
      pink: '#b4467e',
    },
    syntax: {
      keyword: '#7a4fc2',
      string: '#2f8a52',
      number: '#b8612a',
      comment: '#8a94a0',
      func: '#0d7f70',
      type: '#9a6410',
      variable: '#1d2530',
      property: '#1f7f8c',
      operator: '#566170',
    },
  },
  {
    id: 'github-light',
    label: 'GitHub Light',
    description: 'Crisp white with the classic GitHub blue.',
    appearance: 'light',
    surface: {
      base: '#ffffff',
      sidebar: '#f6f8fa',
      panel: '#f6f8fa',
      elevated: '#ffffff',
      hover: '#eaeef2',
      active: '#dde3ea',
      input: '#ffffff',
      border: '#d0d7de',
    },
    text: { primary: '#1f2328', muted: '#57606a', dim: '#76808b' },
    accent: { base: '#0969da', hover: '#0550ae', fg: '#ffffff' },
    secondary: '#8250df',
    tones: {
      red: '#cf222e',
      orange: '#bc4c00',
      yellow: '#9a6700',
      green: '#1a7f37',
      cyan: '#1b7c83',
      blue: '#0969da',
      purple: '#8250df',
      pink: '#bf3989',
    },
    syntax: {
      keyword: '#cf222e',
      string: '#0a3069',
      number: '#0550ae',
      comment: '#6e7781',
      func: '#8250df',
      type: '#953800',
      variable: '#1f2328',
      property: '#0550ae',
      operator: '#cf222e',
    },
  },
  {
    id: 'catppuccin-latte',
    label: 'Catppuccin Latte',
    description: 'Milky pastels with a confident mauve.',
    appearance: 'light',
    surface: {
      base: '#eff1f5',
      sidebar: '#e6e9ef',
      panel: '#e6e9ef',
      elevated: '#f7f8fa',
      hover: '#dce0e8',
      active: '#ccd0da',
      input: '#f7f8fa',
      border: '#ccd0da',
    },
    text: { primary: '#4c4f69', muted: '#6c6f85', dim: '#8c8fa1' },
    accent: { base: '#8839ef', hover: '#7428d8', fg: '#ffffff' },
    secondary: '#1e66f5',
    tones: {
      red: '#d20f39',
      orange: '#e0560b',
      yellow: '#c47a10',
      green: '#40a02b',
      cyan: '#13858b',
      blue: '#1e66f5',
      purple: '#8839ef',
      pink: '#d052ad',
    },
    syntax: {
      keyword: '#8839ef',
      string: '#40a02b',
      number: '#e0560b',
      comment: '#8c8fa1',
      func: '#1e66f5',
      type: '#c47a10',
      variable: '#4c4f69',
      property: '#13858b',
      operator: '#04a5e5',
    },
  },
] as const satisfies readonly ThemeDefinition[];

export type ThemeMode = (typeof THEME_DEFINITIONS)[number]['id'];

export const DEFAULT_THEME: ThemeMode = 'querycraft-dark';
export const DEFAULT_LIGHT_THEME: ThemeMode = 'querycraft-light';

/** Theme ids from before the palette redesign, mapped to their closest successor. */
export const LEGACY_THEME_MAP: Record<string, ThemeMode> = {
  dark: 'querycraft-dark',
  light: 'querycraft-light',
  signature: 'querycraft-dark',
  crimson: 'rose-pine',
  aurora: 'nord',
  'electric-night': 'tokyo-night',
};

export const THEME_LIST: readonly ThemeDefinition[] = THEME_DEFINITIONS;

const DEFINITION_BY_ID = new Map<string, ThemeDefinition>(THEME_DEFINITIONS.map((t) => [t.id, t]));

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && DEFINITION_BY_ID.has(value);
}

/** Resolves any stored value (current id, legacy id or garbage) to a valid theme. */
export function resolveThemeMode(value: unknown): ThemeMode {
  if (isThemeMode(value)) return value;
  if (typeof value === 'string' && value in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[value];
  return DEFAULT_THEME;
}

export function getThemeDefinition(mode: unknown): ThemeDefinition {
  return DEFINITION_BY_ID.get(resolveThemeMode(mode))!;
}

export const THEME_OPTIONS = THEME_DEFINITIONS.map((theme) => ({
  value: theme.id as ThemeMode,
  label: theme.label,
  description: theme.description,
  appearance: theme.appearance as ResolvedAppearance,
  preview: {
    base: theme.surface.base,
    sidebar: theme.surface.sidebar,
    border: theme.surface.border,
    text: theme.text.muted,
    accent: theme.accent.base,
    secondary: theme.secondary,
  },
}));

function mix(color: string, amount: number, other = 'transparent') {
  return `color-mix(in oklab, ${color} ${amount}%, ${other})`;
}

/**
 * Tailwind hue families mapped onto the theme's eight tones. Close hues are
 * blended so that, e.g., `amber` and `yellow` stay distinct but still belong
 * to the same palette.
 */
const HUE_FAMILIES: Record<string, (t: Record<ToneName, string>) => string> = {
  red: (t) => t.red,
  rose: (t) => mix(t.red, 72, t.pink),
  pink: (t) => t.pink,
  fuchsia: (t) => mix(t.pink, 55, t.purple),
  purple: (t) => mix(t.purple, 82, t.pink),
  violet: (t) => t.purple,
  indigo: (t) => mix(t.blue, 55, t.purple),
  blue: (t) => t.blue,
  sky: (t) => mix(t.blue, 55, t.cyan),
  cyan: (t) => t.cyan,
  teal: (t) => mix(t.cyan, 60, t.green),
  emerald: (t) => mix(t.green, 70, t.cyan),
  green: (t) => t.green,
  lime: (t) => mix(t.green, 65, t.yellow),
  yellow: (t) => t.yellow,
  amber: (t) => mix(t.yellow, 70, t.orange),
  orange: (t) => t.orange,
};

export const HUE_NAMES = Object.keys(HUE_FAMILIES);

function createThemeVars(theme: ThemeDefinition): Record<string, string> {
  const { surface, text, accent, tones, syntax } = theme;
  const isDark = theme.appearance === 'dark';
  const shadowColor = isDark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(16, 24, 40, 0.10)';
  const overlay = isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(16, 24, 40, 0.28)';
  const success = tones.green;
  const danger = tones.red;
  const warning = tones.yellow;
  const info = tones.blue;
  const readable = (color: string) => mix(color, 82, text.primary);

  const vars: Record<string, string> = {
    // Core semantic tokens
    '--background': surface.base,
    '--foreground': text.primary,
    '--muted': surface.hover,
    '--muted-foreground': text.muted,
    '--dim-foreground': text.dim,
    '--primary': accent.base,
    '--primary-hover': accent.hover,
    '--primary-foreground': accent.fg,
    '--secondary': surface.elevated,
    '--secondary-foreground': text.primary,
    '--accent': theme.secondary,
    '--accent-foreground': surface.base,
    '--border': surface.border,
    '--divider': mix(surface.border, 70, text.muted),
    '--card': surface.elevated,
    '--card-foreground': text.primary,
    '--input': surface.input,
    '--ring': accent.base,
    '--surface': surface.sidebar,
    '--surface-soft': surface.panel,
    '--surface-strong': surface.elevated,
    '--surface-elevated': surface.elevated,
    '--surface-hover': surface.hover,
    '--surface-active': surface.active,
    '--sidebar': surface.sidebar,
    '--topbar': surface.base,
    '--nav-active': surface.active,
    '--nav-active-foreground': text.primary,
    '--overlay': overlay,
    '--shadow-color': shadowColor,
    '--brand-from': accent.base,
    '--brand-to': mix(accent.base, 62, theme.secondary),
    '--brand-text': accent.fg,
    '--success': success,
    '--success-foreground': readable(success),
    '--danger': danger,
    '--danger-foreground': readable(danger),
    '--warning': warning,
    '--info': info,
    '--selection': mix(accent.base, isDark ? 30 : 22),

    // Sandbox / workspace tokens (derived)
    '--sandbox-shell-gradient-start': surface.base,
    '--sandbox-shell-gradient-end': surface.base,
    '--sandbox-shell-glow-1': mix(accent.base, 5),
    '--sandbox-shell-glow-2': mix(theme.secondary, 4),
    '--sandbox-surface': surface.elevated,
    '--sandbox-surface-soft': surface.panel,
    '--sandbox-surface-strong': surface.elevated,
    '--sandbox-border-soft': surface.border,
    '--sandbox-border-strong': mix(surface.border, 70, text.dim),
    '--sandbox-shadow': `0 12px 32px -20px ${shadowColor}`,
    '--sandbox-chip-bg': mix(accent.base, 14),
    '--sandbox-chip-fg': readable(accent.base),
    '--sandbox-muted-pill-bg': mix(text.muted, 12),
    '--sandbox-muted-pill-fg': text.muted,
    '--sandbox-button-bg': surface.elevated,
    '--sandbox-button-fg': text.primary,
    '--sandbox-button-border': surface.border,
    '--sandbox-button-hover-bg': surface.hover,
    '--sandbox-button-hover-border': mix(surface.border, 60, text.dim),
    '--sandbox-danger-bg': mix(danger, 12),
    '--sandbox-danger-fg': readable(danger),
    '--sandbox-danger-border': mix(danger, 32),
    '--sandbox-danger-hover-bg': mix(danger, 18),
    '--sandbox-danger-hover-border': mix(danger, 48),
    '--sandbox-run-from': accent.base,
    '--sandbox-run-to': accent.hover,
    '--sandbox-run-shadow': 'none',
    '--sandbox-overlay': overlay,
    '--sandbox-panel-overlay': mix(surface.elevated, 88),
    '--sandbox-editor-bg': surface.input,
    '--sandbox-editor-bg-2': surface.panel,
    '--sandbox-editor-gutter': text.dim,
    '--sandbox-editor-active-line': mix(text.primary, isDark ? 4 : 5),
    '--sandbox-editor-tooltip-bg': surface.elevated,
    '--sandbox-editor-tooltip-border': surface.border,
    '--sandbox-editor-tooltip-selected': surface.active,
    '--sandbox-editor-tooltip-text': text.primary,
    '--sandbox-editor-tooltip-muted': text.muted,
    '--sandbox-editor-tooltip-match': accent.base,
    '--sandbox-success-bg': mix(success, 12),
    '--sandbox-success-border': mix(success, 34),
    '--sandbox-success-fg': readable(success),
    '--sandbox-error-bg': mix(danger, 12),
    '--sandbox-error-border': mix(danger, 34),
    '--sandbox-error-fg': readable(danger),

    // Syntax palette (code editors, inline code)
    '--syntax-keyword': syntax.keyword,
    '--syntax-string': syntax.string,
    '--syntax-number': syntax.number,
    '--syntax-comment': syntax.comment,
    '--syntax-func': syntax.func,
    '--syntax-type': syntax.type,
    '--syntax-variable': syntax.variable,
    '--syntax-property': syntax.property,
    '--syntax-operator': syntax.operator,
  };

  for (const [name, value] of Object.entries(tones)) {
    vars[`--tone-${name}`] = value;
  }

  // Legacy tone aliases used by the sandbox components.
  const legacyTones: Record<string, string> = {
    emerald: HUE_FAMILIES.emerald(tones),
    violet: tones.purple,
    cyan: tones.cyan,
    fuchsia: HUE_FAMILIES.fuchsia(tones),
    sky: HUE_FAMILIES.sky(tones),
    amber: HUE_FAMILIES.amber(tones),
    rose: HUE_FAMILIES.rose(tones),
  };
  for (const [name, value] of Object.entries(legacyTones)) {
    vars[`--sandbox-tone-${name}`] = value;
  }

  // Tailwind hue families resolve through these (see globals.css @theme).
  for (const [name, resolve] of Object.entries(HUE_FAMILIES)) {
    vars[`--hue-${name}`] = resolve(tones);
  }

  return vars;
}

export const THEMES = Object.fromEntries(
  THEME_DEFINITIONS.map((theme) => [theme.id, createThemeVars(theme)]),
) as Record<ThemeMode, Record<string, string>>;

export const RESOLVED_APPEARANCE = Object.fromEntries(
  THEME_DEFINITIONS.map((theme) => [theme.id, theme.appearance]),
) as Record<ThemeMode, ResolvedAppearance>;

/**
 * One rule per theme, keyed on `data-color-theme`. The default theme also
 * applies to a bare `:root`, so server-rendered HTML is styled before any
 * script runs.
 */
export function buildThemeStylesheet(): string {
  return THEME_DEFINITIONS.map((theme) => {
    const selector =
      theme.id === DEFAULT_THEME
        ? `:root, :root[data-color-theme='${theme.id}']`
        : `:root[data-color-theme='${theme.id}']`;
    const body = Object.entries(THEMES[theme.id])
      .map(([key, value]) => `${key}:${value}`)
      .join(';');
    return `${selector}{color-scheme:${theme.appearance};${body}}`;
  }).join('\n');
}

/** Points <html> at a theme. Also used for live preview while browsing the picker. */
export function applyThemeAttributes(mode: unknown) {
  const root = document.documentElement;
  const theme = resolveThemeMode(mode);
  const appearance = RESOLVED_APPEARANCE[theme];
  root.dataset.colorTheme = theme;
  root.dataset.appearance = appearance;
  root.dataset.resolvedTheme = appearance;
  root.style.colorScheme = appearance;
  root.classList.toggle('dark', appearance === 'dark');
  root.classList.toggle('qc-lite-mode', appearance === 'light');
}

export const THEME_STORAGE_KEY = 'querycraft-theme';

/**
 * Runs in <head> before first paint: reads the persisted theme and sets the
 * attributes the stylesheet keys on, so there is no flash of the default theme.
 */
export function buildThemeBootScript(): string {
  const appearance = JSON.stringify(RESOLVED_APPEARANCE);
  const legacy = JSON.stringify(LEGACY_THEME_MAP);
  return `(function(){try{var a=${appearance},l=${legacy},t="${DEFAULT_THEME}",r=localStorage.getItem("${THEME_STORAGE_KEY}");if(r){var s=JSON.parse(r);var v=s&&s.state&&s.state.theme;if(v&&a[v])t=v;else if(v&&l[v])t=l[v];}var d=document.documentElement,m=a[t];d.setAttribute("data-color-theme",t);d.setAttribute("data-resolved-theme",m);d.setAttribute("data-appearance",m);d.classList.toggle("dark",m==="dark");d.classList.toggle("qc-lite-mode",m==="light");d.style.colorScheme=m;}catch(e){}})();`;
}
