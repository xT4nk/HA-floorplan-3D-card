// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — the picture to trace in the visual editor: a photo or a scan of the plan, under the drawing.
 *
 * It is only a help for drawing: it stays in the browser (localStorage), it is never sent anywhere and never goes in the YAML.
 * Where it is: { x, y } the plan point of its top left corner, `s` cm per pixel, `a` its turn in radians.
 */
const KEY = 'floorplan-3d-card-picture', PLACE = `${KEY}-place`;
const SIDE = 2000;                                           // px: enough to read a plan, light enough to be kept
const STRAIGHT = 15 * Math.PI / 180;                         // a line within 15° of level or upright is meant to be straight

/** The plan point of the pixel (u, v). */
export const pictureToPlan = (pic, u, v) => { const c = Math.cos(pic.a), n = Math.sin(pic.a); return [pic.x + (u * c - v * n) * pic.s, pic.y + (u * n + v * c) * pic.s]; };
/** The four corners of the picture on the plan. */
export const pictureCorners = pic => [[0, 0], [pic.w, 0], [pic.w, pic.h], [0, pic.h]].map(([u, v]) => pictureToPlan(pic, u, v));

/** Before the scale is known: as large as the plan that is there, or 10 metres on the longer side. */
export function placePicture(w, h, box = null) {
  const s = box ? Math.max(box.w / w, box.h / h) : 1000 / Math.max(w, h), c = box ? [box.cx, box.cy] : [w * s / 2, h * s / 2];
  return { w, h, x: c[0] - w * s / 2, y: c[1] - h * s / 2, s, a: 0, o: 0.7, on: true, scaled: false };
}
/** The picture made k times larger and turned around a point of the plan. */
export function movePicture(pic, about, k, turn) {
  const c = Math.cos(turn), n = Math.sin(turn), dx = pic.x - about[0], dy = pic.y - about[1];
  return { ...pic, x: about[0] + k * (dx * c - dy * n), y: about[1] + k * (dx * n + dy * c), s: pic.s * k, a: (pic.a + turn) % (Math.PI * 2) };
}
/** A quarter of a turn, around its middle. */
export const turnPicture = pic => movePicture(pic, pictureToPlan(pic, pic.w / 2, pic.h / 2), 1, Math.PI / 2);
/** The line from a to b, drawn on the picture, is `len` cm long: sets the scale, and straightens the picture when the line is
 *  nearly level or upright. Null when the line or the length make no sense. */
export function scalePicture(pic, a, b, len) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(L > 0) || !(len > 0) || !Number.isFinite(len)) return null;
  const k = len / L; if (!(pic.s * k > 1e-4 && pic.s * k < 100)) return null;
  const at = Math.atan2(b[1] - a[1], b[0] - a[0]), turn = Math.round(at / (Math.PI / 2)) * (Math.PI / 2) - at;
  return { ...movePicture(pic, a, k, Math.abs(turn) <= STRAIGHT ? turn : 0), scaled: true };
}

/** Reads a file chosen by the user: { src, w, h }, made smaller. Throws when it is not a picture. */
export async function readPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const W = im.naturalWidth || 1000, H = im.naturalHeight || 1000, k = Math.min(1, SIDE / Math.max(W, H)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return { src: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}

const placeOf = ({ src, ...rest }) => rest;
/** Keeps the picture for the next time. A browser with no space left simply does not remember it. */
export function keepPicture(pic, whole = false) {
  try { if (whole) { localStorage.removeItem(KEY); localStorage.setItem(KEY, pic.src); } localStorage.setItem(PLACE, JSON.stringify(placeOf(pic))); } catch (e) { /* it works all the same */ }
}
export function lastPicture() {
  try {
    const src = localStorage.getItem(KEY), p = JSON.parse(localStorage.getItem(PLACE));
    return src && src.startsWith('data:image/') && p && ['w', 'h', 'x', 'y', 's', 'a'].every(f => Number.isFinite(p[f])) && p.w > 0 && p.s > 0 ? { o: 0.7, ...p, src, on: true } : null;
  } catch (e) { return null; }
}
export const hasPicture = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
export function forgetPicture() { try { localStorage.removeItem(KEY); localStorage.removeItem(PLACE); } catch (e) { /* nothing was kept */ } }
