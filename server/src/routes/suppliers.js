import { Router } from 'express';
import mongoose from 'mongoose';
import Supplier from '../models/Supplier.js';
import Purchase from '../models/Purchase.js';
import { protect, need, needAny } from '../middleware/auth.js';
import { HttpError } from '../utils/errors.js';
import { audit, diff } from '../utils/audit.js';

const router = Router();
router.use(protect);

const cleanPhone = (value) => String(value || '').replace(/\D/g, '');
const objectId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Supplier not found');
  return id;
};

router.get('/', needAny('purchases.draft', 'purchases.read'), async (_req, res) => {
  res.json(await Supplier.find().sort({ name: 1 }).lean());
});

router.get('/:id', needAny('purchases.draft', 'purchases.read'), async (req, res) => {
  const supplier = await Supplier.findById(objectId(req.params.id)).lean();
  if (!supplier) throw new HttpError(404, 'Supplier not found');

  const [recentPurchases, purchaseSummary] = await Promise.all([
    Purchase.find({ supplier: supplier._id }).sort({ purchaseDate: -1, createdAt: -1 }).limit(50)
      .select('purchaseNo invoiceNo purchaseDate status totalCost lines.quantity').lean(),
    Purchase.find({ supplier: supplier._id }).select('status totalCost').lean(),
  ]);
  const confirmedPurchases = purchaseSummary.filter((p) => p.status === 'confirmed');
  res.json({
    supplier,
    purchases: recentPurchases,
    purchaseCount: purchaseSummary.length,
    confirmedPurchaseCount: confirmedPurchases.length,
    confirmedPurchaseTotal: confirmedPurchases.reduce((sum, p) => sum + (Number(p.totalCost) || 0), 0),
  });
});

router.post('/', need('purchases.draft'), async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const phone = cleanPhone(req.body.phone);
    const gstin = String(req.body.gstin || '').trim().toUpperCase();
    const address = String(req.body.address || '').trim();

    if (!name) throw new HttpError(400, 'Enter the supplier name');
    if (!/^\d{10}$/.test(phone)) throw new HttpError(400, 'Contact number must be 10 digits');
    if (!address) throw new HttpError(400, 'Enter the supplier address');

    const dup = await Supplier.findOne({ phone }).lean();
    if (dup) throw new HttpError(409, `A supplier with this number already exists: ${dup.name}`);

    const body = { name, phone, address };
    if (gstin) body.gstin = gstin;
    const supplier = await Supplier.create(body);
    audit(req, 'supplier.create', 'Supplier', String(supplier._id), { name: supplier.name });
    res.status(201).json(supplier);
  } catch (e) { next(e); }
});

router.patch('/:id', need('purchases.draft'), async (req, res, next) => {
  try {
    const id = objectId(req.params.id);
    const before = await Supplier.findById(id).lean();
    if (!before) throw new HttpError(404, 'Supplier not found');

    const patch = {};
    const $set = {};
    const $unset = {};
    if (req.body.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) throw new HttpError(400, 'Enter the supplier name');
      patch.name = name; $set.name = name;
    }
    if (req.body.phone !== undefined) {
      const phone = cleanPhone(req.body.phone);
      if (phone && !/^\d{10}$/.test(phone)) throw new HttpError(400, 'Contact number must be 10 digits');
      if (phone) {
        const dup = await Supplier.findOne({ phone, _id: { $ne: before._id } }).lean();
        if (dup) throw new HttpError(409, `A supplier with this number already exists: ${dup.name}`);
        patch.phone = phone; $set.phone = phone;
      } else {
        patch.phone = '';
        $unset.phone = '';
      }
    }
    for (const field of ['gstin', 'address']) {
      if (req.body[field] === undefined) continue;
      const value = String(req.body[field] || '').trim();
      const normalized = field === 'gstin' ? value.toUpperCase() : value;
      patch[field] = normalized;
      if (normalized) $set[field] = normalized;
      else $unset[field] = '';
    }

    const update = {};
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;
    if (!Object.keys(update).length) return res.json(before);

    const supplier = await Supplier.findOneAndUpdate({ _id: before._id }, update, { new: true, runValidators: true }).lean();
    const changes = diff(before, patch, Object.keys(patch));
    if (Object.keys(changes).length) audit(req, 'supplier.edit', 'Supplier', String(supplier._id), { changes });
    res.json(supplier);
  } catch (e) { next(e); }
});

router.delete('/:id', need('purchases.draft'), async (req, res) => {
  const supplier = await Supplier.findById(objectId(req.params.id)).lean();
  if (!supplier) throw new HttpError(404, 'Supplier not found');

  const hasPurchases = await Purchase.exists({ supplier: supplier._id });
  if (hasPurchases) throw new HttpError(409, 'This supplier has purchase records, so it cannot be deleted. Purchase history is preserved.');

  await Supplier.findByIdAndDelete(supplier._id);
  audit(req, 'supplier.delete', 'Supplier', String(supplier._id), { name: supplier.name });
  res.json({ ok: true });
});

export default router;
