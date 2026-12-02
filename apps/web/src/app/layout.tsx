import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/inter";
import "./globals.css";
import { SessionProvider } from "../features/auth/session";

export const metadata: Metadata = {
  title: "Skill Trust",
  description: "Issue, manage and verify digital credentials.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link className="wordmark" href="/">
            <span className="brand-mark" aria-hidden="true">
              S
            </span>
            Skill Trust
          </Link>
          <nav className="site-nav" aria-label="Main navigation">
            <Link href="/verify">Verify</Link>
            <Link href="/institutions">Institutions</Link>
            <Link href="/login">Sign in</Link>
          </nav>
        </header>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
