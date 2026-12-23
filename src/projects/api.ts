import { useCallback, useEffect, useState } from "react";
import i18n from "../i18n";
import { type ErrorCode, resources } from "../i18n/resources";

export class ApiError extends Error {
  readonly status: number;
  readonly code?: ErrorCode;
  constructor(status: number, message: string, code?: unknown) {
    super(message);
    this.status = status;
    if (typeof code === "string" && Object.hasOwn(resources.en.errors, code))
      this.code = code as ErrorCode;
  }
}

export async function api<T = void>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? "", data?.code);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function json(method: "POST" | "PATCH", data: object): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.code)
    return i18n.t(error.code, { ns: "errors" });
  return error instanceof Error &&
    error.message &&
    !(error instanceof TypeError)
    ? error.message
    : i18n.t("requestFailed", { ns: "errors" });
}

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<{
    data?: T;
    error?: Error;
    source?: typeof load;
    attempt?: number;
  }>({});
  useEffect(() => {
    const controller = new AbortController();
    setState({});
    load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted)
          setState({ data, source: load, attempt });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            error: error instanceof Error ? error : new Error(),
            source: load,
            attempt,
          });
      });
    return () => controller.abort();
  }, [load, attempt]);
  return {
    ...(state.source === load && state.attempt === attempt ? state : {}),
    retry: useCallback(() => retry((n) => n + 1), []),
  };
}
