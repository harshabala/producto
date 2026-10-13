import Link from "next/link";

export default function NotFound() {
  return (
    <main style={{ padding: 24 }}>
      <h1>Page not found</h1>
      <Link href="/">Back to calendar</Link>
    </main>
  );
}
