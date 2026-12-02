import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { useOnNavigation } from './useOnNavigation';

function setup(start: string) {
  const onNavigate = vi.fn();
  const { result } = renderHook(
    () => {
      useOnNavigation(onNavigate);
      return useNavigate();
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[start]}>{children}</MemoryRouter>
      ),
    },
  );
  const go = (...args: [string, { replace?: boolean }?]) => act(() => result.current(args[0], args[1]));
  return { onNavigate, go, back: () => act(() => result.current(-1)) };
}

describe('useOnNavigation', () => {
  it('does not fire on first render', () => {
    expect(setup('/').onNavigate).not.toHaveBeenCalled();
  });

  it('fires for a link to the page already shown (Overview clicked on "/")', () => {
    const { onNavigate, go } = setup('/');
    go('/', { replace: true }); // what a <NavLink> to the current URL does
    go('/', { replace: true });
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it('fires when the page changes, when a search is repeated, and on Back', () => {
    const { onNavigate, go, back } = setup('/');
    go('/projects?search=gaya');
    go('/projects?search=gaya');
    back();
    expect(onNavigate).toHaveBeenCalledTimes(3);
  });

  it('fires when a link drops the filters of the current page', () => {
    const { onNavigate, go } = setup('/projects?status=Delayed');
    go('/projects');
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('ignores a page rewriting its own filters in place', () => {
    const { onNavigate, go } = setup('/projects');
    go('/projects?search=gaya', { replace: true });
    go('/projects', { replace: true });
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
