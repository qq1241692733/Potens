/**
 * Theme persistence utilities.
 *
 * The product ships one surface: the light theme (Mist). It is not a
 * preference any more, it is the design — so this module no longer carries a
 * light/dark switch. What it still does is the *migration*: any older stored
 * value ("snow", "dark", "glass") resolves to the light theme, and the legacy
 * classes those themes used are stripped from <html> on boot so a stale
 * preference cannot repaint the app.
 */

import { browserStorage } from "@/shared/storage";

export type Theme = "light";

export const THEME_STORAGE_KEY = "deeptutor-theme";

/** Values older builds could have written — all of them now mean "light". */
const LEGACY_THEME_VALUES = new Set(["light", "snow", "dark", "glass"]);

/**
 * Resolve any stored or server-provided theme value to the one theme.
 * Returns null when the input is absent/unknown, so callers can tell "no
 * preference yet" apart from "migrated".
 */
export function normalizeTheme(value: string | null | undefined): Theme | null {
  if (!value) return null;
  return LEGACY_THEME_VALUES.has(value) ? "light" : null;
}

type ThemeChangeListener = (theme: Theme) => void;
const themeListeners = new Set<ThemeChangeListener>();

/**
 * Subscribe to theme changes
 */
export function subscribeToThemeChanges(
  listener: ThemeChangeListener,
): () => void {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}

/**
 * Notify all listeners of theme change
 */
function notifyThemeChange(theme: Theme): void {
  themeListeners.forEach((listener) => listener(theme));
}

/**
 * Get the stored theme from localStorage, already migrated to the light theme.
 */
export function getStoredTheme(): Theme | null {
  if (typeof window === "undefined") return null;

  try {
    return normalizeTheme(browserStorage.readRaw("local", THEME_STORAGE_KEY));
  } catch (e) {
    // Silently fail - localStorage may be disabled
  }

  return null;
}

/**
 * Save theme to localStorage
 */
export function saveThemeToStorage(theme: Theme): boolean {
  if (typeof window === "undefined") return false;

  try {
    return browserStorage.writeRaw("local", THEME_STORAGE_KEY, theme);
  } catch (e) {
    // Silently fail - localStorage may be disabled or full
    return false;
  }
}

/**
 * There is no system preference any more: the interface is light regardless
 * of `prefers-color-scheme`. Kept so callers keep compiling.
 */
export function getSystemTheme(): Theme {
  return "light";
}

/**
 * Apply theme to document. The light palette lives on :root, so this only
 * has to clear the classes retired themes used.
 */
export function applyThemeToDocument(_theme?: Theme): void {
  if (typeof document === "undefined") return;

  document.documentElement.classList.remove(
    "dark",
    "theme-glass",
    "theme-snow",
  );
}

/**
 * Initialize theme on app startup — always the light theme, and rewrite the
 * stored value so an old "dark"/"snow" id is retired on first load.
 */
export function initializeTheme(): Theme {
  applyThemeToDocument("light");
  saveThemeToStorage("light");
  return "light";
}

/**
 * Set theme and persist it
 */
export function setTheme(_theme?: Theme): void {
  applyThemeToDocument("light");
  saveThemeToStorage("light");
  notifyThemeChange("light");
}
