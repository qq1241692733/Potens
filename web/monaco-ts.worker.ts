/**
 * Monaco TypeScript language worker entry.
 *
 * Bundlers cannot resolve monaco's internal worker self-references after
 * bundling, so MonacoEnvironment (components/common/MonacoCodeEditor.tsx)
 * spins language workers up from these local entry files instead.
 */
import "./node_modules/monaco-editor/esm/vs/language/typescript/ts.worker.js";
