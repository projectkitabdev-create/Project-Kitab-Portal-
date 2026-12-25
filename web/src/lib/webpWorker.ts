import encode from '@jsquash/webp/encode';

/* Makes a WebP where the browser cannot (Safari, so every iPhone). Google's own encoder, from
   @jsquash/webp (Apache-2.0), run in this browser. It needs WebAssembly, which the site's security
   policy blocks: public/_headers allows it for this one file only. */
self.onmessage = async (e: MessageEvent<{ picture: ImageData; quality: number }>) => {
  try {
    const bytes = await encode(e.data.picture, { quality: Math.round(e.data.quality * 100) });
    self.postMessage({ bytes }, { transfer: [bytes] });
  } catch { self.postMessage({ failed: true }); }
};
