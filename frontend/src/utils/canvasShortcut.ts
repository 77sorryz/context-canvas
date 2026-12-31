type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' |
  'isComposing' | 'defaultPrevented' | 'repeat'
>;

export function canvasShortcut(
  event: KeyPress,
  target?: Pick<HTMLElement, 'tagName' | 'isContentEditable'>
) {
  if (event.defaultPrevented || event.isComposing || target?.isContentEditable) return;
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

  if (event.ctrlKey || event.metaKey) {
    if (event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
    if (key === 'y') return 'redo';
    return;
  }

  if (event.repeat) return;
  if (!event.altKey && event.key === '?') return 'help';
  if (event.altKey && event.shiftKey) {
    // Option can change the character produced by a letter key on macOS.
    if (event.code === 'KeyA') return 'arrange';
    if (event.code === 'KeyT') return 'theme';
  }
}
