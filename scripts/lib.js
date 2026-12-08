'use strict';

/*
 * Pure helpers, kept free of Playwright and network so they can be unit-tested.
 *
 * The one rule that matters: a vision model answers in its own normalised
 * 0..1000 grid over the screenshot, never in pixels, and that grid is relative
 * to the whole frame — so every point must be rescaled to the *current*
 * bounding box before it is clicked.
 */

const GRID = 1000;

/** Extract a JSON object from a model answer, tolerating fences and preamble. */
function parsePlan(text) {
  if (typeof text !== 'string') throw new TypeError('plan text must be a string');
  const cleaned = text
    .replace(/^\uFEFF/, '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) throw new Error('no JSON object in model answer');
  const plan = JSON.parse(cleaned.slice(start, end + 1));
  const points = Array.isArray(plan.points) ? plan.points.filter(isGridPoint) : [];
  plan.points = points;
  plan.action = plan.action || (points.length ? 'click' : 'skip');
  if (plan.action === 'click' && !points.length) plan.action = 'skip';
  return plan;
}

function isGridPoint(p) {
  return Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

/** Normalised 0..1000 point → page pixels, clamped into the frame. */
function toPixels(box, [nx, ny]) {
  const x = box.x + (clamp(nx) / GRID) * box.width;
  const y = box.y + (clamp(ny) / GRID) * box.height;
  return [
    Math.min(Math.max(x, box.x + 1), box.x + box.width - 1),
    Math.min(Math.max(y, box.y + 1), box.y + box.height - 1),
  ];
}

const clamp = (n) => Math.min(Math.max(n, 0), GRID);

/**
 * Some models return a box as [y1, x1, y2, x2] while claiming 0..1000; a centre
 * derived from such a box lands on the wrong object. Prefer explicit centres and
 * only fall back to a box when it is unambiguous.
 */
function planPoints(plan) {
  if (Array.isArray(plan.points) && plan.points.length) return plan.points.filter(isGridPoint);
  return (plan.objects || [])
    .map((o) => o.center)
    .filter(isGridPoint);
}

module.exports = { GRID, parsePlan, toPixels, planPoints, isGridPoint, clamp };
