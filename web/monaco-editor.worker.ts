/**
 * Monaco editor worker entry.
 *
 * Bundlers (Turbopack / webpack) cannot resolve monaco's internal
 * `?esm` self-referencing worker URL after bundling, so MonacoEnvironment
 * in components/common/MonacoCodeEditor.tsx spins the worker up from this
 * local entry instead — a plain module that starts the worker runtime.
 */
// Direct relative path into the package (Turbopack fails to apply the
// package's exports map for deep worker entries).
import "./node_modules/monaco-editor/esm/vs/editor/editor.worker.js";
