import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Producto",
  description: "Conversational calendar with LLM, image ingestion, and multi-provider sync"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
