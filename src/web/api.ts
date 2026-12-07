import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

export class ApiFailure extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** fetch for /api. The session is an HttpOnly cookie, so nothing to attach. Errors carry the API's message. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: init.method ?? "GET",
    headers: init.body === undefined ? {} : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiFailure(response.status, body.error ?? "Something went wrong. Try again.");
  return body as T;
}

/** Signs out on the server, then drops every cached query so the sign-in page shows. */
export function useSignOut() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    queryClient.clear();
    window.location.assign("/sign-in");
  }, [queryClient]);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}
