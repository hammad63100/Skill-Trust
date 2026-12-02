"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, authorized, useSession } from "../../features/auth/session";
import { InstitutionOnboarding } from "../../features/institutions/onboarding";
import { ReviewQueue } from "../../features/institutions/review-queue";
import { IssuerMemberships } from "../../features/institutions/issuers";
import { StudentCredentialList } from "../../features/students/credential-list";
import { EmployerProfile } from "../../features/employers/profile";
import { EmployerReports } from "../../features/employers/reports";
import { OperationsDashboard } from "../../features/operations/dashboard";
import { BlockchainWorkspace } from "../../features/chain/workspace";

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
  const [retry, setRetry] = useState(0);
  const [workspace, setWorkspace] = useState<"account" | "issuer">("account");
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
  }, [token, retry]);

  const title = profile && workspaceNames[profile.accountType];
  const isIssuerWorkspace = workspace === "issuer";

  return (
    <main className="workspace">
      <div className="workspace-heading">
        <div>
          <h1>
            {isIssuerWorkspace
              ? "Issuer workspace"
              : (title ?? "Your workspace")}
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
        <div>
          <p className="error" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="text-action"
            onClick={() => {
              setError("");
              setRetry((value) => value + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}
      {!profile && !error && <p role="status">Loading your account…</p>}
      {profile && profile.accountType !== "platform_admin" && (
        <nav className="workspace-switch" aria-label="Switch workspace">
          <button
            type="button"
            aria-pressed={!isIssuerWorkspace}
            onClick={() => setWorkspace("account")}
          >
            {title}
          </button>
          <button
            type="button"
            aria-pressed={isIssuerWorkspace}
            onClick={() => setWorkspace("issuer")}
          >
            Issuer workspace
          </button>
        </nav>
      )}
      {!isIssuerWorkspace && profile?.accountType === "institution" && (
        <InstitutionOnboarding token={token} />
      )}
      {profile?.accountType === "platform_admin" && (
        <>
          <ReviewQueue token={token} />
          <OperationsDashboard token={token} />
        </>
      )}
      {!isIssuerWorkspace &&
        (profile?.accountType === "platform_admin" ||
          profile?.accountType === "institution") && (
          <BlockchainWorkspace
            key="governance"
            token={token}
            mode="governance"
          />
        )}
      {!isIssuerWorkspace && profile?.accountType === "student" && (
        <StudentCredentialList token={token} />
      )}
      {!isIssuerWorkspace && profile?.accountType === "employer" && (
        <>
          <EmployerProfile token={token} email={profile.email} />
          <EmployerReports token={token} />
        </>
      )}
      {isIssuerWorkspace &&
        profile &&
        profile.accountType !== "platform_admin" && (
          <>
            <IssuerMemberships token={token} />
            <BlockchainWorkspace key="issuance" token={token} mode="issuance" />
          </>
        )}
    </main>
  );
}
