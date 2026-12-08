/**
 * Gives a filter that sits inside a table header an accessible name taken
 * from its column ("Filter by Status"), so screen readers can announce it
 * (QA-13). Read from the cell because the controls are used in dozens of
 * headers. Pass as a ref; a name already set on the element is left alone.
 */
export function nameFromColumn(el: HTMLElement | null): void {
  if (!el || el.hasAttribute('aria-label')) return;
  const column = columnNameOf(el);
  if (column === undefined) return;
  el.setAttribute('aria-label', column ? `Filter by ${column}` : 'Column filter');
}

/**
 * Like `nameFromColumn`, for a filter made of several fields (a min–max or
 * from–to range): each field is named after its column plus its part, e.g.
 * "Filter by AA Amount (minimum)".
 */
export function nameFromColumnAs(part: string): (el: HTMLElement | null) => void {
  return (el) => {
    if (!el || el.hasAttribute('aria-label')) return;
    const column = columnNameOf(el);
    if (column === undefined) return;
    el.setAttribute('aria-label', column ? `Filter by ${column} (${part})` : `Column filter (${part})`);
  };
}

/**
 * The heading text of the <th> holding `el`, without sort arrows: null when
 * the header has no readable heading, undefined outside a table header (the
 * field is then left unnamed, as before).
 */
function columnNameOf(el: HTMLElement): string | null | undefined {
  const cell = el.closest('th');
  if (!cell) return undefined;
  const heading = Array.from(cell.childNodes).find(
    (node) => !node.contains(el) && Boolean(node.textContent?.trim()),
  );
  return heading?.textContent?.replace(/[↑↓↕⇅▲▼]/g, '').trim() || null;
}
