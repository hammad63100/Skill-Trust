"use client";

import { createContext, useContext, useState } from "react";

const Session = createContext<{
  token: string | null;
  setToken: (token: string | null) => void;
} | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  return (
    <Session.Provider value={{ token, setToken }}>{children}</Session.Provider>
  );
}

export function useSession() {
  const value = useContext(Session);
  if (!value) throw new Error("SessionProvider is required");
  return value;
}

export async function api<T>(route: string, options?: RequestInit): Promise<T> {
  const response = await apiResponse(route, options);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function apiResponse(route: string, options?: RequestInit) {
  const origin = process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://localhost:3001";
  let response: Response;
  try {
    response = await fetch(`${origin}/api/v1/${route}`, {
      ...options,
      cache: "no-store",
    });
  } catch {
    throw new Error("The service is unavailable. Try again in a moment.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const details = body?.error?.details;
    throw new Error(
      Array.isArray(details) && details.length
        ? details.join(" ")
        : (body?.error?.message ?? "The request could not be completed."),
    );
  }
  return response;
}

export function authorized(token: string, options?: RequestInit): RequestInit {
  const headers = new Headers(options?.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return { ...options, headers };
}

export function post(
  data: Record<string, FormDataEntryValue> | { token: string },
): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}
