"use client";

import Link from "next/link";
import { useState } from "react";
import { api, post } from "../../features/auth/session";

export default function VerifyEmailPage() {
  const [state, setState] = useState<"ready" | "pending" | "done">("ready");
  const [error, setError] = useState("");

  async function verify() {
    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      "token",
    );
    if (!token) {
      setError("Open the verification link from your email.");
      return;
    }
    setState("pending");
    setError("");
    try {
      await api<void>("auth/verify-email", post({ token }));
      window.history.replaceState(null, "", window.location.pathname);
      setState("done");
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Please try again.",
      );
      setState("ready");
    }
  }

  return (
    <main className="panel">
      <h1>Verify your email</h1>
      {state === "done" ? (
        <p role="status">
          Email verified. <Link href="/login">Sign in</Link>
        </p>
      ) : (
        <>
          <p>Confirm this email address for your Skill Trust account.</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="button"
            onClick={verify}
            disabled={state === "pending"}
          >
            {state === "pending" ? "Verifying…" : "Verify email"}
          </button>
        </>
      )}
    </main>
  );
}
