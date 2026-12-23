"use client";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="max-w-xl">
      <h1>This page could not be loaded</h1>
      <p className="mt-3 text-ink-2">Your records are safe. The database may be unreachable, or its tables may be missing if this is a new installation. The README explains how to create them.</p>
      {error.message && <p className="mt-3 text-sm text-ink-3">{error.message}</p>}
      <button type="button" className="btn btn-primary mt-5" onClick={reset}>Try again</button>
    </div>
  );
}
