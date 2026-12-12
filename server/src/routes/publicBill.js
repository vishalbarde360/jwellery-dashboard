import express from 'express';
import Invoice from '../models/Invoice.js';
import Customer from '../models/Customer.js';
import Setting from '../models/Setting.js';
import Return from '../models/Return.js';
import { tenantStore } from '../config/tenantContext.js';
import puppeteer from 'puppeteer';

const router = express.Router();
let browserPromise;

async function getBrowser() {
  if (!browserPromise) {
    const pending = puppeteer.launch({
      // Use Puppeteer's dedicated headless binary for server-side PDF work.
      headless: 'shell',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-extensions',
        '--disable-background-networking',
      ],
    });
    browserPromise = pending;
    try {
      const browser = await pending;
      browser.once('disconnected', () => {
        if (browserPromise === pending) browserPromise = null;
      });
      return browser;
    } catch (error) {
      if (browserPromise === pending) browserPromise = null;
      throw error;
    }
  }
  return browserPromise;
}

router.get('/public/invoice/:token/pdf', async (req, res) => {
  let page;
  try {
    const inv = await Invoice.findOne({ publicToken: req.params.token, status: 'paid' })
      .setOptions({ publicLookup: true })
      .select('invoiceNo')
      .lean();
    if (!inv) return res.status(404).json({ message: 'Not found' });

    const clientUrl = process.env.CLIENT_URL;
    if (!clientUrl) return res.status(503).json({ message: 'PDF download is temporarily unavailable.' });

    const format = req.query.format === 'thermal' ? 'thermal' : 'a4';
    const billUrl = new URL(`/bill/${encodeURIComponent(req.params.token)}`, clientUrl);
    billUrl.searchParams.set('format', format);

    const browser = await getBrowser();
    page = await browser.newPage();
    page.setDefaultNavigationTimeout(30000);
    page.setDefaultTimeout(30000);
    await page.setViewport({ width: format === 'thermal' ? 360 : 900, height: 1200, deviceScaleFactor: 1 });
    // Wait for the SPA shell, then wait specifically for the invoice below. Waiting for
    // networkidle can hang on analytics or long-lived requests even after the bill loads.
    await page.goto(billUrl.toString(), { waitUntil: 'domcontentloaded' });
    await page.emulateMediaType('print');
    await page.waitForFunction(() => {
      const invoice = document.getElementById('invoice');
      return invoice && invoice.getBoundingClientRect().height > 0;
    });
    await page.evaluate(async () => {
      if (document.fonts?.ready) await document.fonts.ready;
      await Promise.all([...document.images].map((img) => (
        typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve()
      )));
    });

    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
    if (!pdf?.byteLength) throw new Error('PDF render returned an empty file');
    const filename = `${String(inv.invoiceNo || 'bill').replace(/[^a-zA-Z0-9._-]/g, '-')}.pdf`;
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    });
    return res.send(Buffer.from(pdf));
  } catch (error) {
    console.error('Public bill PDF render failed:', error);
    return res.status(503).json({ message: 'PDF download is temporarily unavailable. Please try again.' });
  } finally {
    await page?.close().catch(() => {});
  }
});

// Login nasnara route. Customer la purn bill dakhavto.
router.get('/public/invoice/:token', async (req, res) => {
  const inv = await Invoice.findOne({ publicToken: req.params.token, status: 'paid' }).setOptions({ publicLookup: true }).lean();
  if (!inv) return res.status(404).json({ message: 'Not found' });
  // Purn invoice, fakt internal fields kadhun (tenant, user, branch, keys).
  const { tenant, idempotencyKey, createdBy, branch, customerId, publicToken, __v, ...safe } = inv;
  // Shop logo and completed returns / exchanges for this bill.
  // Read inside this invoice's own tenant, so no other shop's data can be reached.
  try {
    const [st, rets, customer] = await tenantStore.run({ tenantId: inv.tenant }, () => Promise.all([
      Setting.findOne().select('logo').lean(),
      Return.find({ invoice: inv._id, status: 'completed' }).select('returnNo lines.barcode lines.name lines.refundValue settlement refundMode creditNoteNo total exchange.invoiceNo exchange.newTotal exchange.extraPaid exchange.refundBack exchange.payMode decidedAt').lean(),
      !safe.customer?.address && (customerId
        ? Customer.findById(customerId).select('address').lean()
        : safe.customer?.phone ? Customer.findOne({ phone: safe.customer.phone }).select('address').lean() : null),
    ]));
    if (st?.logo) safe.shopLogo = st.logo;
    if (!safe.customer?.address && customer?.address) safe.customer = { ...(safe.customer || {}), address: customer.address };
    if (rets?.length) safe.returns = rets.map(({ _id, ...r }) => r);
  } catch { /* the bill still opens without a logo or returns */ }
  res.json(safe);
});

export default router;
