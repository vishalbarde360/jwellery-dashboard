import { Router } from 'express';
import Customer from '../models/Customer.js';
import Invoice from '../models/Invoice.js';
import { protect, need } from '../middleware/auth.js';
import { HttpError } from '../utils/errors.js';
import { audit, diff } from '../utils/audit.js';
import { escapeRegex } from '../utils/text.js';

const router = Router();
router.use(protect);

const PHONE = /^\+?\d{10,15}$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const cleanPhone = (p) => String(p || '').replace(/[\s-]/g, '');

// Cleans and validates one optional field. Returns '' when the field is empty (meaning: not set / clear it).
const optional = (field, value) => {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (field === 'pan') {
    const pan = v.toUpperCase();
    if (!PAN.test(pan)) throw new HttpError(400, 'PAN is not valid. Format: ABCDE1234F');
    return pan;
  }
  if (field === 'gstin') {
    const g = v.toUpperCase();
    if (!GSTIN.test(g)) throw new HttpError(400, 'GST number is not valid. It must be 15 characters.');
    return g;
  }
  if (field === 'dob') {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Date of birth is not valid');
    if (d > new Date()) throw new HttpError(400, 'Date of birth cannot be in the future');
    return d;
  }
  return v; // address, note
};

const OPTIONAL = ['address', 'pan', 'gstin', 'dob', 'note'];
const MASK_IN_AUDIT = ['pan', 'dob']; // sensitive: the audit log records that they changed, not their values

router.get('/', need('customers.read'), async (req, res) => {
  const filter = {};
  if (req.query.q) {
    const r = new RegExp(escapeRegex(req.query.q), 'i');
    filter.$or = [{ name: r }, { phone: r }, { pan: r }, { gstin: r }];
  }
  res.json(await Customer.find(filter).sort({ createdAt: -1, name: 1 }).limit(50).lean());
});

router.post('/', need('customers.write'), async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const phone = cleanPhone(req.body.phone);
    if (!name) throw new HttpError(400, 'Customer name is required');
    if (!PHONE.test(phone)) throw new HttpError(400, 'Enter a phone number of 10 to 15 digits');

    const doc = { name, phone };
    for (const f of OPTIONAL) {
      const v = optional(f, req.body[f]);
      if (v !== '') doc[f] = v; // empty fields are not stored at all
    }
    res.status(201).json(await Customer.create(doc));
  } catch (e) {
    if (e.code === 11000) {
      const existing = await Customer.findOne({ phone: cleanPhone(req.body.phone) }).lean();
      return res.status(409).json({ message: 'A customer with this phone already exists', customer: existing });
    }
    next(e);
  }
});

// Profile + purchase history
router.get('/:id', need('customers.read'), async (req, res) => {
  const customer = await Customer.findById(req.params.id).lean();
  if (!customer) throw new HttpError(404, 'Customer not found');
  const invoices = await Invoice.find({ customerId: customer._id }).sort({ createdAt: -1 }).limit(50)
    .select('invoiceNo createdAt grandTotal status lines.name lines.barcode').lean();
  res.json({ customer, invoices, totalSpent: invoices.filter((i) => i.status === 'paid').reduce((t, i) => t + i.grandTotal, 0) });
});

router.patch('/:id', need('customers.write'), async (req, res, next) => {
  try {
    const before = await Customer.findById(req.params.id).lean();
    if (!before) throw new HttpError(404, 'Customer not found');

    const patch = {};   // new values, used for the audit diff ('' = cleared)
    const $set = {};
    const $unset = {};

    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name) throw new HttpError(400, 'Customer name is required');
      patch.name = name; $set.name = name;
    }
    if (req.body.phone !== undefined) {
      const phone = cleanPhone(req.body.phone);
      if (!PHONE.test(phone)) throw new HttpError(400, 'Enter a phone number of 10 to 15 digits');
      patch.phone = phone; $set.phone = phone;
    }
    for (const f of OPTIONAL) {
      if (req.body[f] === undefined) continue;
      const v = optional(f, req.body[f]);
      patch[f] = v;
      if (v === '') $unset[f] = ''; else $set[f] = v;
    }

    const update = {};
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;
    if (!Object.keys(update).length) return res.json(before);

    const c = await Customer.findOneAndUpdate({ _id: req.params.id }, update, { new: true, runValidators: true }).lean();
    const changes = diff(before, patch, Object.keys(patch));
    for (const k of MASK_IN_AUDIT) if (changes[k]) changes[k] = { changed: true }; // log that it changed, not the value
    if (Object.keys(changes).length) audit(req, 'customer.edit', 'Customer', String(c._id), { changes });
    res.json(c);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'Another customer already has this phone' });
    next(e);
  }
});

// Delete a customer. Customers with bills are protected so invoice records never lose their customer.
router.delete('/:id', need('customers.write'), async (req, res) => {
  const customer = await Customer.findById(req.params.id).lean();
  if (!customer) throw new HttpError(404, 'Customer not found');

  const hasBills = await Invoice.exists({ customerId: customer._id });
  if (hasBills) throw new HttpError(409, 'This customer has bills, so it cannot be deleted.');

  await Customer.findByIdAndDelete(customer._id);
  audit(req, 'customer.delete', 'Customer', String(customer._id), { name: customer.name });
  res.json({ ok: true });
});

export default router;
