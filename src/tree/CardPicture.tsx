import { useEffect, useRef, useState } from 'react';

// A big tree has two hundred cards. Their pictures load once a card comes within this distance
// of the visible part of the tree, and then stay; the address waits in data-src until then
// (exportImage.ts fills it in for the cards that were never near).
const MARGIN = '600px';
/** `?capture=1` (screenshots, the tree image API) shows every picture at once. */
const everything = new URLSearchParams(location.search).get('capture') === '1';
/** Pictures shown before in this page session come straight from the browser's cache. */
const seen = new Set<string>();
const observers = new WeakMap<Element, IntersectionObserver>();
const showers = new WeakMap<Element, () => void>();

function observerFor(root: Element) {
  let observer = observers.get(root);
  if (!observer) {
    observer = new IntersectionObserver(
      (entries, self) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          self.unobserve(entry.target);
          showers.get(entry.target)?.();
          showers.delete(entry.target);
        }
      },
      { root, rootMargin: MARGIN },
    );
    observers.set(root, observer);
  }
  return observer;
}

export default function CardPicture({ src }: { src: string }) {
  const image = useRef<HTMLImageElement>(null);
  const [shown, setShown] = useState(() => everything || seen.has(src));
  useEffect(() => {
    if (shown) {
      seen.add(src);
      return;
    }
    const frame = image.current?.parentElement;
    if (!frame) return;
    // Cards outside the scrolling tree (the open group) are in view already.
    const root = frame.closest('.tree-viewport');
    if (!root || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const observer = observerFor(root);
    showers.set(frame, () => setShown(true));
    observer.observe(frame);
    return () => {
      observer.unobserve(frame);
      showers.delete(frame);
    };
  }, [shown, src]);
  return (
    <img
      ref={image}
      src={shown ? src : undefined}
      data-src={src}
      // Without an address the browser draws an empty framed box.
      style={shown ? undefined : { visibility: 'hidden' }}
      decoding="async"
      alt=""
      onError={(event) => {
        event.currentTarget.style.display = 'none';
      }}
    />
  );
}
