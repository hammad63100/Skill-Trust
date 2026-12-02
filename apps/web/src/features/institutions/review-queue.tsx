"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, authorized, post } from "../auth/session";

const labels = {
  PENDING: "Pending review",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  SUSPENDED: "Suspended",
} as const;
type Status = keyof typeof labels;
const actions: Record<Status, readonly Status[]> = {
  PENDING: ["UNDER_REVIEW"],
  UNDER_REVIEW: ["APPROVED", "REJECTED"],
  APPROVED: ["SUSPENDED"],
  REJECTED: [],
  SUSPENDED: [],
};
const actionLabels: Partial<Record<Status, string>> = {
  UNDER_REVIEW: "Start review",
  APPROVED: "Approve application",
  REJECTED: "Reject application",
  SUSPENDED: "Suspend institution",
};

type Application = {
  id: string;
  name: string;
  status: Status;
  submittedAt: string;
  officialEmail: string;
  website: string;
  country: string;
  institutionType: string;
  representative: string;
  accreditation: string;
  history: {
    actor: string;
    from: Status;
    to: Status;
    reason: string;
    at: string;
  }[];
};

type Queue = { applications: Application[]; nextCursor: string | null };

export function ReviewQueue({ token }: { token: string }) {
  const [filter, setFilter] = useState<Status | "">("");
  const [before, setBefore] = useState("");
  const [queue, setQueue] = useState<Queue>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams();
    if (filter) query.set("status", filter);
    if (before) query.set("before", before);
    api<Queue>(
      `admin/applications?${query}`,
      authorized(token, { signal: controller.signal }),
    )
      .then((data) => {
        if (!controller.signal.aborted) setQueue(data);
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [token, filter, before, revision]);

  function refresh(cursor = before) {
    setError("");
    setQueue(undefined);
    setBefore(cursor);
    setRevision((current) => current + 1);
  }

  return (
    <section className="workspace-card">
      <h2>Institution applications</h2>
      <label>
        Application status
        <select
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value as Status | "");
            setNotice("");
            refresh("");
          }}
        >
          <option value="">All statuses</option>
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!queue && !error && <p role="status">Loading applications…</p>}
      {queue?.applications.length === 0 && (
        <p>No applications match this status.</p>
      )}
      {queue?.applications.map((application) => (
        <ReviewCard
          key={application.id}
          application={application}
          token={token}
          onSaved={(updated) => {
            setNotice(`${updated.name}: ${labels[updated.status]}.`);
            refresh();
          }}
        />
      ))}
      <div className="review-actions">
        <button type="button" className="text-action" onClick={() => refresh()}>
          Refresh queue
        </button>
        {before && (
          <button
            type="button"
            className="text-action"
            onClick={() => refresh("")}
          >
            First page
          </button>
        )}
        {queue?.nextCursor && (
          <button
            type="button"
            className="text-action"
            onClick={() => refresh(queue.nextCursor!)}
          >
            Next page
          </button>
        )}
      </div>
    </section>
  );
}

function ReviewCard({
  application,
  token,
  onSaved,
}: {
  application: Application;
  token: string;
  onSaved: (application: Application) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const { application: updated } = await api<{ application: Application }>(
        `admin/applications/${application.id}`,
        authorized(token, { ...post(fields), method: "PATCH" }),
      );
      onSaved(updated);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save the review.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="review-card">
      <h3>{application.name}</h3>
      <p>
        <span className="application-status">{labels[application.status]}</span>{" "}
        · Submitted {new Date(application.submittedAt).toLocaleDateString()}
      </p>
      {application.status === "APPROVED" && (
        <p>
          Administrative approval recorded. See the blockchain registration
          panel for the current on-chain status.
        </p>
      )}
      <details>
        <summary>Application details and review history</summary>
        <dl>
          <dt>Type</dt>
          <dd>{application.institutionType}</dd>
          <dt>Country</dt>
          <dd>{application.country}</dd>
          <dt>Official email</dt>
          <dd>{application.officialEmail}</dd>
          <dt>Website</dt>
          <dd>{application.website}</dd>
          <dt>Representative</dt>
          <dd>{application.representative}</dd>
          <dt>Registration or accreditation</dt>
          <dd>{application.accreditation}</dd>
        </dl>
        {application.history.length > 0 && (
          <ol>
            {application.history.map((entry) => (
              <li key={entry.to}>
                {labels[entry.from]} → {labels[entry.to]} on{" "}
                {new Date(entry.at).toLocaleString()}. {entry.reason}
              </li>
            ))}
          </ol>
        )}
      </details>
      {actions[application.status].length > 0 && (
        <form className="review-form" onSubmit={submit}>
          <label>
            Review action
            <select name="status" defaultValue="" required>
              <option disabled value="">
                Choose an action
              </option>
              {actions[application.status].map((status) => (
                <option key={status} value={status}>
                  {actionLabels[status]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reason
            <textarea
              name="reason"
              required
              minLength={5}
              maxLength={500}
              rows={2}
            />
            <span className="hint">
              Applicants can see reasons for rejection and suspension.
            </span>
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="button" disabled={busy}>
            {busy ? "Saving…" : "Save review"}
          </button>
        </form>
      )}
    </article>
  );
}
