let token: string | null = null;
let sessionExpiredHandler:
  ((expiredToken: string, reasonCode?: string) => void) | undefined;
export const setAccessToken = (value: string | null) => {
  token = value;
};
export function onSessionExpired(
  handler: (expiredToken: string, reasonCode?: string) => void,
) {
  sessionExpiredHandler = handler;
  return () => {
    if (sessionExpiredHandler === handler) sessionExpiredHandler = undefined;
  };
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fields?: { fieldErrors?: Record<string, string[]> },
    public code?: string,
  ) {
    super(message);
  }
}

export function apiFieldErrorMessage(error: unknown) {
  if (!(error instanceof ApiError)) return "";
  return Object.values(error.fields?.fieldErrors ?? {})
    .flat()
    .join(" ");
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  draftToken?: string;
  signal?: AbortSignal;
}

async function apiResponse(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const requestToken = token;
  const headers: Record<string, string> = {};
  if (requestToken) headers.Authorization = `Bearer ${requestToken}`;
  if (options.draftToken) headers["X-Draft-Token"] = options.draftToken;
  const isForm = options.body instanceof FormData;
  if (options.body && !isForm) headers["Content-Type"] = "application/json";
  const base =
    (import.meta as ImportMeta & { env: Record<string, string> }).env
      .VITE_API_URL ?? "";
  const response = await fetch(`${base}/api/v1${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body
      ? isForm
        ? (options.body as FormData)
        : JSON.stringify(options.body)
      : undefined,
    signal: options.signal,
    cache: "no-store",
  });
  if (response.ok) return response;
  const data = await response.json().catch(() => null);
  if (
    (response.status === 401 || response.status === 403) &&
    ["SESSION_EXPIRED", "SESSION_REVOKED", "ACCOUNT_BLOCKED"].includes(
      data?.error?.code,
    ) &&
    requestToken &&
    requestToken === token
  )
    sessionExpiredHandler?.(requestToken, data.error.code);
  throw new ApiError(
    data?.error?.message ?? "Não foi possível conectar. Tente novamente.",
    response.status,
    data?.error?.fields,
    typeof data?.error?.code === "string" ? data.error.code : undefined,
  );
}

export async function api<T>(
  path: string,
  options?: ApiRequestOptions,
): Promise<T> {
  const response = await apiResponse(path, options);
  return (await response.json().catch(() => null)) as T;
}

export async function apiBlob(
  path: string,
  options?: ApiRequestOptions,
): Promise<Blob> {
  return (await apiResponse(path, options)).blob();
}
