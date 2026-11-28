/**
 * User-facing error model.
 *
 * The API layer used to throw plain `Error("list cases failed: 500")`, and
 * screens rendered `error.message` verbatim — so a backend outage surfaced
 * as an HTTP status code in a red bar. Everything a person can read should
 * come from this module instead:
 *
 *   const info = describeApiError(err);        // { titleKey, bodyKey, retryable }
 *   <ErrorNotice {...info} onRetry={refetch} />
 *
 * `ApiError` keeps the technical detail (status, endpoint) on the instance
 * for logs and devtools, but never renders it.
 */

export type ApiErrorKind =
  | "offline" // fetch itself failed — no server, DNS, proxy
  | "unauthorized" // 401
  | "forbidden" // 403
  | "notFound" // 404
  | "conflict" // 409
  | "rateLimited" // 429
  | "server" // 5xx
  | "timeout" // request aborted
  | "unknown";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;

  constructor(kind: ApiErrorKind, status?: number, detail?: string) {
    // Keep `.message` machine-oriented: it is for logs, never for the UI.
    super(detail ?? `${kind}${status ? ` (${status})` : ""}`);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

export function kindFromStatus(status: number): ApiErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  if (status === 409) return "conflict";
  if (status === 429) return "rateLimited";
  if (status >= 500) return "server";
  if (status >= 400) return "unknown";
  return "unknown";
}

export function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: string }).name === "AbortError"
  );
}

/** Classify anything that reached a `catch` block. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (isAbortError(err)) return new ApiError("timeout");
  if (err instanceof TypeError) return new ApiError("offline");
  return new ApiError("unknown");
}

export interface ErrorCopy {
  titleKey: string;
  titleDefault: string;
  bodyKey: string;
  bodyDefault: string;
  retryable: boolean;
}

const COPY: Record<ApiErrorKind, ErrorCopy> = {
  offline: {
    titleKey: "errors.offline.title",
    titleDefault: "无法连接到服务",
    bodyKey: "errors.offline.body",
    bodyDefault: "服务可能尚未启动，或网络暂时中断。请确认后重试。",
    retryable: true,
  },
  unauthorized: {
    titleKey: "errors.unauthorized.title",
    titleDefault: "登录状态已过期",
    bodyKey: "errors.unauthorized.body",
    bodyDefault: "重新登录后即可继续当前操作。",
    retryable: false,
  },
  forbidden: {
    titleKey: "errors.forbidden.title",
    titleDefault: "没有访问权限",
    bodyKey: "errors.forbidden.body",
    bodyDefault: "当前账号无权访问这部分内容，请联系管理员开通。",
    retryable: false,
  },
  notFound: {
    titleKey: "errors.notFound.title",
    titleDefault: "内容不存在",
    bodyKey: "errors.notFound.body",
    bodyDefault: "它可能已被删除，或链接已经失效。",
    retryable: false,
  },
  conflict: {
    titleKey: "errors.conflict.title",
    titleDefault: "操作发生冲突",
    bodyKey: "errors.conflict.body",
    bodyDefault: "数据已被其他操作修改，请刷新后重试。",
    retryable: true,
  },
  rateLimited: {
    titleKey: "errors.rateLimited.title",
    titleDefault: "请求过于频繁",
    bodyKey: "errors.rateLimited.body",
    bodyDefault: "稍等片刻再试即可。",
    retryable: true,
  },
  server: {
    titleKey: "errors.server.title",
    titleDefault: "服务暂时不可用",
    bodyKey: "errors.server.body",
    bodyDefault: "服务端处理这次请求时出错，稍后重试通常可以恢复。",
    retryable: true,
  },
  timeout: {
    titleKey: "errors.timeout.title",
    titleDefault: "请求超时",
    bodyKey: "errors.timeout.body",
    bodyDefault: "服务响应时间过长，请重试一次。",
    retryable: true,
  },
  unknown: {
    titleKey: "errors.unknown.title",
    titleDefault: "操作没有完成",
    bodyKey: "errors.unknown.body",
    bodyDefault: "发生了未预期的问题，请重试。若持续出现请联系管理员。",
    retryable: true,
  },
};

export function describeApiError(err: unknown): ErrorCopy {
  return COPY[toApiError(err).kind];
}
