const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const A4_MARGIN_MM = 8;
const CSS_PX_PER_INCH = 96;
const MM_PER_INCH = 25.4;
const CAPTURE_PIXEL_LIMIT = 24_000_000;

const waitForFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function waitForImages(root) {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(images.map((image) => {
    if (image.complete) return image.decode?.().catch(() => undefined);
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('An invoice image did not finish loading.')), 15000);
      const finish = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      image.addEventListener('load', finish, { once: true });
      image.addEventListener('error', finish, { once: true });
    });
  }));
}

function safeFilePart(value) {
  return String(value || 'invoice').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'invoice';
}

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Capture the existing invoice DOM at a stable desktop width, then place that
 * raster capture on a single A4 page. This avoids a second layout engine and
 * avoids page breaks through invoice content.
 */
export default async function downloadInvoicePdf(invoiceElement, invoiceNo, format = 'a4') {
  if (!invoiceElement) throw new Error('The invoice is not available for download.');
  const thermal = format === 'thermal';
  const captureWidthMm = thermal ? 80 : A4_WIDTH_MM;
  const marginMm = thermal ? 3 : A4_MARGIN_MM;

  await document.fonts?.ready;
  await waitForImages(invoiceElement);
  await waitForFrame();
  await waitForFrame();

  const captureHost = document.createElement('div');
  captureHost.setAttribute('aria-hidden', 'true');
  captureHost.style.cssText = [
    'position:fixed',
    'left:-100000px',
    'top:0',
    'width:' + captureWidthMm + 'mm',
    'z-index:-1',
    'pointer-events:none',
    'background:#fff',
  ].join(';');

  const captureNode = invoiceElement.cloneNode(true);
  captureNode.style.width = captureWidthMm + 'mm';
  captureNode.style.maxWidth = captureWidthMm + 'mm';
  captureNode.style.margin = '0';
  captureNode.style.transform = 'none';
  captureHost.appendChild(captureNode);
  document.body.appendChild(captureHost);

  let canvas;
  try {
    await document.fonts?.ready;
    await waitForImages(captureNode);
    await waitForFrame();

    const cssWidth = captureNode.getBoundingClientRect().width;
    const cssHeight = captureNode.getBoundingClientRect().height;
    if (!cssWidth || !cssHeight) throw new Error('The invoice layout is empty.');

    const pixelRatio = Math.min(3, Math.sqrt(CAPTURE_PIXEL_LIMIT / (cssWidth * cssHeight)));
    const { toCanvas } = await import('html-to-image');
    canvas = await toCanvas(captureNode, {
      backgroundColor: '#ffffff',
      pixelRatio: Math.max(1, pixelRatio),
      cacheBust: false,
      skipAutoScale: false,
    });

    const cssWidthMm = (cssWidth / CSS_PX_PER_INCH) * MM_PER_INCH;
    const cssHeightMm = (cssHeight / CSS_PX_PER_INCH) * MM_PER_INCH;
    const pageWidthMm = thermal ? 80 : A4_WIDTH_MM;
    const pageHeightMm = thermal
      ? cssHeightMm + (2 * marginMm)
      : A4_HEIGHT_MM;
    const contentWidthMm = pageWidthMm - (2 * marginMm);
    const contentHeightMm = pageHeightMm - (2 * marginMm);
    const fitScale = Math.min(contentWidthMm / cssWidthMm, contentHeightMm / cssHeightMm);
    const imageWidthMm = cssWidthMm * fitScale;
    const imageHeightMm = cssHeightMm * fitScale;
    const imageX = (pageWidthMm - imageWidthMm) / 2;
    const imageY = (pageHeightMm - imageHeightMm) / 2;

    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: thermal ? [pageWidthMm, pageHeightMm] : 'a4',
      compress: true,
    });
    pdf.addImage(canvas, 'PNG', imageX, imageY, imageWidthMm, imageHeightMm, undefined, 'FAST');
    saveBlob(pdf.output('blob'), 'Invoice-' + safeFilePart(invoiceNo) + '.pdf');
  } finally {
    captureHost.remove();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
