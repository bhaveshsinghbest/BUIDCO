import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

/**
 * "Previous section" memory for the Back button (bhaveshTask.md).
 *
 * Most modules keep their sections in component state rather than the address
 * bar: the scheme or division whose projects are open underneath the cards, a
 * metric drill-down, the Funds view tab, the Tender Dashboard's tab and stage
 * card. A page describes that state as a small snapshot of plain values and
 * says how to put a snapshot back; this hook remembers each snapshot the user
 * leaves, and `back()` restores the one before. Filters that only narrow the
 * same table are left out of the snapshot on purpose: they are not places the
 * user has been.
 *
 * Only changes the user makes are remembered, one step per click or key
 * press:
 *  - Whatever the page changes by itself is ignored until the user first
 *    acts, and again after `back()` restores a snapshot until the next click
 *    or key press. Otherwise an effect reacting to the restore (clearing a
 *    selection the restored view hides, say) would record the restored
 *    section again and Back could never get past it.
 *  - Everything one action changes — including what effects change in
 *    response to it — is a single step. Back then returns to how the page
 *    looked before that action, not to some in-between state the user never
 *    saw.
 */

export type SectionValue = string | number | boolean | null;
export type SectionSnapshot = Record<string, SectionValue>;

/** Shared with the page-level Back button (components/layout/PageBackButton). */
export interface SectionBackRegistry {
  /** Adds a page's "step back one section" handler; returns its removal. */
  register(handler: () => boolean): () => void;
  /** Asks the newest handler first; true when one of them stepped back. */
  back(): boolean;
}

export function createSectionBackRegistry(): SectionBackRegistry {
  const handlers: Array<() => boolean> = [];
  return {
    register(handler) {
      handlers.push(handler);
      return () => {
        const i = handlers.lastIndexOf(handler);
        if (i >= 0) handlers.splice(i, 1);
      };
    },
    back() {
      for (let i = handlers.length - 1; i >= 0; i -= 1) {
        if (handlers[i]?.()) return true;
      }
      return false;
    },
  };
}

const NO_REGISTRY: SectionBackRegistry = { register: () => () => undefined, back: () => false };

export const SectionBackContext = createContext<SectionBackRegistry>(NO_REGISTRY);

/** Most snapshots a page remembers; the oldest are dropped first. */
const MAX_DEPTH = 50;

function sameSnapshot(a: SectionSnapshot, b: SectionSnapshot): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

export interface SectionHistoryOptions<S extends SectionSnapshot> {
  /**
   * False while the module is not on screen (a closed dashboard panel): the
   * memory is emptied and changes are not recorded, so a reopened panel
   * starts fresh.
   */
  active?: boolean;
  /** Skip remembered snapshots that no longer make sense (a deleted scheme). */
  isValid?: (snapshot: S) => boolean;
  /**
   * Routed pages leave this on, so the page-level Back button steps through
   * their sections before leaving the page. Panels and dialogs that draw
   * their own Back button turn it off.
   */
  register?: boolean;
}

export interface SectionHistory {
  /** Restores the previous section; false when there is none to go back to. */
  back(): boolean;
}

export function useSectionHistory<S extends SectionSnapshot>(
  snapshot: S,
  restore: (snapshot: S) => void,
  options: SectionHistoryOptions<S> = {},
): SectionHistory {
  const { active = true, register = true } = options;
  const key = JSON.stringify(snapshot);
  const stack = useRef<S[]>([]);
  const last = useRef<S>(snapshot);
  /** True until the user acts: changes the page makes by itself are not places visited. */
  const suppressed = useRef(true);
  /** Counts user actions; `recordedAction` is the one whose "before" is on the stack top. */
  const action = useRef(0);
  const recordedAction = useRef(-1);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const isValidRef = useRef(options.isValid);
  isValidRef.current = options.isValid;

  // Any click or key press is a new action by the user; what changes after
  // it is theirs to remember again. Capture phase, so this runs before the
  // click's own handler — including the Back button's.
  useEffect(() => {
    const release = (): void => {
      suppressed.current = false;
      action.current += 1;
    };
    document.addEventListener('pointerdown', release, true);
    document.addEventListener('click', release, true);
    document.addEventListener('keydown', release, true);
    return () => {
      document.removeEventListener('pointerdown', release, true);
      document.removeEventListener('click', release, true);
      document.removeEventListener('keydown', release, true);
    };
  }, []);

  useEffect(() => {
    const current = JSON.parse(key) as S;
    const previous = last.current;
    last.current = current;
    if (!active) {
      stack.current = [];
      return;
    }
    if (sameSnapshot(previous, current) || suppressed.current) return;
    // Already holding how the page looked before this action.
    if (recordedAction.current === action.current) return;
    recordedAction.current = action.current;
    stack.current.push(previous);
    if (stack.current.length > MAX_DEPTH) stack.current.shift();
  }, [key, active]);

  const back = useCallback((): boolean => {
    if (!active) return false;
    const current = last.current;
    while (stack.current.length > 0) {
      const candidate = stack.current.pop()!;
      if (sameSnapshot(candidate, current)) continue;
      if (isValidRef.current && !isValidRef.current(candidate)) continue;
      suppressed.current = true;
      restoreRef.current(candidate);
      return true;
    }
    return false;
  }, [active]);

  const backRef = useRef(back);
  backRef.current = back;
  const registry = useContext(SectionBackContext);
  useEffect(() => {
    if (!register) return undefined;
    return registry.register(() => backRef.current());
  }, [registry, register]);

  return { back };
}
