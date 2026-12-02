"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, useSession } from "../../features/auth/session";

type Profile = {
  name: string;
  email: string;
  accountType: keyof typeof workspaceNames;
};
const workspaceNames = {
  student: "Student workspace",
  institution: "Institution applicant workspace",
  employer: "Employer workspace",
};

export default function Dashboard() {
  const { token, setToken } = useSession();
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    api<Profile>("me", {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((account) => {
        if (!controller.signal.aborted) setProfile(account);
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [token]);

  if (!token)
    return (
      <main className="panel">
        <h1>Sign in to continue</h1>
        <Link href="/login">Open sign in</Link>
      </main>
    );

  return (
    <main className="panel">
      <h1>
        {profile ? workspaceNames[profile.accountType] : "Your workspace"}
      </h1>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : profile ? (
        <p>
          Signed in as {profile.name} ({profile.email}).
        </p>
      ) : (
        <p role="status">Loading your account…</p>
      )}
      <button
        className="button"
        onClick={() => {
          setProfile(undefined);
          setError("");
          setToken(null);
        }}
      >
        Sign out
      </button>
    </main>
  );
}
