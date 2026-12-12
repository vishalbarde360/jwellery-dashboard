import { Router } from 'express';
import Item from '../models/Item.js';
import Invoice from '../models/Invoice.js';
import Customer from '../models/Customer.js';
import Setting from '../models/Setting.js';
import StockMovement from '../models/StockMovement.js';
import Return from '../models/Return.js';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { protect, need, needAny } from '../middleware/auth.js';
import { idempotent } from '../middleware/idempotent.js';
import { can } from '../config/permissions.js';
import { parseCodes, parseDiscount, parseOverrides, parsePlaceOfSupply, quote } from '../utils/billing.js';
import { nextNumber } from '../utils/counter.js';
import { runInTransaction } from '../utils/tx.js';
import { HttpError } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { dayRange, isDateStr } from '../utils/dates.js';
import { escapeRegex } from '../utils/text.js';
import { isArtificialItem } from '../utils/pricing.js';

const router = Router();
router.use(protect);
const MODES = ['cash', 'card', 'upi', 'bank'];
const MAKING_TYPES = ['percent', 'per_gram', 'fixed'];
const HUID_RE = /^[A-Z0-9]{6}$/;
const invoiceGstPercent = (calc, settings) => {
  if (calc.lines.length > 0 && calc.lines.every(({ item }) => isArtificialItem(item))) {
    return calc.lines.find(({ price }) => price.gst > 0)?.price.gstPercent ?? 0;
  }
  return settings.gstPercent ?? 3;
};
const parseIncludeArtificialGst = (value) => {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new HttpError(400, 'includeArtificialGst must be true or false');
  return value;
};

// A bill with cash above this amount needs the customer's PAN. Confirm the exact limit with your CA.
const CASH_PAN_LIMIT = 200000;

// Adds the customer's public bill link (used for the WhatsApp message) to an invoice response.
// Old invoices without a token simply get no link.
const withPublicUrl = (inv) => {
  const o = inv && typeof inv.toObject === 'function' ? inv.toObject() : inv;
  const base = (process.env.PUBLIC_APP_URL || '').replace(/\/$/, '');
  return { ...o, publicUrl: o?.publicToken && base ? `${base}/bill/${o.publicToken}` : undefined };
};

async function withCustomerAddress(inv) {
  const out = inv && typeof inv.toObject === 'function' ? inv.toObject() : inv;
  if (!out || out.customer?.address || (!out.customerId && !out.customer?.phone)) return out;
  const lookup = out.customerId ? Customer.findById(out.customerId) : Customer.findOne({ phone: out.customer.phone });
  const customer = await lookup.select('address').lean();
  if (customer?.address) out.customer = { ...(out.customer || {}), address: customer.address };
  return out;
}

function parsePayments(payments) {
  const pays = (Array.isArray(payments) ? payments : []).map((p) => ({ mode: p.mode, amount: Number(p.amount), ref: p.ref }));
  if (!pays.length || pays.some((p) => !MODES.includes(p.mode) || !(p.amount > 0))) {
    throw new HttpError(400, 'Add at least one payment (cash, UPI, card or bank transfer) with an amount');
  }
  return pays;
}

// Hallmark HUIDs typed at billing: [{ barcode, huid }] -> { barcode: 'AB12CD' }. Optional; empty ones are skipped.
function parseHuids(raw, codes) {
  const map = {};
  if (raw === undefined || raw === null) return map;
  if (!Array.isArray(raw)) throw new HttpError(400, 'huids must be a list');
  const used = new Set();
  for (const h of raw) {
    const barcode = String(h?.barcode || '').trim();
    const huid = String(h?.huid || '').trim().toUpperCase();
    if (!huid) continue;
    if (!codes.includes(barcode)) throw new HttpError(400, `HUID given for ${barcode}, which is not on this bill`);
    if (!HUID_RE.test(huid)) throw new HttpError(400, `HUID for ${barcode} must be 6 letters or digits`);
    if (used.has(huid)) throw new HttpError(400, `HUID ${huid} is used for two pieces on this bill`);
    used.add(huid);
    map[barcode] = huid;
  }
  return map;
}

// Changes a manager makes to one bill line (name, weights, stone, making). Every change needs a reason.
function parseLineEdits(raw, codes, role) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, 'lineEdits must be a list');
  if (!raw.length) return [];
  if (!can(role, 'price.override')) throw new HttpError(403, 'You are not allowed to change a bill line');
  const seen = new Set();
  return raw.map((e) => {
    const barcode = String(e?.barcode || '').trim();
    if (!codes.includes(barcode)) throw new HttpError(400, `Edit given for ${barcode}, which is not on this bill`);
    if (seen.has(barcode)) throw new HttpError(400, `${barcode} has two edits`);
    seen.add(barcode);
    const out = { barcode, reason: String(e.reason || '').trim() };
    if (!out.reason) throw new HttpError(400, `Give a reason for changing ${barcode}`);
    for (const k of ['netWeight', 'stoneWeight', 'stoneValue', 'makingValue']) {
      if (e[k] === undefined || e[k] === null || e[k] === '') continue;
      const n = Number(e[k]);
      if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `${k} for ${barcode} must be a number, 0 or more`);
      out[k] = n;
    }
    if (out.netWeight !== undefined && !(out.netWeight > 0)) throw new HttpError(400, `Net weight for ${barcode} must be more than 0`);
    if (e.name !== undefined && e.name !== null) {
      const name = String(e.name).trim();
      if (!name) throw new HttpError(400, `Name for ${barcode} cannot be empty`);
      if (name.length > 120) throw new HttpError(400, `Name for ${barcode} is too long`);
      out.name = name;
    }
    if (e.purity !== undefined && e.purity !== null && e.purity !== '') {
      const purity = String(e.purity).trim().toUpperCase();
      if (!/^[A-Z0-9.]{1,10}$/.test(purity)) throw new HttpError(400, `Purity for ${barcode} is not valid`);
      out.purity = purity;
    }
    if (e.makingType !== undefined && e.makingType !== null && e.makingType !== '') {
      if (!MAKING_TYPES.includes(e.makingType)) throw new HttpError(400, `Unknown making type for ${barcode}`);
      out.makingType = e.makingType;
    }
    return out;
  });
}

// Show the price before anything is saved. Writes nothing.
router.post('/preview', need('billing.create'), async (req, res) => {
  const codes = parseCodes(req.body.barcodes);
  const discount = parseDiscount(req.body.discount);
  const overrides = parseOverrides(req.body.overrides, codes);
  const lineEdits = parseLineEdits(req.body.lineEdits, codes, req.user.role);
  const placeOfSupply = parsePlaceOfSupply(req.body.placeOfSupply);
  const includeArtificialGst = parseIncludeArtificialGst(req.body.includeArtificialGst);
  const { calc, settings, interState } = await quote({ codes, discount, overrides, lineEdits, role: req.user.role, placeOfSupply, includeArtificialGst });
  res.json({
    subtotal: calc.subtotal, discount, gstPercent: invoiceGstPercent(calc, settings), taxable: calc.taxable, gst: calc.gst,
    cgst: calc.cgst, sgst: calc.sgst, igst: calc.igst, interState, grandTotal: calc.grandTotal,
    lines: calc.lines.map((l) => ({
      barcode: l.item.barcode, name: l.item.name, metal: l.item.metal, purity: l.item.purity,
      grossWeight: l.item.grossWeight, netWeight: l.item.netWeight, ratePerGram: l.rate, price: l.price,
      edited: !!l.edits,
    })),
  });
});

// Artificial Design pieces: metal "artificial", or an SKU from the Artificial Design collection (ART-...).
const isArtificial = isArtificialItem;

// Saves one bill inside a transaction: checks payments, marks the pieces sold, writes the invoice and stock movements.
// Used by billing AND by an approved exchange. `payments` can be a list, or a function (calc) => list when the total is
// only known after pricing.
export async function createInvoiceTx(session, { req, codes, discount = 0, overrides = {}, lineEdits = [], huids = {}, payments, placeOfSupply, customerId: customerIdIn, customer: customerIn, idempotencyKey, exchangeOf, remark, includeArtificialGst = false }) {
  const { ordered, calc, settings, interState, shopState } = await quote({ codes, discount, overrides, lineEdits, role: req.user.role, session, placeOfSupply, includeArtificialGst });

  const pays = typeof payments === 'function' ? payments(calc) : payments;
  const paid = pays.reduce((t, p) => t + p.amount, 0);
  if (Math.abs(paid - calc.grandTotal) > 0.005) {
    throw new HttpError(400, `Payments (₹${paid}) must add up to the bill total (₹${calc.grandTotal})`);
  }

  let customerId;
  let customer = { name: customerIn?.name, phone: customerIn?.phone, address: customerIn?.address, dob: customerIn?.dob, pan: customerIn?.pan, gstin: customerIn?.gstin };
  if (customerIdIn) {
    const c = await Customer.findById(customerIdIn).session(session).lean();
    if (!c) throw new HttpError(400, 'Customer not found');
    customerId = c._id;
    // Copy of the customer's details at the time of sale, so later edits never change an old bill.
    customer = { name: c.name, phone: c.phone, address: c.address, dob: c.dob, pan: c.pan, gstin: c.gstin };
  }

  // Large cash sales need the customer's PAN (checked on the server, the screen cannot skip it).
  const cashPaid = pays.filter((p) => p.mode === 'cash').reduce((t, p) => t + p.amount, 0);
  if (cashPaid > CASH_PAN_LIMIT && !customer.pan) {
    throw new HttpError(400, `PAN is required for cash payments above ₹${CASH_PAN_LIMIT.toLocaleString('en-IN')}. Add the customer with their PAN, or take part of the amount by UPI, card or bank transfer.`);
  }

  for (const it of ordered) {
    const ok = await Item.findOneAndUpdate({ _id: it._id, status: 'available' }, { status: 'sold' }, { session });
    if (!ok) throw new HttpError(409, `${it.barcode} was just sold at another counter`);
  }

  const invoiceNo = await nextNumber('invoice', settings.invoicePrefix || 'INV', session);
  const [inv] = await Invoice.create(
    [{
      invoiceNo, idempotencyKey, branch: req.user.branch, exchangeOf, customerId, customer, remark: remark || undefined,
      shop: { name: settings.shopName, gstin: settings.gstin, licenseNo: settings.licenseNo, address: settings.address, phone: settings.phone, stateCode: shopState },
      placeOfSupply: placeOfSupply || shopState, interState,
      lines: calc.lines.map(({ item, rate, price, edits }) => ({
        item: item._id, barcode: item.barcode, name: item.name, metal: item.metal, purity: item.purity,
        ...(isArtificial(item) ? { artificial: true, hsn: '7117' } : { hsn: item.hsn || '7113' }),
        huid: huids[item.barcode] || undefined,
        grossWeight: item.grossWeight, netWeight: item.netWeight, ratePerGram: rate, breakup: price, total: price.total,
        charges: { priceMethod: item.priceMethod || 'weight', wastagePercent: item.wastagePercent, makingType: item.makingType, makingValue: item.makingValue, stoneValue: item.stoneValue, fixedPrice: item.fixedPrice, gstPercent: price.gstPercent ?? (isArtificial(item) ? 0 : (settings.gstPercent ?? 3)), roundTo: settings.roundTo ?? 1 },
        edits: edits || undefined, // what a manager changed on this line, with the reason (set by the pricing step)
      })),
      subtotal: calc.subtotal, discount, gstPercent: invoiceGstPercent(calc, settings), taxable: calc.taxable, gst: calc.gst, cgst: calc.cgst, sgst: calc.sgst, igst: calc.igst, grandTotal: calc.grandTotal,
      amountPaid: paid, payments: pays, status: 'paid', createdBy: req.user._id,
    }],
    { session }
  );
  await StockMovement.insertMany(
    ordered.map((it) => ({ tenant: req.user.tenant, item: it._id, type: 'sale', toStatus: 'sold', ref: invoiceNo, by: req.user._id })),
    { session }
  );
  return inv;
}

// SAVE TOGETHER: invoice, payments, stock status and stock movements are saved in ONE transaction, or none are.
router.post('/', need('billing.create'), idempotent, async (req, res, next) => {
  try {
    const codes = parseCodes(req.body.barcodes);
    const discount = parseDiscount(req.body.discount);
    const overrides = parseOverrides(req.body.overrides, codes);
    const lineEdits = parseLineEdits(req.body.lineEdits, codes, req.user.role);
    const huids = parseHuids(req.body.huids, codes);
    const pays = parsePayments(req.body.payments);
    const placeOfSupply = parsePlaceOfSupply(req.body.placeOfSupply);
    const includeArtificialGst = parseIncludeArtificialGst(req.body.includeArtificialGst);

    const invoice = await runInTransaction((session) => createInvoiceTx(session, {
      req, codes, discount, overrides, lineEdits, huids, payments: pays, placeOfSupply,
      customerId: req.body.customerId, customer: { name: req.body.customer?.name, phone: req.body.customer?.phone }, idempotencyKey: req.idempotencyKey,
      remark: String(req.body.remark || '').trim().slice(0, 300), includeArtificialGst,
    }));

    // Every price change and every line edit is logged with the original value and the reason.
    for (const l of invoice.lines) {
      if (l.breakup?.overridden) {
        audit(req, 'price.override', 'Invoice', invoice.invoiceNo, { barcode: l.barcode, from: l.breakup.originalSubtotal, to: l.breakup.subtotal, reason: l.breakup.overrideReason });
      }
      if (l.edits) {
        audit(req, 'line.edit', 'Invoice', invoice.invoiceNo, { barcode: l.barcode, edits: l.edits });
      }
    }
    res.status(201).json(withPublicUrl(await withCustomerAddress(invoice)));
  } catch (e) {
    if (e.code === 11000 && String(e.message).includes('idempotencyKey')) {
      const existing = await Invoice.findOne({ idempotencyKey: req.idempotencyKey }).lean();
      if (existing) return res.status(200).json(withPublicUrl(await withCustomerAddress(existing)));
    }
    next(e);
  }
});

// Search: bill number, customer name or phone, and a date range (in the shop's time zone).
router.get('/', needAny('billing.create', 'sales.read'), async (req, res) => {
  const { q, from, to, mode } = req.query;
  const filter = can(req.user.role, 'sales.read') ? {} : { createdBy: req.user._id };
  if (q) {
    const r = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ invoiceNo: r }, { 'customer.name': r }, { 'customer.phone': r }];
  }
  if (mode) { if (!MODES.includes(mode)) throw new HttpError(400, 'Unknown payment mode'); filter['payments.mode'] = mode; }
  if ((from && !isDateStr(from)) || (to && !isDateStr(to))) throw new HttpError(400, 'Dates must look like 2026-11-02');
  if (from || to) {
    const tz = (await Setting.findOne().lean())?.timezone;
    filter.createdAt = dayRange(from, to, tz);
  }
  res.json(await Invoice.find(filter).sort({ createdAt: -1 }).limit(100).lean());
});

router.get('/by-no/:no', needAny('returns.create', 'sales.read'), async (req, res) => {
  const inv = await withCustomerAddress(await Invoice.findOne({ invoiceNo: req.params.no.toUpperCase() }).lean());
  inv ? res.json(inv) : res.status(404).json({ message: 'No bill with that number' });
});

const mayView = (req, inv) => inv && (can(req.user.role, 'sales.read') || String(inv.createdBy) === String(req.user._id));

router.get('/:id', needAny('billing.create', 'sales.read'), async (req, res) => {
  const inv = await withCustomerAddress(await Invoice.findById(req.params.id).lean());
  mayView(req, inv) ? res.json(inv) : res.status(404).json({ message: 'Invoice not found' });
});

// Everything behind one bill: price breakup, who made it, price changes with reasons, returns, stock movements.
router.get('/:id/detail', needAny('billing.create', 'sales.read'), async (req, res) => {
  const inv = await withCustomerAddress(await Invoice.findById(req.params.id).lean());
  if (!mayView(req, inv)) return res.status(404).json({ message: 'Invoice not found' });
  const wide = can(req.user.role, 'sales.read');
  const [returns, createdBy, overrides, movements] = await Promise.all([
    Return.find({ invoiceNo: inv.invoiceNo }).sort({ createdAt: 1 }).lean(),
    User.findById(inv.createdBy).select('name role').lean(),
    wide ? AuditLog.find({ action: { $in: ['price.override', 'line.edit'] }, entityId: inv.invoiceNo }).populate('user', 'name').lean() : [],
    wide ? StockMovement.find({ ref: inv.invoiceNo }).populate('item', 'barcode name').lean() : [],
  ]);
  res.json({ invoice: inv, returns, createdBy, overrides, movements });
});

// CANCEL A BILL (owner only). The bill is not erased: GST needs every number kept. It is marked "void",
// drops out of sales, reports and the customer's link, and its pieces go back into stock.
router.post('/:id/void', need('invoices.void'), async (req, res) => {
  const reason = String(req.body.reason || '').trim();
  if (reason.length < 3) throw new HttpError(400, 'Write why the bill is being cancelled');

  const inv = await runInTransaction(async (session) => {
    const bill = await Invoice.findById(req.params.id).session(session);
    if (!bill) throw new HttpError(404, 'Invoice not found');
    if (bill.status !== 'paid') throw new HttpError(409, 'This bill is already cancelled');
    if (bill.exchangeOf?.invoiceNo) throw new HttpError(409, `This bill was made by exchange against ${bill.exchangeOf.invoiceNo}. It cannot be cancelled.`);
    const ret = await Return.findOne({ invoiceNo: bill.invoiceNo, status: { $ne: 'rejected' } }).session(session).lean();
    if (ret) throw new HttpError(409, `This bill has a return or exchange (${ret.returnNo}). It cannot be cancelled.`);

    const codes = bill.lines.map((l) => l.barcode);
    const items = await Item.find({ barcode: { $in: codes } }).session(session);
    for (const c of codes) {
      const it = items.find((x) => x.barcode === c);
      if (!it) throw new HttpError(409, `Piece ${c} was not found in stock records`);
      if (!['sold', 'removed'].includes(it.status)) throw new HttpError(409, `Piece ${c} is no longer "sold" (now ${it.status}). The bill cannot be cancelled.`);
    }
    for (const it of items) { it.status = 'available'; await it.save({ session }); }
    await StockMovement.insertMany(items.map((it) => ({
      item: it._id, type: 'adjustment', toStatus: 'available', ref: bill.invoiceNo, by: req.user._id, note: `Bill ${bill.invoiceNo} cancelled: ${reason}`,
    })), { session });

    bill.status = 'void';
    bill.voidReason = reason;
    bill.voidedAt = new Date();
    bill.voidedBy = req.user._id;
    await bill.save({ session });
    return bill;
  });
  audit(req, 'invoice.void', 'Invoice', inv.invoiceNo, { reason, total: inv.grandTotal, pieces: inv.lines.map((l) => l.barcode) });
  res.json(inv);
});

// DELETE A BILL (owner only, on request). The bill is removed for good. Its pieces go back into stock (if it was
// not already cancelled). A full copy of the bill is kept in the audit log, and its number is never given out again.
// Note for GST: a missing bill number can be questioned in an audit. Cancelling ("void") keeps the record instead.
router.delete('/:id', need('invoices.delete'), async (req, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new HttpError(400, 'Write why the bill is being deleted');

  const removed = await runInTransaction(async (session) => {
    const bill = await Invoice.findById(req.params.id).session(session);
    if (!bill) throw new HttpError(404, 'Invoice not found');
    if (bill.exchangeOf?.invoiceNo) throw new HttpError(409, `This bill was made by exchange against ${bill.exchangeOf.invoiceNo}. It cannot be deleted.`);
    const ret = await Return.findOne({ invoiceNo: bill.invoiceNo, status: { $ne: 'rejected' } }).session(session).lean();
    if (ret) throw new HttpError(409, `This bill has a return or exchange (${ret.returnNo}). It cannot be deleted.`);

    // A paid bill still holds its pieces as "sold": put them back in stock first.
    if (bill.status === 'paid') {
      const codes = bill.lines.map((l) => l.barcode);
      const items = await Item.find({ barcode: { $in: codes } }).session(session);
      for (const c of codes) {
        const it = items.find((x) => x.barcode === c);
        if (it && !['sold', 'removed'].includes(it.status)) throw new HttpError(409, `Piece ${c} is no longer "sold" (now ${it.status}). The bill cannot be deleted.`);
      }
      for (const it of items) { it.status = 'available'; await it.save({ session }); }
      if (items.length) {
        await StockMovement.insertMany(items.map((it) => ({
          item: it._id, type: 'adjustment', toStatus: 'available', ref: bill.invoiceNo, by: req.user._id, note: `Bill ${bill.invoiceNo} deleted: ${reason}`,
        })), { session });
      }
    }
    const copy = bill.toObject();
    await Invoice.deleteOne({ _id: bill._id }).session(session);
    return copy;
  });
  audit(req, 'invoice.delete', 'Invoice', removed.invoiceNo, {
    reason, total: removed.grandTotal, status: removed.status, customer: removed.customer?.name, phone: removed.customer?.phone,
    createdAt: removed.createdAt, pieces: removed.lines.map((l) => ({ barcode: l.barcode, name: l.name, total: l.total })),
    payments: removed.payments,
  });
  res.json({ ok: true, invoiceNo: removed.invoiceNo });
});

// Reprinting changes nothing. It only leaves a line in the audit log.
router.post('/:id/reprint', needAny('billing.create', 'sales.read'), async (req, res) => {
  const inv = await Invoice.findById(req.params.id).lean();
  mayView(req, inv) ? res.json(inv) : res.status(404).json({ message: 'Invoice not found' });
});

export default router;
