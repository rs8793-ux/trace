import { test } from 'node:test';
import assert from 'node:assert/strict';
const { partCrops, cropForLibrary, cropsIn, cropFrame, padBox } = await import('../app/part-crops.ts');

const view = { kind: 'installation', title: 'Mesh projection', caveat: '', parts: [
  { id: 'mesh', name: 'Hanging mesh screen', evidence: 'observed' },
  { id: 'projector', name: 'Ceiling projector', evidence: 'observed', libraryRef: { library: 'component', id: 'projector', name: 'Short-throw projector', sourceUrl: 'https://example.org' } },
  { id: 'depth', name: 'Possible depth camera', evidence: 'inferred', libraryRef: { library: 'sensor', id: 'depth_camera', name: 'Depth camera', sourceUrl: 'https://example.org' } },
  { id: 'frame', name: 'Frame', evidence: 'inferred' },
] };
const drawing = { file: 'd.png', size: [1000, 1500], anchors: [
  { id: 'mesh', x: 0.5, y: 0.6, box: { x0: 0.2, y0: 0.4, x1: 0.8, y1: 0.8 } },
  { id: 'projector', x: 0.4, y: 0.1, box: { x0: 0.3, y0: 0.05, x1: 0.5, y1: 0.15 } },
  { id: 'depth', x: 0.7, y: 0.1, box: { x0: 0.65, y0: 0.08, x1: 0.75, y1: 0.12 } },
  { id: 'frame', x: 0.5, y: 0.3 }, // no outline: no crop
] };

test('only outlined parts get a crop, and library cards find theirs', () => {
  const crops = partCrops(view, drawing);
  assert.deepEqual(crops.map(crop => crop.partId), ['mesh', 'projector', 'depth']);
  assert.equal(cropForLibrary(crops, 'sensor', 'depth_camera')?.partId, 'depth');
  assert.equal(cropForLibrary(crops, 'component', 'depth_camera'), undefined);
  assert.deepEqual(partCrops(view, { ...drawing, size: null }), []); // size unknown: nothing to cut
});

test('a build shows the drawn parts it names, in the order it names them', () => {
  const crops = partCrops(view, drawing);
  const ids = text => cropsIn(text, crops).map(crop => crop.partId);
  assert.deepEqual(ids('Sensing: Azure Kinect or Intel RealSense depth camera\nOutput: Ceiling projector onto the mesh'), ['depth', 'projector']);
  assert.deepEqual(ids('Output: Projectors onto a hanging mesh screen'), ['projector', 'mesh']);
  assert.deepEqual(ids('Sensing: Webcam\nSoftware: frame differencing'), []); // one-word names are too generic
});

test('a crop fits the padded outline in the tile, centred', () => {
  const padded = padBox({ x0: 0, y0: 0.5, x1: 0.5, y1: 1 }); // 14% of the size on each side, kept inside the drawing
  assert.deepEqual(Object.values(padded).map(value => Math.round(value * 1000) / 1000), [0, 0.43, 0.57, 1]);
  const { window, image } = cropFrame({ x0: 0.3, y0: 0.05, x1: 0.5, y1: 0.15 }, [1000, 1500], [64, 64]);
  // Padded box: 0.272–0.528 wide (256 px), 0.029–0.171 tall (213 px): width decides the scale.
  assert.ok(Math.abs(window.width - 64) < 1e-9);
  assert.ok(window.height < 64 && Math.abs(window.top - (64 - window.height) / 2) < 1e-9);
  const scale = 64 / 256;
  assert.ok(Math.abs(image.width - 1000 * scale) < 1e-6 && Math.abs(image.left + 272 * scale) < 1e-6);
});
