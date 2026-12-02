"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, authorized, post } from "../auth/session";

type Employer = {
  organization: string;
  businessEmail: string;
  jobTitle: string;
  website: string;
};
type ProfileResponse = { profile: Employer | null };
const route = "employers/me";

export function EmployerProfile({
  token,
  email,
}: {
  token: string;
  email: string;
}) {
  const [data, setData] = useState<ProfileResponse>();
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api<ProfileResponse>(route, authorized(token, { signal: request.signal }))
      .then((result) => {
        if (!request.signal.aborted) setData(result);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setLoadError(failure.message);
      });
    return () => request.abort();
  }, [token, retry]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setSaveError("");
    setNotice("");
    try {
      const result = await api<ProfileResponse>(
        route,
        authorized(token, { ...post(fields), method: "PUT" }),
      );
      setData(result);
      setNotice("Employer profile saved.");
    } catch (failure) {
      setSaveError(
        failure instanceof Error
          ? failure.message
          : "The profile could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  const profile = data?.profile;
  return (
    <section className="workspace-card">
      <h2>Employer profile</h2>
      <p>Your business information is private to this account.</p>
      {loadError && (
        <div>
          <p className="error" role="alert">
            {loadError}
          </p>
          <button
            className="text-action"
            type="button"
            onClick={() => {
              setLoadError("");
              setRetry((value) => value + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}
      {!data && !loadError && <p role="status">Loading employer profile…</p>}
      {data && (
        <form
          className="review-form"
          key={JSON.stringify(profile)}
          onSubmit={save}
        >
          <label>
            Organization
            <input
              name="organization"
              minLength={2}
              maxLength={120}
              required
              defaultValue={profile?.organization}
            />
          </label>
          <label>
            Business email
            <input
              name="businessEmail"
              type="email"
              maxLength={254}
              required
              defaultValue={profile?.businessEmail ?? email}
            />
          </label>
          <label>
            Job title
            <input
              name="jobTitle"
              minLength={2}
              maxLength={120}
              required
              defaultValue={profile?.jobTitle}
            />
          </label>
          <label>
            Website (optional)
            <input
              name="website"
              type="url"
              maxLength={512}
              placeholder="https://example.com"
              defaultValue={profile?.website}
            />
          </label>
          {saveError && (
            <p className="error" role="alert">
              {saveError}
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          <button className="button" disabled={busy}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </form>
      )}
    </section>
  );
}
