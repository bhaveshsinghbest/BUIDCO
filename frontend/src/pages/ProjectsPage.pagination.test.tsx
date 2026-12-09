/**
 * Pagination of the Projects register (bhaveshTask.md, 09-Dec).
 *
 * The bug: page 1 numbered rows 1–50, then page 2 restarted at 1–47. These
 * tests drive the real page + table + pager against an in-memory stand-in for
 * the list API that honours limit / offset / priority exactly as the backend
 * does, and assert the numbering, range text, buttons and resets.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { Link, MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../app/store';
import type { ProjectListItem } from '../types/api';
import { ProjectsPage } from './ProjectsPage';

// Rows the fake API serves; each test sets how many exist.
const fake = vi.hoisted(() => ({ rows: [] as ProjectListItem[] }));

// The profile dialog has its own data hooks and is irrelevant to paging.
vi.mock('../components/projects/ProjectProfileModal', () => ({
  ProjectProfileModal: () => null,
}));

vi.mock('../app/api/lookupsApi', () => ({
  useGetLookupsQuery: () => ({ data: undefined }),
}));

vi.mock('../app/api/projectsApi', () => ({
  useDeleteProjectMutation: () => [vi.fn(), { isLoading: false }],
  useLazyListProjectsQuery: () => [vi.fn()],
  useListProjectsQuery: (args: {
    limit: number;
    offset?: number;
    priority?: string;
    search?: string;
  }) => {
    let matching = fake.rows;
    if (args.priority) matching = matching.filter((r) => r.priority === args.priority);
    if (args.search) matching = matching.filter((r) => r.projectName.includes(args.search as string));
    const start = args.offset ?? 0;
    const items = matching.slice(start, start + args.limit);
    return {
      data: { items, nextCursor: null, total: matching.length },
      isLoading: false,
      isFetching: false,
      error: undefined,
      refetch: vi.fn(),
    };
  },
}));

function makeRows(n: number): ProjectListItem[] {
  return Array.from({ length: n }, (_, i) => {
    const id = String(i + 1).padStart(3, '0');
    return {
      projectId: `p${id}`,
      projectName: `Project ${id}`,
      // every third project is High priority
      priority: (i + 1) % 3 === 0 ? 'High' : 'Low',
      schemes: [],
    } as unknown as ProjectListItem;
  });
}

function renderPage(url = '/projects'): void {
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <Link to="/projects?priority=High">apply-priority</Link>
        <ProjectsPage />
      </MemoryRouter>
    </Provider>,
  );
}

/** The S.No. and project name of every body row, in on-screen order. */
function bodyRows(): Array<{ sno: string; name: string }> {
  return Array.from(document.querySelectorAll('tbody tr')).map((tr) => {
    const cells = tr.querySelectorAll('td');
    return { sno: cells[0]?.textContent?.trim() ?? '', name: cells[1]?.textContent?.trim() ?? '' };
  });
}

const status = (): string => within(screen.getByRole('navigation', { name: 'Pagination' })).getByText(/Showing|No project/).textContent ?? '';
const click = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};

describe('Projects register pagination', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('page 1 numbers rows 1-50 and says so', () => {
    fake.rows = makeRows(97);
    renderPage();
    const rows = bodyRows();
    expect(rows).toHaveLength(50);
    expect(rows[0]?.sno).toBe('1');
    expect(rows[49]?.sno).toBe('50');
    expect(status()).toContain('Showing 1–50 of 97 projects');
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  });

  it('page 2 continues at 51 and ends at 97 (the reported bug: it restarted at 1-47)', () => {
    fake.rows = makeRows(97);
    renderPage();
    click('Next page');
    const rows = bodyRows();
    expect(rows).toHaveLength(47);
    expect(rows[0]).toEqual({ sno: '51', name: 'Project 051' });
    expect(rows[46]).toEqual({ sno: '97', name: 'Project 097' });
    expect(status()).toContain('Showing 51–97 of 97 projects');
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  });

  it('never duplicates or skips a record across pages, and S.No. matches position', () => {
    fake.rows = makeRows(97);
    renderPage();
    const seen: string[] = bodyRows().map((r) => r.name);
    click('Next page');
    seen.push(...bodyRows().map((r) => r.name));
    expect(seen).toHaveLength(97);
    expect(new Set(seen).size).toBe(97);
    expect(seen).toEqual(fake.rows.map((r) => r.projectName));
  });

  it('Next/Previous/First/Last land on the right pages and disable at the ends', () => {
    fake.rows = makeRows(97);
    renderPage();
    expect(screen.getByRole('button', { name: 'First page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();

    click('Last page');
    expect(bodyRows()[0]?.sno).toBe('51');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();

    click('Previous page');
    expect(bodyRows()[0]?.sno).toBe('1');

    click('Next page');
    click('First page');
    expect(bodyRows()[0]?.sno).toBe('1');
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  });

  it('an exact multiple of the page size has no phantom empty page', () => {
    fake.rows = makeRows(100);
    renderPage();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    click('Last page');
    const rows = bodyRows();
    expect(rows).toHaveLength(50);
    expect(rows[0]?.sno).toBe('51');
    expect(rows[49]?.sno).toBe('100');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('a set smaller than one page is a single page', () => {
    fake.rows = makeRows(7);
    renderPage();
    expect(bodyRows()).toHaveLength(7);
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();
  });

  it('changing the page size returns to page 1 and renumbers', () => {
    fake.rows = makeRows(97);
    renderPage();
    click('Next page');
    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '25' } });
    expect(screen.getByText('Page 1 of 4')).toBeInTheDocument();
    expect(bodyRows()[0]?.sno).toBe('1');
    expect(bodyRows()).toHaveLength(25);

    click('Last page');
    const rows = bodyRows();
    expect(rows).toHaveLength(22); // 97 - 3×25
    expect(rows[0]?.sno).toBe('76');
    expect(rows[21]?.sno).toBe('97');
    expect(status()).toContain('Showing 76–97 of 97');

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '100' } });
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(97);
  });

  it('a filter applies to every page and sends the user back to page 1', () => {
    fake.rows = makeRows(97); // 32 are High priority (every third)
    renderPage();
    click('Next page');
    expect(bodyRows()[0]?.sno).toBe('51');

    fireEvent.click(screen.getByText('apply-priority'));
    expect(status()).toContain('Showing 1–32 of 32 projects');
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    const rows = bodyRows();
    expect(rows).toHaveLength(32);
    expect(rows[0]?.sno).toBe('1');
  });

  it('an empty result shows the empty state and a disabled pager', () => {
    fake.rows = makeRows(97);
    renderPage('/projects?search=zzz-no-match');
    expect(screen.getByText('No projects found / कोई परियोजना नहीं मिली')).toBeInTheDocument();
    expect(status()).toBe('No projects');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
  });
});
