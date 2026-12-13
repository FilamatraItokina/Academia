import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemeMode = 'light' | 'dark';
export type PaletteKey = 'indigo' | 'cobalt' | 'emerald' | 'amber';

export interface PaletteOption {
  key: PaletteKey;
  label: string;
  description: string;
  swatch: string;
  darkSwatch: string;
  primaryHex: string;
}

export const PALETTE_OPTIONS: PaletteOption[] = [
  {
    key: 'indigo',
    label: 'Indigo & Slate',
    description: 'Indigo profond et gris ardoise',
    swatch: '#4F46E5',
    darkSwatch: '#818CF8',
    primaryHex: '#4F46E5',
  },
  {
    key: 'cobalt',
    label: 'Cobalt & Acier',
    description: 'Bleu institutionnel et ardoise claire',
    swatch: '#2563EB',
    darkSwatch: '#60A5FA',
    primaryHex: '#2563EB',
  },
  {
    key: 'emerald',
    label: 'Émeraude & Zinc',
    description: 'Vert académique et neutres zinc',
    swatch: '#059669',
    darkSwatch: '#34D399',
    primaryHex: '#059669',
  },
  {
    key: 'amber',
    label: 'Ambre & Graphite',
    description: 'Accent doré chaleureux sur graphite',
    swatch: '#D97706',
    darkSwatch: '#FBBF24',
    primaryHex: '#D97706',
  },
];

const THEME_STORAGE_KEY = 'academia-theme';
const PALETTE_STORAGE_KEY = 'academia-palette';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  palette: PaletteKey;
  paletteOption: PaletteOption;
  setPalette: (palette: PaletteKey) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') {
      return stored;
    }
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function getInitialPalette(): PaletteKey {
  if (typeof window === 'undefined') return 'indigo';
  try {
    const stored = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    if (stored === 'indigo' || stored === 'cobalt' || stored === 'emerald' || stored === 'amber') {
      return stored;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'indigo';
}

function applyThemeToDocument(mode: ThemeMode, palette: PaletteKey) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
  root.setAttribute('data-palette', palette);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);
  const [palette, setPaletteState] = useState<PaletteKey>(getInitialPalette);

  useEffect(() => {
    applyThemeToDocument(theme, palette);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      window.localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      // Ignore storage access errors
    }
  }, [theme, palette]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setPalette = useCallback((next: PaletteKey) => {
    setPaletteState(next);
  }, []);

  const paletteOption = useMemo(
    () => PALETTE_OPTIONS.find((p) => p.key === palette) ?? PALETTE_OPTIONS[0],
    [palette]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
      palette,
      paletteOption,
      setPalette,
    }),
    [theme, setTheme, toggleTheme, palette, paletteOption, setPalette]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme doit être utilisé dans un ThemeProvider.');
  }
  return ctx;
}
