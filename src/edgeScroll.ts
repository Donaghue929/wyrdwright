// Edge scrolling while dragging, the same in every canvas (Bloodlines,
// Timelines, Maps): near the edge of the window (not just the canvas), or past
// it, the view scrolls that way, faster the nearer (or further past) the edge.

// The zone at the window's edge, and the top speed (screen pixels a second)
// at its very edge.
export const EDGE_ZONE = 50;
export const EDGE_SPEED = 900;

// How fast to scroll for the mouse here, in screen pixels a second: negative
// is towards the left or top.
export function edgePush(x: number, y: number) {
  const push = (at: number, max: number) => {
    const depth = Math.min(EDGE_ZONE * 2, Math.max(0, EDGE_ZONE - at)) - Math.min(EDGE_ZONE * 2, Math.max(0, EDGE_ZONE - (max - at)));
    return -(depth / EDGE_ZONE) * EDGE_SPEED;
  };
  return { x: push(x, window.innerWidth), y: push(y, window.innerHeight) };
}

// Runs every frame while going() says so: step() gets how far to scroll this
// frame (screen pixels) for the mouse at pointer(). Returns a stop function.
export function edgeLoop(
  going: () => boolean,
  pointer: () => { x: number; y: number },
  step: (dx: number, dy: number) => void
): () => void {
  let last = performance.now();
  let run = 0;
  const tick = (now: number) => {
    if (!going()) {
      run = 0;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const p = pointer();
    const v = edgePush(p.x, p.y);
    if (v.x || v.y) step(v.x * dt, v.y * dt);
    run = requestAnimationFrame(tick);
  };
  run = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(run);
}