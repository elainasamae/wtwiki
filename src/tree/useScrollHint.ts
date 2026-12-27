import { useEffect, type RefObject } from 'react';

/**
 * Marks a row or a tree that scrolls sideways with data-more="start", "end" or both while something lies beyond that
 * edge. The phone styles fade the edge there and show an arrow: a card cut off by the screen alone looks like a fault.
 * `content` is whatever replaces the scrolled elements.
 */
export function useScrollHint(ref: RefObject<HTMLElement | null>, content: unknown) {
  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const measure = () => {
      const left = scroller.scrollLeft;
      const sides = [left > 4 && 'start', left + scroller.clientWidth < scroller.scrollWidth - 4 && 'end'];
      const more = sides.filter(Boolean).join(' ');
      if (more) scroller.dataset.more = more;
      else delete scroller.dataset.more;
    };
    measure();
    scroller.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    for (const element of [scroller, ...scroller.children]) observer.observe(element);
    return () => {
      scroller.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [ref, content]);
}
