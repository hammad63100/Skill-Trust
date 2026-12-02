"use client";

import { useEffect, useState } from "react";
import { api, authorized } from "../auth/session";

type Operations = {
  alerts: string[];
  chain: {
    configured: boolean;
    confirmedHead: number | null;
    indexedThrough: number | null;
    lag: number | null;
  };
  metrics: { kind: string; status: number; count: number }[];
  events: { kind: string; status: number; durationMs: number; at: string }[];
  audit: {
    institution: string;
    action: string;
    actor: string;
    reason: string;
    at: string;
  }[];
  transactions: {
    id: string;
    kind: string;
    state: string;
    transactionHash: string | null;
    credentialId: string | null;
    reason: string | null;
    at: string;
  }[];
};

export function OperationsDashboard({ token }: { token: string }) {
  const [data, setData] = useState<Operations>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    api<Operations>(
      "admin/operations",
      authorized(token, { signal: request.signal }),
    )
      .then((value) => {
        if (!request.signal.aborted) setData(value);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [token, revision]);
  return (
    <section className="workspace-card issuer-workspace">
      <h2>Operations and audit</h2>
      <button
        className="text-action"
        type="button"
        onClick={() => {
          setError("");
          setData(undefined);
          setRevision((n) => n + 1);
        }}
      >
        Refresh operations
      </button>
      {!data && !error && <p role="status">Loading operations…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <h3>Alerts</h3>
          {data.alerts.length ? (
            <ul>
              {data.alerts.map((alert) => (
                <li key={alert}>{alert}</li>
              ))}
            </ul>
          ) : (
            <p>No alerts.</p>
          )}
          <p>
            {data.chain.configured
              ? `Confirmed head: ${data.chain.confirmedHead ?? "unavailable"} · Indexed through: ${data.chain.indexedThrough ?? "unavailable"} · Lag: ${data.chain.lag ?? "unavailable"}`
              : "Blockchain monitoring is awaiting configuration."}
          </p>
          <details>
            <summary>Request metrics (24 hours)</summary>
            {data.metrics.length ? (
              <ul>
                {data.metrics.map((metric) => (
                  <li key={metric.kind + metric.status}>
                    {metric.kind} · HTTP {metric.status} · {metric.count}{" "}
                    requests
                  </li>
                ))}
              </ul>
            ) : (
              <p>No request metrics yet.</p>
            )}
          </details>
          <details>
            <summary>Recent security and service events</summary>
            {data.events.length ? (
              <ul>
                {data.events.map((event, index) => (
                  <li key={event.at + index}>
                    <time dateTime={event.at}>{event.at}</time> · {event.kind} ·
                    HTTP {event.status} · {event.durationMs} ms
                  </li>
                ))}
              </ul>
            ) : (
              <p>No events yet.</p>
            )}
          </details>
          <details>
            <summary>Institution decisions</summary>
            {data.audit.length ? (
              <ul>
                {data.audit.map((event) => (
                  <li
                    key={event.at + event.actor + event.institution}
                    className="review-card"
                  >
                    <strong>
                      {event.institution} · {event.action}
                    </strong>
                    <p>{event.reason}</p>
                    <p>
                      <time dateTime={event.at}>{event.at}</time> · Reviewer{" "}
                      <code>{event.actor}</code>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No review decisions yet.</p>
            )}
          </details>
          <details>
            <summary>Blockchain transactions</summary>
            {data.transactions.length ? (
              <ul>
                {data.transactions.map((event) => (
                  <li key={event.id} className="review-card">
                    <strong>
                      {event.kind} · {event.state}
                    </strong>{" "}
                    · <time dateTime={event.at}>{event.at}</time>
                    {event.reason && (
                      <p>
                        Reason:{" "}
                        {event.reason.replaceAll("_", " ").toLowerCase()}
                      </p>
                    )}
                    {event.credentialId && (
                      <p>
                        Credential <code>{event.credentialId}</code>
                      </p>
                    )}
                    {event.transactionHash && (
                      <p>
                        Transaction <code>{event.transactionHash}</code>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No transactions yet.</p>
            )}
          </details>
        </>
      )}
    </section>
  );
}
