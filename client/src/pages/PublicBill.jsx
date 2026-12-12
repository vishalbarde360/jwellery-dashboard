import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api';
import InvoiceView from '../components/InvoiceView';
import FormatToggle from '../components/FormatToggle';

const MAROON = '#4a1424';

async function getPdfDownloadError(error) {
  const status = error.response?.status;
  let serverMessage = '';
  const body = error.response?.data;

  if (body instanceof Blob) {
    try {
      serverMessage = JSON.parse(await body.text()).message || '';
    } catch { /* non-JSON error response */ }
  } else if (typeof body?.message === 'string') {
    serverMessage = body.message;
  }

  if (status === 404) {
    return serverMessage.toLowerCase() === 'not found'
      ? 'This bill could not be found. Refresh the page and try again.'
      : 'PDF download is not available on the server yet. Please contact the shop.';
  }
  if (!status) return 'Could not connect to the server. Check your connection and try again.';
  return serverMessage || `PDF download failed (error ${status}). Please try again.`;
}

// Customer's bill page. Opened from the WhatsApp link, no login needed.
export default function PublicBill() {
  const { token } = useParams();
  const [inv, setInv] = useState(null);
  const [err, setErr] = useState('');
  const [format, setFormat] = useState(() => (new URLSearchParams(window.location.search).get('format') === 'thermal' ? 'thermal' : 'a4'));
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

    try {
      const response = await api.get(`/public/invoice/${encodeURIComponent(token)}/pdf`, {
        params: { format },
        responseType: 'blob',
      });
      if (!response.data?.size) throw new Error('PDF is empty');

      const fileUrl = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = fileUrl;
      link.download = `${String(inv.invoiceNo || 'bill').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 30000);
    } catch (error) {
      setDownloadError(await getPdfDownloadError(error));
    } finally {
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
