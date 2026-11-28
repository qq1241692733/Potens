/**
 * ThemeScript - Pins the single light theme before React hydration.
 * This prevents the flash of a retired theme on page load.
 *
 * Must be a Server Component: in Next.js / React 19, <script> tags rendered
 * by Client Components are inert on the client. Rendering it from the server
 * inlines the snippet into the SSR HTML so the browser executes it before
 * hydration.
 *
 * There is only one surface (light / Mist, on :root), so the script has no
 * branch to pick — it clears the classes older builds used and retires a
 * stored "snow"/"dark"/"glass" value.
 */
export default function ThemeScript() {
  const themeScript = `
    (function() {
      try {
        document.documentElement.classList.remove('dark', 'theme-glass', 'theme-snow');
        if (localStorage.getItem('deeptutor-theme') !== 'light') {
          localStorage.setItem('deeptutor-theme', 'light');
        }
      } catch (e) {
        /* localStorage may be disabled */
      }
    })();
  `;

  return (
    <script
      dangerouslySetInnerHTML={{ __html: themeScript }}
      suppressHydrationWarning
    />
  );
}
