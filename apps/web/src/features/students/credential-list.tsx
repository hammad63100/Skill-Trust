"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, apiResponse, authorized } from "../auth/session";
import { ShareControls } from "./shares";

type Credential = {
  id: string;
  title: string;
  institution: string;
  issuedAt: string;
  expiresAt: string | null;
  transactionHash: string;
  documentReady: boolean;
};

type Details = {
  recipientName: string;
  description: string;
  skills: string[];
  gradeOrScore: string | null;
  assessment: string | null;
  schemaVersion: number;
  commitment: string;
};

function CredentialDetails({ id, token }: { id: string; token: string }) {
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError("");
    try {
      setDetails(
        await api<Details>(
          `chain/credentials/mine/${encodeURIComponent(id)}`,
          authorized(token),
        ),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not load credential details.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open && !details && !busy) void load();
      }}
    >
      <summary>Credential details</summary>
      {busy && <p role="status">Loading details…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {details && (
        <dl>
          <dt>Recipient</dt>
          <dd>{details.recipientName}</dd>
          {details.description && (
            <>
              <dt>Description</dt>
              <dd>{details.description}</dd>
            </>
          )}
          {details.skills.length > 0 && (
            <>
              <dt>Skills</dt>
              <dd>{details.skills.join(", ")}</dd>
            </>
          )}
          {details.gradeOrScore && (
            <>
              <dt>Grade or score</dt>
              <dd>{details.gradeOrScore}</dd>
            </>
          )}
          {details.assessment && (
            <>
              <dt>Assessment</dt>
              <dd>{details.assessment}</dd>
            </>
          )}
          <dt>Template version</dt>
          <dd>{details.schemaVersion}</dd>
          <dt>Commitment</dt>
          <dd>
            <code>{details.commitment}</code>
          </dd>
        </dl>
      )}
    </details>
  );
}

export function StudentCredentialList({ token }: { token: string }) {
  const [credentials, setCredentials] = useState<Credential[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [downloading, setDownloading] = useState<string | null>(null);
  useEffect(() => {
    const request = new AbortController();
    api<{ credentials: Credential[] }>(
      "chain/credentials/mine",
      authorized(token, { signal: request.signal }),
    )
      .then((data) => {
        if (!request.signal.aborted) setCredentials(data.credentials);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [token, revision]);

  async function download(id: string) {
    setError("");
    setDownloading(id);
    try {
      const response = await apiResponse(
        `chain/credentials/mine/${encodeURIComponent(id)}/pdf`,
        authorized(token),
      );
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `skill-trust-${id}.pdf`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not download the certificate.",
      );
    } finally {
      setDownloading(null);
    }
  }
  return (
    <section className="workspace-card" aria-labelledby="student-credentials">
      <h2 id="student-credentials">My credentials</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!credentials && !error && <p role="status">Loading credentials…</p>}
      {credentials?.length === 0 && (
        <>
          <p>
            Your credentials will appear here when an institution issues them.
          </p>
          <Link className="text-action" href="/institutions">
            Browse institutions
          </Link>
        </>
      )}
      {credentials?.map((credential) => (
        <article className="review-card" key={credential.id}>
          <h3>{credential.title}</h3>
          <p>
            {credential.institution} · Issued {credential.issuedAt.slice(0, 10)}
          </p>
          {credential.expiresAt && (
            <p>Expires {credential.expiresAt.slice(0, 10)} (UTC).</p>
          )}
          <p>
            <code>{credential.transactionHash}</code>
          </p>
          <CredentialDetails
            id={credential.id}
            token={token}
            key={credential.transactionHash}
          />
          <ShareControls token={token} credentialId={credential.id} />
          <Link className="text-action" href={`/verify/${credential.id}`}>
            Check public status
          </Link>
          <div className="review-actions">
            {credential.documentReady ? (
              <button
                type="button"
                className="button"
                disabled={Boolean(downloading)}
                onClick={() => void download(credential.id)}
              >
                {downloading === credential.id
                  ? "Downloading…"
                  : "Download certificate PDF"}
              </button>
            ) : (
              <span role="status">Certificate PDF is being prepared.</span>
            )}
          </div>
        </article>
      ))}
      <button
        type="button"
        className="text-action"
        onClick={() => {
          setError("");
          setRevision((n) => n + 1);
        }}
      >
        Refresh credentials
      </button>
    </section>
  );
}
