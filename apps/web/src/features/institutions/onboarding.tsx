"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, authorized, post } from "../auth/session";
import { IssuerRoster } from "./issuers";
import { CredentialTemplates } from "./templates";

const statusLabels = {
  PENDING: "Pending review",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  SUSPENDED: "Suspended",
};

type ApplicationResponse = {
  application: {
    name: string;
    status: keyof typeof statusLabels;
    submittedAt: string;
    decisionReason?: string;
  } | null;
};

export function InstitutionOnboarding({ token }: { token: string }) {
  const [result, setResult] = useState<ApplicationResponse>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api<ApplicationResponse>(
      "institutions/application/me",
      authorized(token, { signal: request.signal }),
    )
      .then((data) => {
        if (!request.signal.aborted) setResult(data);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [token, refresh]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setBusy(true);
    try {
      setResult(
        await api<ApplicationResponse>(
          "institutions",
          authorized(token, post(fields)),
        ),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The application could not be submitted.",
      );
    } finally {
      setBusy(false);
    }
  }

  const application = result?.application;
  function reload() {
    setError("");
    setRefresh((current) => current + 1);
  }

  return (
    <section className="workspace-card">
      <h2>Institution application</h2>
      {error && (
        <div role="alert">
          <p className="error">{error}</p>
          <button className="text-action" type="button" onClick={reload}>
            Check application status
          </button>
        </div>
      )}
      {!result && !error && <p role="status">Checking your application…</p>}
      {application && (
        <div role="status">
          <span className="application-status">
            {statusLabels[application.status]}
          </span>
          <p>
            <strong>{application.name}</strong>
          </p>
          <p>
            Submitted{" "}
            <time dateTime={application.submittedAt}>
              {new Date(application.submittedAt).toLocaleDateString(undefined, {
                dateStyle: "long",
              })}
            </time>
            .
          </p>
          {application.decisionReason && <p>{application.decisionReason}</p>}
          {application.status === "APPROVED" && (
            <p>
              Administrative approval recorded. See the blockchain registration
              panel for the current on-chain status.
            </p>
          )}
          <button className="text-action" type="button" onClick={reload}>
            Refresh status
          </button>
        </div>
      )}
      {result && !application && (
        <form className="application-form" onSubmit={submit}>
          <label>
            Institution name
            <input name="name" minLength={2} maxLength={120} required />
          </label>
          <label>
            Official email
            <input name="officialEmail" type="email" maxLength={254} required />
          </label>
          <label>
            Website
            <input
              name="website"
              type="url"
              maxLength={512}
              placeholder="https://example.edu"
              required
            />
          </label>
          <label>
            Country
            <input name="country" minLength={2} maxLength={100} required />
          </label>
          <label>
            Institution type
            <select name="institutionType" defaultValue="" required>
              <option value="" disabled>
                Choose a type
              </option>
              <option value="university">University</option>
              <option value="academy">Academy</option>
              <option value="training-provider">Training provider</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Authorized representative
            <input
              name="representative"
              minLength={2}
              maxLength={120}
              required
            />
          </label>
          <label className="application-wide">
            Registration or accreditation details
            <textarea
              name="accreditation"
              rows={4}
              minLength={10}
              maxLength={2000}
              required
            />
          </label>
          <div className="application-wide">
            <button className="button" disabled={busy}>
              {busy ? "Submitting…" : "Submit application"}
            </button>
          </div>
        </form>
      )}
      {application?.status === "APPROVED" && <IssuerRoster token={token} />}
      {application?.status === "APPROVED" && (
        <CredentialTemplates token={token} />
      )}
    </section>
  );
}
