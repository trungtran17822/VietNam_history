// Keys that move the 6-stage loop: a presentation clicker sends PageDown / PageUp. Arrow keys are left
// to sliders, radio groups and the sand table; typing in a field never changes the step.
type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented'> & { target: EventTarget | null };

export function stepKeyDelta(e: KeyLike): -1 | 0 | 1 {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return 0;
  const target = e.target as { closest?: (selector: string) => unknown } | null;
  if (target?.closest?.('input, textarea, select, [contenteditable], [role="dialog"]')) return 0;
  if (e.key === 'PageDown') return 1;
  if (e.key === 'PageUp') return -1;
  return 0;
}
