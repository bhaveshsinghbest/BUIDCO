import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Calls `onNavigate` for every navigation, including one to the page the user
 * is already on.
 *
 * Watching `location.pathname` misses that case. The Tender and Pre-Tender
 * dashboards have no route of their own, so the page underneath one is still
 * "/" and clicking Overview does not change the path. `location.key` is new for
 * every navigation, whether or not the address changes.
 *
 * Not counted: a page rewriting its own query string in place (the Projects
 * filters do this, after a short delay while typing). The user has not gone
 * anywhere, so it must not close something they have just opened.
 */
export function useOnNavigation(onNavigate: () => void): void {
  const location = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef(location);
  const callback = useRef(onNavigate);
  callback.current = onNavigate;

  useEffect(() => {
    const from = previous.current;
    previous.current = location;
    if (from.key === location.key) return; // first render
    const rewroteOwnQuery =
      navigationType === 'REPLACE' &&
      from.pathname === location.pathname &&
      from.search !== location.search;
    if (!rewroteOwnQuery) callback.current();
  }, [location, navigationType]);
}
