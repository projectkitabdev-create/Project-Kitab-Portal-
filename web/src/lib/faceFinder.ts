import type { Face } from './faceFrame';

/* Finds where the face is in a photo, in this browser: no photo leaves it for another service, and
   it cannot tell who anyone is. Face detector: SSD MobileNet from @vladmandic/face-api (MIT); its
   model is in public/face. Both are large, so only a manager with a new team photo downloads them. */
type Finder = (picture: HTMLCanvasElement) => Promise<Face | null>;
let finder: Promise<Finder> | null = null;

async function load(): Promise<Finder> {
  const api = await import('@vladmandic/face-api/dist/face-api.esm.js');
  // Without the graphics chip each photo would freeze the page for many seconds.
  const tf = api.tf as unknown as { setBackend(name: string): Promise<boolean>; ready(): Promise<void> };
  if (!await tf.setBackend('webgl')) throw new Error('NO_GRAPHICS');
  await tf.ready();
  await api.nets.ssdMobilenetv1.loadFromUri('/face');
  const look = (c: HTMLCanvasElement) => api.detectAllFaces(c, new api.SsdMobilenetv1Options({ minConfidence: 0.25 }));
  // The very first look can come back empty, so it is spent on a blank picture.
  const blank = document.createElement('canvas');
  blank.width = blank.height = 512;
  blank.getContext('2d')!.fillRect(0, 0, 512, 512);
  await look(blank);
  return async (c) => {
    // The large, clear face is the person; small ones are people behind.
    const [best] = (await look(c)).map(({ box, score }) => ({ box, side: Math.max(box.width, box.height), weight: Math.max(box.width, box.height) * Math.sqrt(score) }))
      .sort((a, b) => b.weight - a.weight);
    if (!best) return null;
    const part = (v: number, low: number) => Math.round(Math.max(low, Math.min(1, v / c.width)) * 1000) / 1000;
    return { x: part(best.box.x + best.box.width / 2, 0), y: part(best.box.y + best.box.height / 2, 0), size: part(best.side, 0.01) };
  };
}

export async function findFace(photo: Blob): Promise<Face | null> {
  finder ??= load().catch((e) => { finder = null; throw e; });
  const look = await finder;
  const bitmap = await createImageBitmap(photo);
  // Team photos are square already (preparePhoto); this only guards an odd one.
  const side = Math.min(bitmap.width, bitmap.height);
  const c = document.createElement('canvas');
  c.width = c.height = side;
  c.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, side, side);
  bitmap.close();
  return look(c);
}
