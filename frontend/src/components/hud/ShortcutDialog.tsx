import type { Ref } from 'react';
import { canvasShortcut } from '../../utils/canvasShortcut';

const shortcuts = [
  ['Undo', 'Cmd/Ctrl + Z'],
  ['Redo', 'Cmd/Ctrl + Shift + Z'],
  ['Paste image into Quick Ask', 'Cmd/Ctrl + V'],
  ['Auto-arrange (2D)', 'Alt + Shift + A'],
  ['Toggle theme', 'Alt + Shift + T'],
  ['Keyboard shortcuts', '?'],
];

export function ShortcutDialog({ dialogRef }: { dialogRef: Ref<HTMLDialogElement> }) {
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="shortcuts-title"
      className="glass-panel m-auto w-[28rem] max-w-[calc(100vw-2rem)] rounded-2xl p-5 text-slate-100 backdrop:bg-black/60"
      onKeyDown={(e) => {
        // Let the dialog handle Escape and Space without also driving the timeline.
        e.stopPropagation();
        if (canvasShortcut(e.nativeEvent) === 'help') e.currentTarget.close();
      }}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="shortcuts-title" className="font-display text-lg font-semibold">
          Keyboard shortcuts
        </h2>
        <form method="dialog">
          <button type="submit" className="rounded-lg border border-current px-3 py-1.5 text-sm">
            Close
          </button>
        </form>
      </div>
      <dl className="divide-y divide-white/10">
        {shortcuts.map(([label, keys]) => (
          <div key={label} className="flex flex-wrap items-center justify-between gap-1 py-2 text-sm">
            <dt>{label}</dt>
            <dd>
              <kbd className="font-mono text-xs text-slate-200">{keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}
