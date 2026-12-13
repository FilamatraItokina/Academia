import { Check, Moon, Palette, Sun } from 'lucide-react';
import { PALETTE_OPTIONS, useTheme } from '../../context/ThemeContext.tsx';
import { Dropdown } from './Overlay.tsx';

export function PaletteSwitcher({ compact = false }: { compact?: boolean }) {
  const { isDark, setTheme, palette, paletteOption, setPalette } = useTheme();

  return (
    <Dropdown
      align="right"
      widthClass="w-64"
      trigger={({ toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-label="Apparence et palette de couleurs"
          title="Apparence et palette"
          className="inline-flex items-center justify-center gap-2 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <span
            className="w-3 h-3 rounded-full shrink-0 border border-black/10 dark:border-white/20"
            style={{ backgroundColor: isDark ? paletteOption.darkSwatch : paletteOption.swatch }}
            aria-hidden="true"
          />
          {!compact && <span className="hidden xl:inline">{paletteOption.label}</span>}
          {isDark ? (
            <Moon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          )}
        </button>
      )}
    >
      {() => (
        <div className="p-3 space-y-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ui-text-secondary)] mb-2">
              Mode d’affichage
            </p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--ui-surface-subtle)] rounded-lg">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !isDark
                    ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                    : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Clair
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                    : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Sombre
              </button>
            </div>
          </div>

          <div className="border-t border-[var(--ui-border-subtle)] pt-2.5">
            <div className="flex items-center gap-1.5 mb-2">
              <Palette className="w-3.5 h-3.5 text-[var(--ui-text-secondary)]" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
                Palette de couleurs
              </p>
            </div>
            <div className="space-y-1">
              {PALETTE_OPTIONS.map((opt) => {
                const active = opt.key === palette;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPalette(opt.key)}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-[var(--ui-text)] font-semibold'
                        : 'text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10 dark:border-white/20"
                        style={{ backgroundColor: isDark ? opt.darkSwatch : opt.swatch }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Dropdown>
  );
}
