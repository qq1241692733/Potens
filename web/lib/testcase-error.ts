/**
 * Turn a provider/task error into one readable line.
 *
 * Errors reach the UI along two paths: the task registry stores
 * ``format_exception_message(exc)`` server-side, but older tasks and live WS
 * frames may still carry the raw Python repr of a gateway error body —
 * ``Error: {'error': {'message': 'tpm_limited: ...'}}``. Both forms should
 * read as a sentence, not as a serialization artefact.
 */
export function humanizeTaskError(raw?: string | null, maxLength = 240): string {
  if (!raw) return "";
  let text = raw.trim().replace(/^Error(\s+calling LLM)?:\s*/i, "");

  // Python dict repr: {'error': {'message': '...'}} / {"error": {"message": "..."}}
  const messageMatch = text.match(/['"]message['"]\s*:\s*['"]([^'"]+)['"]/);
  if (messageMatch) {
    const typeMatch = text.match(/['"]type['"]\s*:\s*['"]([^'"]+)['"]/);
    const codeMatch = text.match(/['"]code['"]\s*:\s*['"]([^'"]+)['"]/);
    const suffix = [typeMatch?.[1], codeMatch?.[1]].filter(Boolean).join(", ");
    text = suffix ? `${messageMatch[1]} (${suffix})` : messageMatch[1];
  }

  text = text.replace(/\s+/g, " ").trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}
