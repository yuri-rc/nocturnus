import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import * as Ph from "phosphor-react";
import "./styles.css";

interface HorizontalCarouselProps {
  children: ReactNode;
  className?: string;
}

/**
 * Carrossel horizontal com setas de navegação visíveis apenas no hover
 * e somente para os lados em que há conteúdo para rolar.
 */
export function HorizontalCarousel({
  children,
  className = "content-items",
}: HorizontalCarouselProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    updateScrollState();

    el.addEventListener("scroll", updateScrollState, { passive: true });
    const ro = new ResizeObserver(updateScrollState);
    ro.observe(el);
    const mo = new MutationObserver(updateScrollState);
    mo.observe(el, { childList: true, subtree: false });

    return () => {
      el.removeEventListener("scroll", updateScrollState);
      ro.disconnect();
      mo.disconnect();
    };
  }, [updateScrollState]);

  const scrollByDirection = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(260, Math.floor(el.clientWidth * 0.75));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  return (
    <div className="horizontal-carousel">
      {canScrollLeft && (
        <button
          type="button"
          className="carousel-arrow left"
          onClick={() => scrollByDirection(-1)}
          aria-label="Rolar para a esquerda"
        >
          <Ph.CaretLeft size={36} weight="bold" style={{ color: "var(--icon-default)" }} />
        </button>
      )}
      <div ref={scrollRef} className={className}>
        {children}
      </div>
      {canScrollRight && (
        <button
          type="button"
          className="carousel-arrow right"
          onClick={() => scrollByDirection(1)}
          aria-label="Rolar para a direita"
        >
          <Ph.CaretRight size={36} weight="bold" style={{ color: "var(--icon-default)" }} />
        </button>
      )}
    </div>
  );
}
