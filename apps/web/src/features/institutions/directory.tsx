"use client";

import { useEffect, useState } from "react";
import { api } from "../auth/session";

const institutionTypes: Record<string, string> = {
  university: "University",
  academy: "Academy",
  "training-provider": "Training provider",
  other: "Institution",
};

type DirectoryPage = {
  institutions: {
    id: string;
    name: string;
    country: string;
    website: string;
    institutionType: string;
  }[];
  nextCursor: string | null;
};

function safeWebsite(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return undefined;
  }
}

export function InstitutionDirectory() {
  const [before, setBefore] = useState("");
  const [page, setPage] = useState<DirectoryPage>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    const query = before ? `?before=${encodeURIComponent(before)}` : "";
    api<DirectoryPage>(`institutions/directory${query}`, {
      signal: request.signal,
    })
      .then((result) => {
        if (!request.signal.aborted) setPage(result);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [before, retry]);

  function navigate(cursor: string) {
    setPage(undefined);
    setError("");
    setBefore(cursor);
  }

  const next = page?.nextCursor;
  if (error)
    return (
      <section className="workspace-card">
        <p className="error" role="alert">
          {error}
        </p>
        <button
          className="text-action"
          type="button"
          onClick={() => {
            setError("");
            setRetry((value) => value + 1);
          }}
        >
          Try again
        </button>
      </section>
    );
  if (!page) return <p role="status">Loading institutions…</p>;
  return (
    <>
      {page.institutions.length === 0 && (
        <p className="workspace-card">
          {before
            ? "There are no more institutions to show."
            : "No approved institutions are listed yet."}
        </p>
      )}
      <ul className="directory-grid" aria-label="Approved institutions">
        {page.institutions.map((institution) => {
          const website = safeWebsite(institution.website);
          return (
            <li key={institution.id} className="workspace-card">
              <h2>{institution.name}</h2>
              <p>
                {institutionTypes[institution.institutionType] ?? "Institution"}{" "}
                · {institution.country}
              </p>
              {website && (
                <a className="text-action directory-link" href={website}>
                  Visit website
                  <span className="sr-only"> for {institution.name}</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <div className="review-actions">
        {before && (
          <button
            className="text-action"
            type="button"
            onClick={() => navigate("")}
          >
            First page
          </button>
        )}
        {next && (
          <button
            className="text-action"
            type="button"
            onClick={() => navigate(next)}
          >
            Next page
          </button>
        )}
      </div>
    </>
  );
}
