"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, post, useSession } from "./session";

export function AuthForm({ registration = false }: { registration?: boolean }) {
  const router = useRouter();
  const { setToken } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (registration) {
        const result = await api<{ message: string }>(
          "auth/register",
          post(fields),
        );
        setMessage(result.message);
      } else {
        const result = await api<{ accessToken: string }>(
          "auth/login",
          post(fields),
        );
        setToken(result.accessToken);
        router.replace("/dashboard");
      }
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="panel">
      <h1>{registration ? "Create an account" : "Sign in"}</h1>
      <form onSubmit={submit}>
        {registration && (
          <label>
            Full name
            <input name="name" autoComplete="name" required maxLength={100} />
          </label>
        )}
        <label>
          Email address
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            maxLength={254}
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            minLength={registration ? 12 : undefined}
            maxLength={128}
            autoComplete={registration ? "new-password" : "current-password"}
            required
          />
          {registration && (
            <span className="hint">Use at least 12 characters.</span>
          )}
        </label>
        {registration && (
          <label>
            Account type
            <select name="accountType">
              <option value="student">Student or credential holder</option>
              <option value="institution">Institution applicant</option>
              <option value="employer">Employer</option>
            </select>
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <button className="button" disabled={busy}>
          {busy ? "Please wait…" : registration ? "Create account" : "Sign in"}
        </button>
      </form>
      <p className="switch">
        {registration ? (
          <>
            Already registered? <Link href="/login">Sign in</Link>
          </>
        ) : (
          <>
            New to Skill Trust? <Link href="/register">Create an account</Link>
          </>
        )}
      </p>
    </main>
  );
}
