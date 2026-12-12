import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api';
import InvoiceView from '../components/InvoiceView';
import FormatToggle from '../components/FormatToggle';

const MAROON = '#4a1424';

// Customer's bill page. Opened from the WhatsApp link, no login needed.
export default function PublicBill() {
  const { token } = useParams();
  const [inv, setInv] = useState(null);
  const [err, setErr] = useState('');
  const [format, setFormat] = useState('a4');
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    api.get(`/public/invoice/${encodeURIComponent(token)}`)
      .then((r) => setInv(r.data))
      .catch(() => setErr('Bill not found.'));
  }, [token]);

  const downloadPdf = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setDownloadError('');

    let invoiceClone;
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);
      const invoice = document.getElementById('invoice');
      if (!invoice) throw new Error('Invoice is not ready');

      // Render at the selected paper width, independent of the customer's screen size.
      const isThermal = format === 'thermal';
      const printableWidth = isThermal ? 74 : 194;
      invoiceClone = invoice.cloneNode(true);
      invoiceClone.style.position = 'fixed';
      invoiceClone.style.left = '0';
      invoiceClone.style.top = '0';
      invoiceClone.style.zIndex = '-1';
      invoiceClone.style.width = `${printableWidth}mm`;
      invoiceClone.style.maxWidth = 'none';
      invoiceClone.style.margin = '0';
      // Match the print stylesheet: A4 has no invoice padding; thermal keeps its 12px padding.
      if (!isThermal) invoiceClone.style.padding = '0';
      document.body.appendChild(invoiceClone);

      if (document.fonts?.ready) await document.fonts.ready;
      await Promise.all([...invoiceClone.querySelectorAll('img')].map((img) => (
        typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve()
      )));

      const captureWidth = Math.ceil(invoiceClone.getBoundingClientRect().width);
      const captureHeight = Math.ceil(invoiceClone.getBoundingClientRect().height);
      if (!captureWidth || !captureHeight) throw new Error('Invoice layout is empty');
      const printableHeight = isThermal ? captureHeight : 297 - 16;
      const captureScale = Math.min(
        3,
        16000 / captureWidth,
        16000 / captureHeight,
        Math.sqrt(32000000 / (captureWidth * captureHeight)),
      );

      const canvas = await html2canvas(invoiceClone, {
        // Match the PDF page's CSS viewport so small screens cannot reflow the invoice.
        windowWidth: Math.ceil((printableWidth * 96) / 25.4),
        windowHeight: Math.ceil((printableHeight * 96) / 25.4),
        width: captureWidth,
        height: captureHeight,
        scrollX: 0,
        scrollY: 0,
        scale: captureScale,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      if (!canvas.width || !canvas.height) throw new Error('PDF render is empty');
      invoiceClone.remove();
      invoiceClone = null;

      const safeInvoiceNo = String(inv.invoiceNo || 'bill').replace(/[\\/:*?"<>|]+/g, '-');
      const pdf = isThermal
        ? new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, (canvas.height / canvas.width) * printableWidth + 6], compress: true })
        : new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

      if (isThermal) {
        const contentWidth = printableWidth;
        const contentHeight = (canvas.height / canvas.width) * contentWidth;
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 3, 3, contentWidth, contentHeight);
      } else {
        const margin = 8;
        const contentWidth = 210 - margin * 2;
        const contentHeight = 297 - margin * 2;
        const sliceHeight = Math.floor((contentHeight / contentWidth) * canvas.width);
        let top = 0;

        while (top < canvas.height) {
          const height = Math.min(sliceHeight, canvas.height - top);
          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = canvas.width;
          pageCanvas.height = height;
          const context = pageCanvas.getContext('2d');
          if (!context) throw new Error('Could not prepare PDF page');
          context.drawImage(canvas, 0, top, canvas.width, height, 0, 0, canvas.width, height);
          if (top > 0) pdf.addPage();
          pdf.addImage(pageCanvas.toDataURL('image/jpeg', 0.94), 'JPEG', margin, margin, contentWidth, (height / canvas.width) * contentWidth);
          top += height;
        }
      }

      pdf.save(`${safeInvoiceNo}.pdf`);
    } catch {
      setDownloadError('PDF download nahi ho paya. Please dobara try karein.');
    } finally {
      invoiceClone?.remove();
      setIsDownloading(false);
    }
  };

  if (err) return <div className="p-8 text-center text-stone-600">{err}</div>;
  if (!inv) return <div className="p-8 text-center text-stone-400">Loading...</div>;

  return (
    <div className="min-h-screen space-y-4 bg-[#fbf6ee] p-3 md:p-6">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#ece2d0] bg-white p-3 shadow-sm print:hidden">
        <span className="text-sm font-extrabold" style={{ color: MAROON }}>{inv.shop?.name || 'Invoice'} · {inv.invoiceNo}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <FormatToggle value={format} onChange={setFormat} />
          <button type="button" className="rounded-lg border border-[#4a1424] px-4 py-2 text-sm font-bold" style={{ color: MAROON }} onClick={() => window.print()}>Print</button>
          <button type="button" disabled={isDownloading} className="rounded-lg px-4 py-2 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-70" style={{ background: MAROON }} onClick={downloadPdf}>{isDownloading ? 'Preparing PDF...' : 'Download PDF'}</button>
        </div>
      </div>
      {downloadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 print:hidden">{downloadError}</p>}
      <div className="overflow-x-auto">
       <InvoiceView invoice={inv} format={format} detailed />
      </div>
    </div>
  );
}
