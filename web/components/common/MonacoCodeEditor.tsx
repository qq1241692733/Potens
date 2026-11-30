"use client";

/**
 * MonacoCodeEditor — the platform's professional code editor wrapper.
 *
 * Bundles monaco-editor locally (no CDN): ``loader.config({ monaco })``.
 * The app ships one light surface, so the editor stays on the light theme;
 * languages default to the two script languages of web automation
 * (typescript / python).
 *
 * Resilience: the editor worker is wired through MonacoEnvironment with a
 * bundler-resolvable ``new Worker(new URL(...))`` (Turbopack/webpack both
 * understand this pattern — monaco's internal ``?esm`` self-reference does
 * not survive bundling). If Monaco still fails to boot, an error boundary
 * degrades to a plain read-only textarea instead of crashing the page.
 */
import Editor, { DiffEditor, loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import { Component, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

// Turbopack/webpack bundle these into real worker chunks (Next.js supports
// `new Worker(new URL(..., import.meta.url))` with relative entries — see
// web/monaco-editor.worker.ts and web/monaco-ts.worker.ts).
if (typeof window !== "undefined" && !self.MonacoEnvironment) {
  self.MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === "typescript" || label === "javascript") {
        return new Worker(new URL("../../monaco-ts.worker.ts", import.meta.url), {
          type: "module",
          name: "monaco-ts-worker",
        });
      }
      return new Worker(new URL("../../monaco-editor.worker.ts", import.meta.url), {
        type: "module",
        name: "monaco-editor-worker",
      });
    },
  };
}

loader.config({ monaco });

function useMonacoTheme(): string {
  // The app has one light surface, so the editor is always light — no theme
  // subscription needed.
  return "vs";
}

/**
 * Keeps a Monaco failure local: render a plain textarea with the same value
 * so the surrounding page (and the user's work) survives.
 */
class EditorErrorBoundary extends Component<
  { children: ReactNode; value: string; readOnly?: boolean; height?: number | string; note: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div
          className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm"
          role="alert"
        >
          <p className="mb-1 text-xs text-amber-700">{this.props.note}</p>
          <p className="mb-1 text-xs text-amber-700">
            {this.state.error.message.slice(0, 160)}
          </p>
          <textarea
            className="h-full w-full resize-none rounded border border-border bg-background p-2 font-mono text-xs"
            style={{ height: typeof this.props.height === "number" ? this.props.height : 420 }}
            defaultValue={this.props.value}
            readOnly={this.props.readOnly}
            spellCheck={false}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

export interface MonacoCodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  readOnly?: boolean;
  height?: number | string;
}

export function MonacoCodeEditor({
  value,
  onChange,
  language = "typescript",
  readOnly = false,
  height = 420,
}: MonacoCodeEditorProps) {
  const theme = useMonacoTheme();
  const { t } = useTranslation();
  return (
    <EditorErrorBoundary
      value={value}
      readOnly={readOnly}
      height={height}
      note={t("editor.fallbackNote", {
        defaultValue: "The rich editor failed to load; showing plain text instead.",
      })}
    >
      <Editor
        height={height}
        language={language}
        value={value}
        theme={theme}
        onChange={(next) => onChange?.(next ?? "")}
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 12,
          lineNumbers: "on",
          scrollBeyondLastLine: false,
          wordWrap: "on",
          automaticLayout: true,
          tabSize: 2,
          renderWhitespace: "none",
          padding: { top: 8, bottom: 8 },
        }}
        loading={
          <div className="p-4 text-xs text-muted-foreground">
            {t("editor.loading", { defaultValue: "Loading editor…" })}
          </div>
        }
      />
    </EditorErrorBoundary>
  );
}

export interface MonacoDiffViewerProps {
  original: string;
  modified: string;
  language?: string;
  height?: number | string;
}

export function MonacoDiffViewer({
  original,
  modified,
  language = "typescript",
  height = 420,
}: MonacoDiffViewerProps) {
  const theme = useMonacoTheme();
  const { t } = useTranslation();
  return (
    <EditorErrorBoundary
      value={`${original ?? ""}
═══════════════════════
${modified ?? ""}`}
      readOnly
      height={height}
      note={t("editor.fallbackNoteDiff", {
        defaultValue: "The diff viewer failed to load; showing both texts instead.",
      })}
    >
      <DiffEditor
        height={height}
        language={language}
        original={original}
        modified={modified}
        theme={theme}
        options={{
          readOnly: true,
          renderSideBySide: true,
          minimap: { enabled: false },
          fontSize: 12,
          scrollBeyondLastLine: false,
          wordWrap: "on",
          automaticLayout: true,
        }}
        loading={
          <div className="p-4 text-xs text-muted-foreground">
            {t("editor.loadingDiff", { defaultValue: "Loading diff…" })}
          </div>
        }
      />
    </EditorErrorBoundary>
  );
}
