import { Router } from 'express';
import Invoice from '../models/Invoice.js';
import Item from '../models/Item.js';
import Return from '../models/Return.js';
import Setting from '../models/Setting.js';
import StockMovement from '../models/StockMovement.js';
import { protect, need, needAny } from '../middleware/auth.js';
import { can } from '../config/permissions.js';
import { nextNumber } from '../utils/counter.js';
import { runInTransaction } from '../utils/tx.js';
import { HttpError } from '../utils/errors.js';
import { parseCodes } from '../utils/billing.js';
import { createInvoiceTx } from './invoices.js';

const MODES = ['cash', 'card', 'upi', 'bank'];
const r2 = (n) => Math.round(Number(n) * 100) / 100;

const router = Router();
router.use(protect);

// A piece can only be returned against the bill that LAST sold it.
async function soldOnThisBill(itemId, invoiceNo, session) {
  let q = StockMovement.findOne({ item: itemId, type: 'sale' }).sort({ createdAt: -1 }).lean();
  if (session) q = q.session(session);
  const m = await q;
  return m?.ref === invoiceNo;
}

router.get('/', needAny('returns.create', 'returns.approve', 'sales.read'), async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  res.json(await Return.find(filter).sort({ createdAt: -1 }).limit(100).lean());
});

// Steps 1-4: open the original bill, pick items, give reason and refund value, choose refund or credit note.
// This only REQUESTS the return. Stock does not change until a manager approves.
router.post('/', need('returns.create'), async (req, res) => {
  const { invoiceNo, items, reason, settlement = 'refund', refundMode } = req.body;
  if (!reason?.trim()) throw new HttpError(400, 'Give a reason for the return');
  if (!['refund', 'credit_note', 'exchange'].includes(settlement)) throw new HttpError(400, 'Choose return or exchange');
  if (settlement === 'refund' && !MODES.includes(refundMode)) throw new HttpError(400, 'Choose how the refund is paid');

  // Exchange: the new pieces must exist and be in stock now. Their final price is worked out when a manager approves.
  let exchange;
  if (settlement === 'exchange') {
    const newCodes = parseCodes(req.body.exchange?.barcodes);
    const payMode = req.body.exchange?.payMode || 'cash';
    if (!MODES.includes(payMode)) throw new HttpError(400, 'Choose how the difference is paid');
    const found = await Item.find({ barcode: { $in: newCodes } }).select('barcode status').lean();
    for (const c of newCodes) {
      const it = found.find((f) => f.barcode === c);
      if (!it) throw new HttpError(400, `New piece ${c} was not found`);
      if (it.status !== 'available') throw new HttpError(409, `New piece ${c} is not in stock`);
    }
    const busy = await Return.findOne({ status: 'pending', 'exchange.barcodes': { $in: newCodes } }).lean();
    if (busy) throw new HttpError(409, `A new piece is already held for exchange ${busy.returnNo}`);
    exchange = { barcodes: newCodes, payMode, estimate: Number(req.body.exchange?.estimate) || undefined };
  }

  const inv = await Invoice.findOne({ invoiceNo: String(invoiceNo || '').toUpperCase() }).lean();
  if (!inv || inv.status !== 'paid') throw new HttpError(404, 'No paid bill with that number');
  if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Select the pieces being returned');

  const codes = items.map((x) => x.barcode);
  if (new Set(codes).size !== codes.length) throw new HttpError(400, 'A piece is selected twice');

  const lines = [];
  for (const x of items) {
    const line = inv.lines.find((l) => l.barcode === x.barcode);
    if (!line) throw new HttpError(400, `${x.barcode} is not on this bill`);
    // A returned piece is always valued at its price on the bill. The value cannot be changed.
    const refundValue = Number(line.total);
    // Returns can never exceed what was sold.
    if (!(refundValue > 0) || refundValue > line.total) throw new HttpError(400, `Refund for ${x.barcode} must be above 0 and at most ₹${line.total}`);
    if (!(await soldOnThisBill(line.item, inv.invoiceNo))) throw new HttpError(409, `${x.barcode} has been sold again since this bill`);
    lines.push({ item: line.item, barcode: line.barcode, name: line.name, refundValue });
  }

  const prior = await Return.findOne({ invoiceNo: inv.invoiceNo, status: { $in: ['pending', 'completed'] }, 'lines.barcode': { $in: codes } }).lean();
  if (prior) throw new HttpError(409, `Already returned or waiting for approval (${prior.returnNo})`);

  const returnNo = await nextNumber('return', 'RET');
  res.status(201).json(await Return.create({
    returnNo, invoice: inv._id, invoiceNo: inv.invoiceNo, lines, reason, settlement,
    refundMode: settlement === 'refund' ? refundMode : undefined, exchange,
    total: lines.reduce((t, l) => t + l.refundValue, 0), createdBy: req.user._id,
  }));
});

// Step 5: approve -> refund or credit note is recorded and stock status changes to "returned, under check".
// The piece cannot be sold again until it is inspected.
router.post('/:id/approve', need('returns.approve'), async (req, res) => {
  const out = await runInTransaction(async (session) => {
    const r = await Return.findById(req.params.id).session(session);
    if (!r || r.status !== 'pending') throw new HttpError(404, 'No pending return found');

    const settings = (await Setting.findOne().session(session).lean()) || {};
    const limit = settings.maxManagerRefund ?? 50000;
    const bigOk = can(req.user.role, 'refund.large');
    // An exchange pays out money only when the new pieces cost less. That part is checked below.
    if (r.settlement !== 'exchange' && r.total > limit && !bigOk) throw new HttpError(403, `Returns above ₹${limit} need the owner`);

    for (const l of r.lines) {
      if (!(await soldOnThisBill(l.item, r.invoiceNo, session))) throw new HttpError(409, `${l.barcode} has been sold again since this bill`);
      const ok = await Item.findOneAndUpdate({ _id: l.item, status: { $in: ['sold', 'removed'] } }, { status: 'returned_check' }, { session });
      if (!ok) throw new HttpError(409, `${l.barcode} is not marked as sold or removed`);
      await StockMovement.create([{ item: l.item, type: 'return', toStatus: 'returned_check', ref: r.returnNo, by: req.user._id, note: r.reason }], { session });
    }
    if (r.settlement === 'credit_note') r.creditNoteNo = await nextNumber('creditnote', 'CN', session);

    // Exchange: make the new bill. The returned value is paid as "exchange"; the customer pays any extra,
    // or the shop pays back what is left over.
    if (r.settlement === 'exchange') {
      const orig = await Invoice.findById(r.invoice).session(session).lean();
      const credit = r2(r.total);
      let used = 0;
      const inv = await createInvoiceTx(session, {
        req, codes: r.exchange.barcodes,
        placeOfSupply: orig?.interState ? orig.placeOfSupply : undefined,
        customerId: orig?.customerId, customer: orig?.customer,
        exchangeOf: { invoiceNo: r.invoiceNo, returnNo: r.returnNo },
        payments: (calc) => {
          used = r2(Math.min(credit, calc.grandTotal));
          const pays = [{ mode: 'exchange', amount: used, ref: r.returnNo }];
          const extra = r2(calc.grandTotal - used);
          if (extra > 0) pays.push({ mode: r.exchange.payMode, amount: extra });
          return pays.filter((p) => p.amount > 0);
        },
      });
      const refundBack = r2(credit - used);
      if (refundBack > limit && !bigOk) throw new HttpError(403, `Paying back more than ₹${limit} needs the owner`);
      r.exchange.invoice = inv._id;
      r.exchange.invoiceNo = inv.invoiceNo;
      r.exchange.newTotal = inv.grandTotal;
      r.exchange.extraPaid = r2(inv.grandTotal - used);
      r.exchange.refundBack = refundBack;
    }
    r.status = 'completed';
    r.decidedBy = req.user._id;
    r.decidedAt = new Date();
    await r.save({ session });
    return r;
  });
  res.json(out);
});

router.post('/:id/reject', need('returns.approve'), async (req, res) => {
  const r = await Return.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { status: 'rejected', decidedBy: req.user._id, decidedAt: new Date() }, { new: true }).lean();
  r ? res.json(r) : res.status(404).json({ message: 'No pending return found' });
});

export default router;
