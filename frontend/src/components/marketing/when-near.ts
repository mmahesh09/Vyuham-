/** Runs `start` once, when the element first comes within a screen or so of view, so drawings further down the page cost
 *  nothing while it loads. Returns a function that stops waiting. */
export function whenNear(element: Element, start: () => void) {
  const near = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      start();
    },
    { rootMargin: "600px 0px" },
  );
  near.observe(element);
  return () => near.disconnect();
}
