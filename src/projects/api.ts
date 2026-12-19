import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = void>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(
      res.status,
      data?.error ?? "Не удалось выполнить запрос.",
    );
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
  return error instanceof Error
    ? error.message
    : "Не удалось выполнить запрос.";
}

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<{
    data?: T;
    error?: string;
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
          setState({ error: errorMessage(error), source: load, attempt });
      });
    return () => controller.abort();
  }, [load, attempt]);
  return {
    ...(state.source === load && state.attempt === attempt ? state : {}),
    retry: useCallback(() => retry((n) => n + 1), []),
  };
}
