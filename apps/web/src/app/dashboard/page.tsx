"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, authorized, useSession } from "../../features/auth/session";
import { InstitutionOnboarding } from "../../features/institutions/onboarding";
import { ReviewQueue } from "../../features/institutions/review-queue";
import { IssuerMemberships } from "../../features/institutions/issuers";
import { StudentCredentialList } from "../../features/students/credential-list";
import { EmployerProfile } from "../../features/employers/profile";

type Profile = {
  name: string;
  email: string;
  accountType: keyof typeof workspaceNames;
};
const workspaceNames = {
  student: "Student workspace",
  institution: "Institution applicant workspace",
  employer: "Employer workspace",
  platform_admin: "Platform administration",
};

export default function Dashboard() {
  const { token, setToken } = useSession();
  if (!token)
    return (
      <main className="panel">
        <h1>Sign in to continue</h1>
        <Link href="/login">Open sign in</Link>
      </main>
    );
  return <Workspace key={token} token={token} signOut={() => setToken(null)} />;
}

function Workspace({ token, signOut }: { token: string; signOut: () => void }) {
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<Profile>("auth/me", authorized(token, { signal: controller.signal }))
      .then((account) => {
        if (!controller.signal.aborted) setProfile(account);
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [token]);

  return (
    <main className="workspace">
      <div className="workspace-heading">
        <div>
          <h1>
            {profile ? workspaceNames[profile.accountType] : "Your workspace"}
          </h1>
          {profile && (
            <p>
              Signed in as {profile.name} · {profile.email}
            </p>
          )}
        </div>
        <button className="button" onClick={signOut}>
          Sign out
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!profile && !error && <p role="status">Loading your account…</p>}
      {profile?.accountType === "institution" && (
        <InstitutionOnboarding token={token} />
      )}
      {profile?.accountType === "platform_admin" && (
        <ReviewQueue token={token} />
      )}
      {profile?.accountType === "student" && <StudentCredentialList />}
      {profile?.accountType === "employer" && (
        <EmployerProfile token={token} email={profile.email} />
      )}
      {profile && profile.accountType !== "platform_admin" && (
        <IssuerMemberships token={token} />
      )}
    </main>
  );
}
