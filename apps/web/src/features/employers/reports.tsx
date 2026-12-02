"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, apiResponse, authorized, post } from "../auth/session";
import {
  credentialFrom,
  shareTokenFrom,
  VerificationResult,
  type Verification,
} from "../verification/result";

type Report = { id: string; snapshot: Verification };

export function EmployerReports({ token }: { token: string }) {
  const [reports, setReports] = useState<Report[]>();
  const [latest, setLatest] = useState<Report>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    api<{ reports: Report[] }>(
      "employers/me/reports",
      authorized(token, { signal: request.signal }),
    )
      .then((value) => {
        if (!request.signal.aborted) setReports(value.reports);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [token]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The report request failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = String(form.get("credential")).trim();
    const shared = String(form.get("consent")).trim();
    setLatest(undefined);
    void run(async () => {
      const consentToken = shared ? shareTokenFrom(shared) : undefined;
      if (shared && !consentToken)
        throw new Error(
          "Enter the private link provided by the credential holder.",
        );
      let credentialId = credentialFrom(value);
      if (value && !credentialId)
        throw new Error("Enter a credential ID or its verification URL.");
      if (!credentialId && consentToken) {
        const shared = await api<{ result: Verification }>(
          "credential-shares/resolve",
          post({ token: consentToken }),
        );
        credentialId = shared.result.credentialId;
      }
      if (!credentialId)
        throw new Error(
          "Enter a credential ID, verification URL, or private sharing link.",
        );
      const report = await api<Report>(
        "employers/me/reports",
        authorized(
          token,
          post({
            credentialId,
            ...(consentToken ? { consentToken } : {}),
          }),
        ),
      );
      setLatest(report);
      setReports((current) => [report, ...(current ?? [])]);
    });
  }

  async function download(id: string) {
    const file = await apiResponse(
      `employers/me/reports/${id}/pdf`,
      authorized(token),
    );
    const url = URL.createObjectURL(await file.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `skill-trust-report-${id}.pdf`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-card issuer-workspace">
      <h2>Verification reports</h2>
      <form className="review-form" onSubmit={create}>
        <label>
          Credential ID or verification URL
          <input name="credential" maxLength={512} />
        </label>
        <label>
          Private sharing link (optional)
          <input name="consent" maxLength={512} autoComplete="off" />
        </label>
        <button type="submit" className="button" disabled={busy}>
          Verify and save report
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {latest && <VerificationResult result={latest.snapshot} />}
      <h3>Report history</h3>
      <p>
        Reports record the result at the time of the check. Private details are
        included in new downloads only while consent and the credential are
        valid.
      </p>
      {!reports && !error && <p role="status">Loading reports…</p>}
      {reports?.length === 0 && <p>No verification reports yet.</p>}
      {reports && (
        <ul>
          {reports.map((report) => (
            <li key={report.id} className="review-card">
              <strong>{report.snapshot.title ?? "Credential check"}</strong> ·{" "}
              {report.snapshot.status}
              <p>
                <time dateTime={report.snapshot.checkedAt}>
                  {report.snapshot.checkedAt}
                </time>{" "}
                (UTC)
              </p>
              <button
                type="button"
                className="text-action"
                disabled={busy}
                onClick={() => void run(() => download(report.id))}
              >
                Download report PDF
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
