import { useEffect, useRef, type RefObject } from "react";
import type { FileDiff } from "@shared/types";
import { languageFor, monaco } from "./monaco";

/** One read-only Monaco diff editor in `host`; its models follow `shown` (Diff and History tabs). */
export function useMonacoDiff(host: RefObject<HTMLDivElement | null>, shown: FileDiff | null): void {
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  /** Path of the file the editor's models hold (null: none). */
  const shownPath = useRef<string | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ed = monaco.editor.createDiffEditor(el, {
      theme: "agentmob-dark",
      readOnly: true,
      originalEditable: false,
      automaticLayout: true,
      minimap: { enabled: false },
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: true,
      renderSideBySideInlineBreakpoint: 700,
      scrollBeyondLastLine: false,
      fontSize: 12,
      renderOverviewRuler: false,
    });
    editor.current = ed;
    return () => {
      const model = ed.getModel();
      ed.dispose();
      model?.original.dispose();
      model?.modified.dispose();
      editor.current = null;
    };
  }, [host]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const old = ed.getModel();
    // The same file with new text (the agent is still writing it): keep where the
    // user was reading — scroll and cursor — instead of jumping back to line 1.
    const sameFile = !!old && !!shown && !shown.skipped && shownPath.current === shown.path;
    const view = sameFile ? ed.saveViewState() : null;
    if (!shown || shown.skipped) {
      ed.setModel(null);
    } else {
      const lang = languageFor(shown.path);
      ed.setModel({
        original: monaco.editor.createModel(shown.original, lang),
        modified: monaco.editor.createModel(shown.modified, lang),
      });
      if (view) ed.restoreViewState(view);
    }
    shownPath.current = shown && !shown.skipped ? shown.path : null;
    old?.original.dispose();
    old?.modified.dispose();
  }, [shown]);
}
