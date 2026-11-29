'use client';

import { useEffect } from 'react';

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
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-xl font-semibold">页面出错了 / Something went wrong</h1>
      <p className="max-w-md text-sm opacity-70">
        请重试；如果问题持续，返回首页后重新进入。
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
