import { describe, expect, it } from 'vitest';
import { nameFromColumn } from './a11y';

function filterIn(headerHtml: string): HTMLElement {
  const table = document.createElement('table');
  table.innerHTML = `<thead><tr><th>${headerHtml}</th></tr></thead>`;
  return table.querySelector('input,select') as HTMLElement;
}

describe('nameFromColumn', () => {
  it('names a header filter after its column, ignoring sort arrows', () => {
    const el = filterIn('<div>Status</div><select></select>');
    nameFromColumn(el);
    expect(el.getAttribute('aria-label')).toBe('Filter by Status');

    const sorted = filterIn('<button>Project Name <span>↑</span></button><div><input></div>');
    nameFromColumn(sorted);
    expect(sorted.getAttribute('aria-label')).toBe('Filter by Project Name');
  });

  it('keeps an existing name and does nothing outside a table header', () => {
    const named = filterIn('<div>City</div><input aria-label="City filter">');
    nameFromColumn(named);
    expect(named.getAttribute('aria-label')).toBe('City filter');

    const loose = document.createElement('input');
    nameFromColumn(loose);
    expect(loose.hasAttribute('aria-label')).toBe(false);
    expect(() => nameFromColumn(null)).not.toThrow();
  });
});
