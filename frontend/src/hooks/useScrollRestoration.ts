import { RefObject, useEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

interface SavedScrollState {
  vertical: number;
  horizontal: Record<number, number>;
}

const scrollStates = new Map<string, SavedScrollState>();

function getOrCreate(key: string): SavedScrollState {
  let state = scrollStates.get(key);
  if (!state) {
    state = { vertical: 0, horizontal: {} };
    scrollStates.set(key, state);
  }
  return state;
}

/**
 * Preserva e restaura:
 * 1) `scrollTop` do container vertical da rota dentro de `.main-content`;
 * 2) `scrollLeft` de cada carrossel `.horizontal-carousel > div` (por índice).
 * Usa listener em fase de captura para não perder eventos de elementos montados
 * após fetch/SWR e nunca sobrescreve com 0 no unmount.
 */
export function useScrollRestoration(containerRef: RefObject<HTMLElement | null>) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const routeKey = `${location.pathname}${location.search}`;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const getScrollEl = () =>
      root.querySelector<HTMLElement>(":scope > :not(.main-menu)");

    const getCarousels = () => {
      const page = getScrollEl();
      if (!page) return [] as HTMLElement[];
      return Array.from(
        page.querySelectorAll<HTMLElement>(".horizontal-carousel > div"),
      );
    };

    const isRestoringRef = { active: false };

    const handleScrollCapture = (e: Event) => {
      if (isRestoringRef.active) return;
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const page = getScrollEl();
      if (!page) return;

      const state = getOrCreate(routeKey);
      if (target === page) {
        state.vertical = target.scrollTop;
        return;
      }

      const carousels = getCarousels();
      const idx = carousels.indexOf(target);
      if (idx >= 0) {
        state.horizontal[idx] = target.scrollLeft;
      }
    };

    const saved = scrollStates.get(routeKey);
    let cancelled = false;

    if (navigationType === "POP" && saved) {
      const hasVertical = saved.vertical > 0;
      const hEntries = Object.entries(saved.horizontal).filter(
        ([, val]) => val > 0,
      );

      if (hasVertical || hEntries.length > 0) {
        isRestoringRef.active = true;
        let attempts = 0;

        const restore = () => {
          if (cancelled) return;
          const page = getScrollEl();
          if (page) {
            if (hasVertical) {
              page.scrollTop = saved.vertical;
            }
            const carousels = getCarousels();
            for (const [idxStr, val] of hEntries) {
              const el = carousels[Number(idxStr)];
              if (el) {
                el.scrollLeft = val;
              }
            }

            const verticalDone =
              !hasVertical || Math.abs(page.scrollTop - saved.vertical) <= 2;
            const horizontalDone = hEntries.every(([idxStr, val]) => {
              const el = carousels[Number(idxStr)];
              return el && Math.abs(el.scrollLeft - val) <= 2;
            });

            if (verticalDone && horizontalDone) {
              isRestoringRef.active = false;
              return;
            }
          }

          attempts++;
          if (attempts < 15) {
            window.setTimeout(restore, 80);
          } else {
            isRestoringRef.active = false;
          }
        };

        requestAnimationFrame(restore);
      }
    } else if (navigationType !== "POP") {
      const page = getScrollEl();
      if (page) page.scrollTop = 0;
      scrollStates.delete(routeKey);
    }

    root.addEventListener("scroll", handleScrollCapture, true);
    return () => {
      cancelled = true;
      isRestoringRef.active = false;
      root.removeEventListener("scroll", handleScrollCapture, true);
    };
  }, [containerRef, routeKey, navigationType]);
}
