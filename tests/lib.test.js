'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parsePlan, toPixels, planPoints } = require('../scripts/lib.js');

test('parsePlan strips fences and preamble', () => {
  const plan = parsePlan('Here you go:\n```json\n{"objects":[],"points":[[10,20]],"confidence":0.9}\n```');
  assert.deepStrictEqual(plan.points, [[10, 20]]);
  assert.strictEqual(plan.action, 'click');
});

test('parsePlan falls back to skip when there is nothing to click', () => {
  assert.strictEqual(parsePlan('{"objects":[],"select":[],"none_match":true}').action, 'skip');
  assert.strictEqual(parsePlan('{"points":[],"action":"click"}').action, 'skip');
});

test('parsePlan rejects garbage instead of clicking somewhere random', () => {
  assert.throws(() => parsePlan('I cannot help with that.'), /no JSON object/);
  const malformed = parsePlan('{"points":[[10]],"action":"click"}');
  assert.deepStrictEqual(malformed.points, []);
  assert.strictEqual(malformed.action, 'skip');
});

test('model grid is 0..1000 over the current frame, not pixels', () => {
  const box = { x: 126.67, y: 265.48, width: 520, height: 570 };
  const [x, y] = toPixels(box, [500, 500]);
  assert.ok(Math.abs(x - (126.67 + 260)) < 0.01);
  assert.ok(Math.abs(y - (265.48 + 285)) < 0.01);
});

test('points outside the grid are clamped into the frame', () => {
  const box = { x: 0, y: 0, width: 200, height: 100 };
  assert.deepStrictEqual(toPixels(box, [-40, 1500]).map(Math.round), [1, 99]);
});

test('planPoints prefers explicit points and falls back to object centres', () => {
  assert.deepStrictEqual(planPoints({ points: [[1, 2]], objects: [{ center: [9, 9] }] }), [[1, 2]]);
  assert.deepStrictEqual(planPoints({ objects: [{ center: [3, 4] }, { center: null }] }), [[3, 4]]);
});
