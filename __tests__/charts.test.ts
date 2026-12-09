import { smoothPath } from '@/lib/path';

describe('smoothPath', () => {
  it('is empty for no points and a lone move for one point', () => {
    expect(smoothPath([])).toBe('');
    expect(smoothPath([{ x: 5, y: 6 }])).toBe('M5,6');
  });

  it('passes through every data point', () => {
    const pts = [{ x: 0, y: 10 }, { x: 10, y: 0 }, { x: 20, y: 30 }];
    const d = smoothPath(pts);
    for (const p of pts) expect(d).toContain(`${p.x},${p.y}`);
    expect(d.match(/C/g)).toHaveLength(2);
  });

  it('never overshoots between points (no dip below a flat segment)', () => {
    // A flat segment followed by a spike must stay flat: control points clamp to the segment's own range.
    const d = smoothPath([{ x: 0, y: 50 }, { x: 10, y: 50 }, { x: 20, y: 0 }]);
    const firstCurve = d.split('C')[1].trim().split(' ').map((s) => s.split(',').map(Number));
    expect(firstCurve[0][1]).toBe(50);
    expect(firstCurve[1][1]).toBe(50);
    expect(d).not.toMatch(/NaN/);
  });
});
