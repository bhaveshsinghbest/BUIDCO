/**
 * Gives a filter that sits inside a table header an accessible name taken
 * from its column ("Filter by Status"), so screen readers can announce it
 * (QA-13). Read from the cell because the controls are used in dozens of
 * headers. Pass as a ref; a name already set on the element is left alone.
 */
export function nameFromColumn(el: HTMLElement | null): void {
  if (!el || el.hasAttribute('aria-label')) return;
  const cell = el.closest('th');
  if (!cell) return;
  const heading = Array.from(cell.childNodes).find(
    (node) => !node.contains(el) && Boolean(node.textContent?.trim()),
  );
  const column = heading?.textContent?.replace(/[↑↓↕⇅▲▼]/g, '').trim();
  el.setAttribute('aria-label', column ? `Filter by ${column}` : 'Column filter');
}
