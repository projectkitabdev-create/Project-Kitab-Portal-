/** A 1080 by 1920 story image of your own place on a board. No names or IDs on it. */
export async function renderRankImage(x: { month: string; board: string; rank: number; hours: string }): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1920;
  const g = c.getContext('2d');
  if (!g) throw new Error('no canvas');
  await document.fonts.ready;
  const bg = g.createLinearGradient(0, 0, 0, 1920);
  bg.addColorStop(0, '#16405f'); bg.addColorStop(1, '#07131e');
  g.fillStyle = bg; g.fillRect(0, 0, 1080, 1920);
  g.textAlign = 'center';
  const text = (s: string, y: number, font: string, colour: string) => { g.font = font; g.fillStyle = colour; g.fillText(s, 540, y, 960); };
  const face = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  text('PROJECT KITAB', 260, `800 56px ${face}`, '#f4b400');
  text('My place this month', 520, `600 52px ${face}`, '#ffffff');
  text(`#${x.rank}`, 960, `900 380px ${face}`, '#f4b400');
  text(`${x.hours} of verified volunteering`, 1140, `700 56px ${face}`, '#ffffff');
  text(`${x.month} · ${x.board}`, 1240, `500 44px ${face}`, '#b9cbd9');
  text('har haath mein kitab', 1720, `italic 600 52px ${face}`, '#ffffff');
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
}
