/**
 * Observability API client — per-account LLM call traces.
 *
 * Mirrors ``deeptutor/api/routers/observability.py``. The backend owns the
 * ownership rules (a normal account can only ask for its own traces), so this
 * module never sends a username unless the caller is an admin and picked one.
 */

import { apiFetch } from "@/shared/api/client";

export interface ObservabilityStatus {
  enabled: boolean;
  server: string;
  experiment: string;
  public_url: string;
  auth: boolean;
  user: string;
  role: string;
  can_view_all: boolean;
  sso_available: boolean;
}

export interface TraceTokens {
  input?: number;
  output?: number;
  total?: number;
}

export interface TraceSeriesPoint {
  date: string;
  calls: number;
  errors: number;
  tokens: number;
}

export interface TraceAccountUsage {
  user: string;
  calls: number;
}

export interface TraceSummary {
  calls: number;
  errors: number;
  error_rate: number;
  latency_avg_ms: number | null;
  latency_p95_ms: number | null;
  tokens_input: number;
  tokens_output: number;
  tokens_total: number;
  series: TraceSeriesPoint[];
  accounts: TraceAccountUsage[];
}

export interface TraceRow {
  trace_id: string;
  name: string;
  state: string;
  request_time: string;
  timestamp_ms: number | null;
  duration_ms: number | null;
  user: string;
  user_id: string;
  role: string;
  session_id: string;
  turn_id: string;
  source: string;
  model: string;
  tokens: TraceTokens;
  input_preview: string;
  output_preview: string;
  tags: Record<string, string>;
}

export interface TraceSpan {
  span_id: string;
  parent_id: string;
  name: string;
  type: string;
  state: string;
  duration_ms: number | null;
  inputs: string;
  outputs: string;
  model: string;
  depth: number;
  attributes: Record<string, string | number | boolean>;
}

export interface TraceDetail extends TraceRow {
  spans: TraceSpan[];
}

export interface TracesResponse {
  enabled: boolean;
  window_days?: number;
  owner?: string;
  experiment?: string;
  summary: TraceSummary;
  traces: TraceRow[];
  next_page_token: string | null;
}

export async function getObservabilityStatus(): Promise<ObservabilityStatus> {
  const res = await apiFetch("/api/observability/status");
  if (!res.ok) throw new Error(`observability status failed: ${res.status}`);
  return (await res.json()) as ObservabilityStatus;
}

export async function listObservabilityAccounts(): Promise<string[]> {
  const res = await apiFetch("/api/observability/accounts");
  if (!res.ok) return [];
  const data = (await res.json()) as { accounts: string[] };
  return data.accounts ?? [];
}

export async function listTraces(params: {
  days: number;
  limit?: number;
  user?: string;
  pageToken?: string;
}): Promise<TracesResponse> {
  const search = new URLSearchParams({
    days: String(params.days),
    limit: String(params.limit ?? 50),
  });
  if (params.user) search.set("user", params.user);
  if (params.pageToken) search.set("page_token", params.pageToken);
  const res = await apiFetch(`/api/observability/traces?${search.toString()}`);
  if (!res.ok) throw new Error(`observability traces failed: ${res.status}`);
  return (await res.json()) as TracesResponse;
}

export async function getTrace(traceId: string): Promise<TraceDetail> {
  const res = await apiFetch(`/api/observability/traces/${encodeURIComponent(traceId)}`);
  if (!res.ok) throw new Error(`trace detail failed: ${res.status}`);
  const data = (await res.json()) as { trace: TraceDetail };
  return data.trace;
}

export async function getHandoffUrl(): Promise<string> {
  const res = await apiFetch("/api/observability/handoff");
  if (!res.ok) throw new Error(`handoff failed: ${res.status}`);
  const data = (await res.json()) as { url: string };
  return data.url;
}
