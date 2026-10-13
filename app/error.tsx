"use client";

export default function ErrorBoundary({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main role="alert" style={{ padding: 24 }}>
      <h1>Something went wrong</h1>
      <p>The page hit an unexpected error. Your calendars were not changed.</p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
