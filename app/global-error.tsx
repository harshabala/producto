"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <main role="alert" style={{ padding: 24, fontFamily: "sans-serif" }}>
          <h1>Producto is unavailable</h1>
          <p>An unexpected error occurred. Your calendars were not changed.</p>
          <button type="button" onClick={reset}>
            Reload
          </button>
        </main>
      </body>
    </html>
  );
}
