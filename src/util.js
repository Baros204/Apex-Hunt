'use strict';
// Kleine Mathe-Helfer, die überall gebraucht werden.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const W = 1280;               // interne Bildschirmgröße
const H = 720;
const ARENA = { w: 1700, h: 1150, wall: 40 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

// Kürzester Winkelunterschied von "from" nach "to" (-PI..PI)
function angleDiff(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function rotateTowards(cur, target, maxStep) {
  const d = angleDiff(cur, target);
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
}

// Liegt ein Kreis (tx, ty, tr) in einem Kegel ab (cx, cy)?
function circleInCone(cx, cy, facing, range, halfArc, tx, ty, tr) {
  const d = dist(cx, cy, tx, ty);
  if (d - tr > range) return false;
  if (halfArc >= Math.PI || d <= tr) return true;
  const a = Math.atan2(ty - cy, tx - cx);
  const slack = Math.asin(Math.min(1, tr / d));
  return Math.abs(angleDiff(facing, a)) <= halfArc + slack;
}

// options: [[wert, gewicht], ...]
function pickWeighted(options) {
  let total = 0;
  for (const o of options) total += o[1];
  let r = Math.random() * total;
  for (const o of options) {
    r -= o[1];
    if (r <= 0) return o[0];
  }
  return options[options.length - 1][0];
}

function fillCircle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
}

// Nächster Punkt auf der Strecke a-b zu Punkt p
function closestOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return { x: ax + dx * t, y: ay + dy * t };
}

// Zufallsgenerator mit Startwert (mulberry32): gleiche Zahl → gleiche Folge.
// Damit können alle Mitspieler z. B. dieselbe Felsform aus nur einer Zahl erzeugen.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
