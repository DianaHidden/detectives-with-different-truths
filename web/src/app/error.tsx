"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="page narrow">
      <h1>Something went wrong</h1>
      <p className="muted">The page hit an unexpected problem. Your game on the chain is not affected.</p>
      <button className="cta" style={{ border: 0, cursor: "pointer" }} onClick={reset}>
        Try again
      </button>
    </main>
  );
}
