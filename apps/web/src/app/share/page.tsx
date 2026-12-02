import type { Metadata } from "next";
import { SharedCheck } from "../../features/verification/public-check";

export const metadata: Metadata = {
  title: "Private credential | Skill Trust",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SharePage() {
  return (
    <main className="workspace">
      <h1>Private credential</h1>
      <SharedCheck />
    </main>
  );
}
