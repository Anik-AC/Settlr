/**
 * Turn a PDF bill into page images, entirely on the phone, so PDFs go through the
 * exact same scanning path as photos. pdf.js is loaded only when a PDF is picked.
 * (Legacy build: works on older iOS/Android browsers too.)
 */
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

const MAX_EDGE = 2000; // px for the page's long side — small print on a letter-size page stays legible
const QUALITY = 0.82;

export const isPdf = (file) =>
  file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');

function toBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
}

/**
 * Render up to `maxPages` pages of a PDF file.
 * Returns { pages: [{ dataUrl, previewUrl }], totalPages } — revoke each previewUrl when done.
 */
export async function pdfToImages(file, maxPages) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    task.destroy();
    if (err?.name === 'PasswordException') throw new Error('That PDF is password-protected. Remove the password, or take a screenshot of it instead.');
    throw new Error('Couldn’t open that PDF. Try a screenshot of the bill instead.');
  }

  try {
    const count = Math.min(doc.numPages, Math.max(0, maxPages));
    const pages = [];
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: MAX_EDGE / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // PDFs have no background; JPEG would turn it black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      page.cleanup();
      const blob = await toBlob(canvas);
      pages.push({ dataUrl: canvas.toDataURL('image/jpeg', QUALITY), previewUrl: URL.createObjectURL(blob) });
      canvas.width = canvas.height = 0; // free the bitmap early (iOS caps total canvas memory)
    }
    return { pages, totalPages: doc.numPages };
  } finally {
    task.destroy();
  }
}
