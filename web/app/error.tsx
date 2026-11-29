'use client';

import { useEffect, useState } from 'react';

/**
 * Route-level error boundary. Without this, any render error in the 90+ routes
 * falls through to a blank page with no way to recover.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [autoRetrying, setAutoRetrying] = useState(false);
  const chunkFailure = /ChunkLoadError|Loading chunk|ERR_INSUFFICIENT_RESOURCES/i.test(
    error?.message || '',
  );

  useEffect(() => {
    console.error(error);
    if (!chunkFailure) return;
    // A stale chunk after a dev rebuild is usually gone on a second mount.
    // Retry once per path/session so a genuinely broken build still shows UI.
    const key = `dt:chunk-retry:${window.location.pathname}`;
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, '1');
    setAutoRetrying(true);
    const timer = window.setTimeout(() => reset(), 600);
    return () => window.clearTimeout(timer);
  }, [error, chunkFailure, reset]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-xl font-semibold">页面出错了 / Something went wrong</h1>
      <p className="max-w-md text-sm opacity-70">
        {autoRetrying
          ? '页面资源加载失败，正在自动重试…'
          : chunkFailure
            ? '页面资源加载失败。可重试；若仍失败，请清理开发缓存后重启。'
            : '请重试；如果问题持续，返回首页后重新进入。'}
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-md border px-4 py-2 text-sm hover:bg-neutral-100"
        >
          重试 / Retry
        </button>
        <a href="/" className="rounded-md border px-4 py-2 text-sm hover:bg-neutral-100">
          返回首页 / Home
        </a>
      </div>
    </main>
  );
}
