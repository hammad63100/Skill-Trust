"use client";

import { useState, type FormEvent } from "react";
import { api, authorized } from "../auth/session";
import { fieldLabels } from "../verification/result";

type Share = { id: string; fields: string[]; expiresAt: string };

export function ShareControls({
  token,
  credentialId,
}: {
  token: string;
  credentialId: string;
}) {
  const route = `credential-shares/${credentialId}`;
  const [shares, setShares] = useState<Share[]>();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(action: () => Promise<void>) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await action();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The sharing request failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function load() {
    setShares(
      (await api<{ shares: Share[] }>(route, authorized(token))).shares,
    );
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = form.getAll("fields");
    const hours = Number(form.get("hours"));
    setUrl("");
    void run(async () => {
      const result = await api<{ share: Share; token: string }>(
        `${route}/create`,
        authorized(token, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields, hours }),
        }),
      );
      setUrl(`${window.location.origin}/share#token=${result.token}`);
      setShares((current) => [result.share, ...(current ?? [])]);
    });
  }

  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open && !shares && !busy) void run(load);
      }}
    >
      <summary>Share private details</summary>
      <p>
        Anyone with the link can see the fields you select until it expires or
        you revoke it.
      </p>
      <form className="review-form" onSubmit={create}>
        <fieldset className="issuer-permissions">
          <legend>Details to disclose</legend>
          {Object.entries(fieldLabels).map(([field, label]) => (
            <label key={field}>
              <input type="checkbox" name="fields" value={field} /> {label}
            </label>
          ))}
        </fieldset>
        <label>
          Link lifetime
          <select name="hours" defaultValue="24">
            <option value="1">1 hour</option>
            <option value="24">24 hours</option>
            <option value="168">7 days</option>
          </select>
        </label>
        <button type="submit" className="button" disabled={busy}>
          Create private link
        </button>
      </form>
      {url && (
        <div className="review-form">
          <label>
            Copy this link now
            <input
              readOnly
              value={url}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <button
            type="button"
            className="text-action"
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(url);
                setNotice("Link copied.");
              })
            }
          >
            Copy link
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {shares && (
        <ul>
          {shares.map((share) => (
            <li key={share.id} className="review-card">
              <p>
                {share.fields.map((field) => fieldLabels[field]).join(", ")}
              </p>
              <p>
                Expires{" "}
                <time dateTime={share.expiresAt}>{share.expiresAt}</time> (UTC)
              </p>
              <button
                type="button"
                className="text-action"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api(
                      `${route}/${share.id}`,
                      authorized(token, { method: "DELETE" }),
                    );
                    setShares((current) =>
                      current?.filter((item) => item.id !== share.id),
                    );
                    setUrl("");
                    setNotice("Sharing link revoked.");
                  })
                }
              >
                Revoke sharing link
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
