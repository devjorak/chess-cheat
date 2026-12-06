import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERSPECTIVE_BOARD_CORNERS,
  computeBoardHomography,
  projectPoint,
  projectSquareCenter,
  projectSquarePolygon,
  sanitizeBoardCorners,
} from './arHomography';

test('computeBoardHomography maps unit corners accurately onto an angled perspective trapezoid', () => {
  const H = computeBoardHomography(PERSPECTIVE_BOARD_CORNERS);
  const tl = projectPoint(H, 0, 0);
  const tr = projectPoint(H, 1, 0);
  const br = projectPoint(H, 1, 1);
  const bl = projectPoint(H, 0, 1);

  assert.ok(Math.abs(tl.x - PERSPECTIVE_BOARD_CORNERS.topLeft.x) < 1e-4);
  assert.ok(Math.abs(tl.y - PERSPECTIVE_BOARD_CORNERS.topLeft.y) < 1e-4);
  assert.ok(Math.abs(tr.x - PERSPECTIVE_BOARD_CORNERS.topRight.x) < 1e-4);
  assert.ok(Math.abs(br.x - PERSPECTIVE_BOARD_CORNERS.bottomRight.x) < 1e-4);
  assert.ok(Math.abs(bl.y - PERSPECTIVE_BOARD_CORNERS.bottomLeft.y) < 1e-4);
});

test('projectSquareCenter respects White vs Black orientation and perspective foreshortening', () => {
  const H = computeBoardHomography(PERSPECTIVE_BOARD_CORNERS);

  const e2White = projectSquareCenter(H, 'e2', 'w');
  const e7White = projectSquareCenter(H, 'e7', 'w');
  assert.ok(e2White && e7White);
  // With White at bottom, e2 has larger Y (lower on screen) than e7
  assert.ok(e2White.y > e7White.y);

  const e2Black = projectSquareCenter(H, 'e2', 'b');
  const e7Black = projectSquareCenter(H, 'e7', 'b');
  assert.ok(e2Black && e7Black);
  // With Black at bottom, e2 is near the top (smaller Y) than e7
  assert.ok(e2Black.y < e7Black.y);

  const poly = projectSquarePolygon(H, 'e4', 'w');
  assert.equal(poly?.length, 4);
});

test('sanitizeBoardCorners rejects collapsed quadrilaterals and clamps valid points', () => {
  const invalid = sanitizeBoardCorners({
    topLeft: [0.5, 0.5],
    topRight: [0.51, 0.5],
    bottomRight: [0.51, 0.51],
    bottomLeft: [0.5, 0.51],
  });
  assert.equal(invalid, null);

  const valid = sanitizeBoardCorners({
    topLeft: [-0.2, 0.1],
    topRight: [1.3, 0.1],
    bottomRight: [0.9, 0.95],
    bottomLeft: [0.1, 0.95],
  });
  assert.ok(valid);
  assert.equal(valid.topLeft.x, 0.01);
  assert.equal(valid.topRight.x, 0.99);
});
