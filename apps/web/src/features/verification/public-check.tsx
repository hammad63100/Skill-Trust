"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, post } from "../auth/session";
import {
  credentialFrom,
  shareTokenFrom,
  VerificationResult,
  type Verification,
} from "./result";

export function VerificationSearch() {
  const [error, setError] = useState("");
  const router = useRouter();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = credentialFrom(
      String(new FormData(event.currentTarget).get("credential")),
    );
    if (!id) {
      setError(
        "Enter a credential ID or a verification URL from the certificate.",
      );
      return;
    }
    router.push(`/verify/${id}`);
  }
  return (
    <form className="review-form" onSubmit={submit}>
      <label>
        Credential ID or verification URL
        <input name="credential" maxLength={512} required />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button">
        Verify credential
      </button>
    </form>
  );
}

export function PublicCheck({ id }: { id: string }) {
  const [value, setValue] = useState<Verification>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    api<Verification>(`verification/${id}`, { signal: request.signal })
      .then((result) => {
        if (!request.signal.aborted) setValue(result);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [id, revision]);
  return (
    <>
      {!value && !error && (
        <p role="status">Checking the confirmed registry…</p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {value && (
        <div aria-live="polite">
          <VerificationResult result={value} />
        </div>
      )}
      {(error || value) && (
        <button
          type="button"
          className="text-action"
          onClick={() => {
            setValue(undefined);
            setError("");
            setRevision((n) => n + 1);
          }}
        >
          Check again
        </button>
      )}
    </>
  );
}

type Shared = {
  result: Verification;
  details: Record<string, string | string[] | null>;
  expiresAt: string;
};
export function SharedCheck() {
  const [value, setValue] = useState<Shared>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const token = shareTokenFrom(window.location.href);
    Promise.resolve()
      .then(() => {
        if (request.signal.aborted) return;
        if (!token) {
          setError("Open the private link sent by the credential holder.");
          return;
        }
        return api<Shared>("credential-shares/resolve", {
          ...post({ token }),
          signal: request.signal,
        }).then((result) => {
          if (!request.signal.aborted) setValue(result);
        });
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [revision]);
  return (
    <>
      {!value && !error && <p role="status">Checking sharing permissions…</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {value && (
        <>
          <VerificationResult result={value.result} details={value.details} />
          <p>
            Link expires at{" "}
            <time dateTime={value.expiresAt}>{value.expiresAt}</time> (UTC).
          </p>
        </>
      )}
      {(error || value) && (
        <button
          type="button"
          className="text-action"
          onClick={() => {
            setError("");
            setValue(undefined);
            setRevision((n) => n + 1);
          }}
        >
          Check again
        </button>
      )}
    </>
  );
}
