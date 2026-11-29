import { placementFor, samePlacement, samplePoints } from './preview-placement';

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height }) as DOMRect;

describe('preview placement', () => {
  it('looks all round the box, just inside its edge, at most 48 px apart, and at its middle', () => {
    const points = samplePoints(rect(100, 50, 320, 180));
    expect(points).toContainEqual([102, 52]);
    expect(points).toContainEqual([418, 228]);
    expect(points).toContainEqual([102, 228]);
    expect(points).toContainEqual([418, 52]);
    expect(points.at(-1)).toEqual([260, 140]);
    const top = points.filter(([, y]) => y === 52).map(([x]) => x).sort((a, b) => a - b);
    const left = points.filter(([x]) => x === 102).map(([, y]) => y).sort((a, b) => a - b);
    for (const side of [top, left]) {
      side.slice(1).forEach((at, i) => expect(at - side[i]).toBeLessThanOrEqual(48));
    }
  });

  it('sees a toast that reaches only a little way over one edge', () => {
    // A toast 50 px tall, 30 px into the box's right side: between where a 3 x 3 grid would look.
    const toast = (x: number, y: number) => x > 390 && y > 100 && y < 150;
    expect(placementFor(rect(100, 50, 320, 180), (x, y) => !toast(x, y))?.visible).toBe(false);
  });

  it('puts the window on the box, shown, when the box is on top everywhere', () => {
    expect(placementFor(rect(10, 20, 320, 180), () => true)).toEqual({ x: 10, y: 20, width: 320, height: 180, visible: true });
  });

  it('hides it when anything covers even one corner, or part of the box is off the screen', () => {
    expect(placementFor(rect(10, 20, 320, 180), (x, y) => !(x > 300 && y > 190))?.visible).toBe(false);
  });

  it('has no place for a box that is gone or too small', () => {
    expect(placementFor(null, () => true)).toBeNull();
    expect(placementFor(rect(0, 0, 0, 0), () => true)).toBeNull();
    expect(placementFor(rect(0, 0, 39, 180), () => true)).toBeNull();
  });

  it('counts a move under half a pixel as no move, and showing or hiding as a change', () => {
    const at = { x: 10, y: 20, width: 320, height: 180, visible: true };
    expect(samePlacement(at, { ...at, x: 10.4 })).toBe(true);
    expect(samePlacement(at, { ...at, x: 11 })).toBe(false);
    expect(samePlacement(at, { ...at, visible: false })).toBe(false);
    expect(samePlacement(null, at)).toBe(false);
  });
});
