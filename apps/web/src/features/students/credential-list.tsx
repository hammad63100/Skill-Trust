import Link from "next/link";

export function StudentCredentialList() {
  return (
    <section className="workspace-card" aria-labelledby="student-credentials">
      <h2 id="student-credentials">My credentials</h2>
      <p>Your credentials will appear here when an institution issues them.</p>
      <Link className="text-action" href="/institutions">
        Browse institutions
      </Link>
    </section>
  );
}
