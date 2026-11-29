/** Where the preview's native window goes, in the page's CSS pixels, and whether it shows. */
export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

/** A box smaller than this is not one the picture can go in. */
const SMALLEST = 40;

/** The most room left between two points looked at along the box's edge, in CSS pixels. */
const SPACING = 48;

/**
 * Points just inside the box's edge, no more than SPACING apart all the way
 * round, and its middle. Anything the page draws over the box -- a panel, a
 * dialog, a toast -- either crosses its edge or covers it whole, and would be
 * under the native window, which nothing in the page can cover.
 */
export function samplePoints(box: { left: number; top: number; width: number; height: number }): [number, number][] {
  const inset = 2;
  const left = box.left + inset;
  const right = box.left + box.width - inset;
  const top = box.top + inset;
  const bottom = box.top + box.height - inset;
  const along = (from: number, to: number) => {
    const count = Math.max(1, Math.ceil((to - from) / SPACING));
    return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
  };
  const xs = along(left, right);
  const ys = along(top, bottom).slice(1, -1);
  return [
    ...xs.map(x => [x, top] as [number, number]),
    ...xs.map(x => [x, bottom] as [number, number]),
    ...ys.map(y => [left, y] as [number, number]),
    ...ys.map(y => [right, y] as [number, number]),
    [box.left + box.width / 2, box.top + box.height / 2]
  ];
}

/**
 * The window's place for this box: null when there is no box to put it in,
 * hidden while anything covers the box or it is off the screen (`owns` says
 * whether the page's topmost element at a point is the box's own).
 */
export function placementFor(box: DOMRect | null, owns: (x: number, y: number) => boolean): Placement | null {
  if (!box || box.width < SMALLEST || box.height < SMALLEST / 2) {
    return null;
  }
  const visible = samplePoints(box).every(([x, y]) => owns(x, y));
  return { x: box.left, y: box.top, width: box.width, height: box.height, visible };
}

/** Whether the window is already where it should be: within half a pixel, and shown or hidden alike. */
export function samePlacement(a: Placement | null, b: Placement): boolean {
  return (
    !!a &&
    a.visible === b.visible &&
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}
