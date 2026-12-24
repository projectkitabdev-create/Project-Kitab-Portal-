/** Where a face is in a square photo: its centre and size as fractions of the side (api.team_set_face). */
export type Face = { x: number; y: number; size: number };

const between = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** How far to zoom, and the corner to start from, so the face sits near the middle of a square tile.
    Small faces come closer, faces that already fill the tile stay as they are, and the photo's edge
    never shows. */
export function faceFrame(face: Face | null | undefined): { zoom: number; left: number; top: number } {
  if (!face || !(face.size > 0)) return { zoom: 1, left: 0, top: 0 };
  const { x, y, size } = face;
  const MIDDLE = 0.46;   // a little above the middle, so hair and shoulders both fit
  const toCentre = Math.max(0.5 / Math.max(0.01, Math.min(x, 1 - x)), MIDDLE / Math.max(0.01, y), (1 - MIDDLE) / Math.max(0.01, 1 - y));
  const zoom = between(Math.max(0.36 / size, Math.min(toCentre, 0.52 / size)), 1, 2.4);
  const seen = 1 / zoom;
  return { zoom, left: between(x - seen / 2, 0, 1 - seen), top: between(y - seen * MIDDLE, 0, 1 - seen) };
}
