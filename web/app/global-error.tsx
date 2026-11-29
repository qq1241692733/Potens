'use client';

/**
 * Last-resort boundary for errors in the root layout. Inline styles are used
 * on purpose: this component may render when CSS failed to load.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <main
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 32,
            textAlign: 'center',
            fontFamily: 'sans-serif',
          }}
        >
          <h1 style={{ fontSize: 20, fontWeight: 600 }}>应用出错了 / Application error</h1>
          <p style={{ fontSize: 14, opacity: 0.7 }}>请重试 / Please try again</p>
          <button
            type="button"
            onClick={reset}
            style={{
              padding: '8px 16px',
              border: '1px solid currentColor',
              borderRadius: 6,
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            重试 / Retry
          </button>
        </main>
      </body>
    </html>
  );
}
