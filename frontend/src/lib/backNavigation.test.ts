import { afterEach, describe, expect, it } from 'vitest';
import { backFallback, canGoBackInApp, markOpenPanel, openPanelOf } from './backNavigation';

afterEach(() => {
  window.history.replaceState(null, '');
});

describe('backFallback', () => {
  it.each([
    ['/projects/abc-123', '/projects'],
    ['/input-sheet/abc-123', '/projects/abc-123'],
    ['/input-sheet', '/projects'],
    ['/projects', '/'],
    ['/funds-uc', '/'],
    ['/users', '/'],
    ['/no-such-page', '/'],
  ])('%s → %s', (path, expected) => {
    expect(backFallback(path)).toBe(expected);
  });
});

describe('canGoBackInApp', () => {
  it('is false on the first page of a visit and without router state', () => {
    window.history.replaceState(null, '');
    expect(canGoBackInApp()).toBe(false);
    window.history.replaceState({ usr: null, key: 'default', idx: 0 }, '');
    expect(canGoBackInApp()).toBe(false);
  });

  it('is true once the user has moved within the app', () => {
    window.history.replaceState({ usr: null, key: 'k2', idx: 2 }, '');
    expect(canGoBackInApp()).toBe(true);
  });
});

describe('markOpenPanel', () => {
  it('records the open panel without touching the router\'s key, index or own state', () => {
    window.history.replaceState({ usr: { from: '/x' }, key: 'abc', idx: 3 }, '');
    markOpenPanel('tender');
    expect(window.history.state).toEqual({ usr: { from: '/x', openPanel: 'tender' }, key: 'abc', idx: 3 });
    expect(openPanelOf(window.history.state.usr)).toBe('tender');

    markOpenPanel('preTender');
    expect(openPanelOf(window.history.state.usr)).toBe('preTender');

    markOpenPanel(null);
    expect(window.history.state).toEqual({ usr: { from: '/x' }, key: 'abc', idx: 3 });
  });

  it('leaves the router state empty again when the panel closes', () => {
    window.history.replaceState({ usr: null, key: 'abc', idx: 1 }, '');
    markOpenPanel('tender');
    markOpenPanel(null);
    expect(window.history.state).toEqual({ usr: null, key: 'abc', idx: 1 });
  });

  it('ignores anything that is not a known panel', () => {
    expect(openPanelOf(null)).toBeNull();
    expect(openPanelOf({ openPanel: 'other' })).toBeNull();
  });
});
