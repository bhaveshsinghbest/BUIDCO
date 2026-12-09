import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import {
  SectionBackContext,
  createSectionBackRegistry,
  useSectionHistory,
  type SectionBackRegistry,
} from './useSectionHistory';

/** A click anywhere: what tells the hook that the user has acted again. */
const userClick = (): void => {
  fireEvent.click(document.body);
};

function setup(options: { isValid?: (s: { view: string; id: number | null }) => boolean; active?: boolean } = {}) {
  const hook = renderHook(
    ({ active }: { active: boolean }) => {
      const [view, setView] = useState('overall');
      const [id, setId] = useState<number | null>(null);
      const history = useSectionHistory(
        { view, id },
        (s) => {
          setView(s.view);
          setId(s.id);
        },
        { active, register: false, ...(options.isValid ? { isValid: options.isValid } : {}) },
      );
      return { view, id, setView, setId, history };
    },
    { initialProps: { active: options.active ?? true } },
  );
  const go = (change: (r: typeof hook.result.current) => void): void => {
    userClick();
    act(() => change(hook.result.current));
  };
  const back = (): boolean => {
    let handled = false;
    userClick();
    act(() => {
      handled = hook.result.current.history.back();
    });
    return handled;
  };
  return { ...hook, go, back };
}

describe('useSectionHistory', () => {
  it('has nothing to go back to on a fresh page', () => {
    const { back, result } = setup();
    expect(back()).toBe(false);
    expect(result.current.view).toBe('overall');
  });

  it('returns to each previously visited section, newest first', () => {
    const { go, back, result } = setup();
    go((r) => r.setView('scheme'));
    go((r) => r.setId(7));
    go((r) => r.setView('project'));

    expect(back()).toBe(true);
    expect(result.current).toMatchObject({ view: 'scheme', id: 7 });
    expect(back()).toBe(true);
    expect(result.current).toMatchObject({ view: 'scheme', id: null });
    expect(back()).toBe(true);
    expect(result.current).toMatchObject({ view: 'overall', id: null });
    expect(back()).toBe(false);
  });

  it('records several state changes from one action as one step', () => {
    const { go, back, result } = setup();
    go((r) => {
      r.setView('project');
      r.setId(3);
    });
    expect(back()).toBe(true);
    expect(result.current).toMatchObject({ view: 'overall', id: null });
    expect(back()).toBe(false);
  });

  it('does not record what the page changes by itself after Back restores a section', () => {
    // A page effect that clears a selection the restored view cannot show —
    // like Divisions dropping a division hidden by the search. If that clear
    // were recorded, Back would restore the selection again forever.
    const hook = renderHook(() => {
      const [view, setView] = useState('a');
      const [id, setId] = useState<number | null>(null);
      useEffect(() => {
        if (view === 'a' && id !== null) setId(null);
      }, [view, id]);
      const history = useSectionHistory({ view, id }, (s) => {
        setView(s.view);
        setId(s.id);
      }, { register: false });
      return { view, id, setView, setId, history };
    });
    const go = (fn: () => void): void => {
      userClick();
      act(fn);
    };
    go(() => hook.result.current.setView('b'));
    go(() => hook.result.current.setId(5));
    go(() => hook.result.current.setView('a')); // the effect clears id → 'a'/null
    expect(hook.result.current).toMatchObject({ view: 'a', id: null });

    // Back: 'b'/5. Back again: 'b'/null. Then 'a'/null, the start — no loop.
    userClick();
    act(() => void hook.result.current.history.back());
    expect(hook.result.current).toMatchObject({ view: 'b', id: 5 });
    userClick();
    act(() => void hook.result.current.history.back());
    expect(hook.result.current).toMatchObject({ view: 'b', id: null });
    userClick();
    act(() => void hook.result.current.history.back());
    expect(hook.result.current).toMatchObject({ view: 'a', id: null });
    userClick();
    let handled = true;
    act(() => {
      handled = hook.result.current.history.back();
    });
    expect(handled).toBe(false);
  });

  it('ignores what the page changes on its own before the user has done anything', () => {
    const { back, result } = setup();
    act(() => result.current.setView('scheme')); // e.g. a default picked once data loads
    expect(back()).toBe(false);
    expect(result.current.view).toBe('scheme');
  });

  it('skips sections that are no longer valid', () => {
    const { go, back, result } = setup({ isValid: (s) => s.id !== 9 });
    go((r) => r.setId(9)); // say, a scheme deleted since
    go((r) => r.setId(4));
    expect(back()).toBe(true);
    expect(result.current.id).toBeNull();
  });

  it('forgets everything while inactive (a closed panel reopens fresh)', () => {
    const { go, back, rerender, result } = setup();
    go((r) => r.setView('scheme'));
    rerender({ active: false });
    expect(back()).toBe(false);
    rerender({ active: true });
    expect(back()).toBe(false);
    expect(result.current.view).toBe('scheme');
  });
});

describe('section registry (the page-level Back button)', () => {
  function Page({ registry }: { registry: SectionBackRegistry }): JSX.Element {
    const [tab, setTab] = useState('one');
    useSectionHistory({ tab }, (s) => setTab(s.tab));
    return (
      <div>
        <span data-testid="tab">{tab}</span>
        <button type="button" onClick={() => setTab('two')}>two</button>
        <button type="button" onClick={() => registry.back()}>back</button>
      </div>
    );
  }

  const wrap = (registry: SectionBackRegistry) =>
    function Wrapper({ children }: { children: ReactNode }): JSX.Element {
      return <SectionBackContext.Provider value={registry}>{children}</SectionBackContext.Provider>;
    };

  it('asks the page to step back a section, and reports when it has none', () => {
    const registry = createSectionBackRegistry();
    const view = render(<Page registry={registry} />, { wrapper: wrap(registry) });
    expect(registry.back()).toBe(false);
    fireEvent.click(view.getByText('two'));
    expect(view.getByTestId('tab').textContent).toBe('two');
    fireEvent.click(view.getByText('back'));
    expect(view.getByTestId('tab').textContent).toBe('one');
    expect(registry.back()).toBe(false);
  });

  it('drops a page\'s handler when the page goes away', () => {
    const registry = createSectionBackRegistry();
    const view = render(<Page registry={registry} />, { wrapper: wrap(registry) });
    fireEvent.click(view.getByText('two'));
    view.unmount();
    expect(registry.back()).toBe(false);
  });
});
