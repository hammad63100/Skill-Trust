import Link from "next/link";

export default function Home() {
  return (
    <main className="hero">
      <div>
        <h1>Credentials you can trust.</h1>
        <p>
          Skill Trust is a workspace for students, institutions and employers to
          manage and verify digital credentials.
        </p>
        <Link className="button" href="/register">
          Create an account
        </Link>
      </div>
      <div className="hero-art" aria-hidden="true">
        <span>✓</span>
      </div>
    </main>
  );
}
