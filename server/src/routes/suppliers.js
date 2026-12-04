import { Router } from 'express';
import Supplier from '../models/Supplier.js';
import { protect, need, needAny } from '../middleware/auth.js';
import { HttpError } from '../utils/errors.js';

const router = Router();
router.use(protect);

router.get('/', needAny('purchases.draft', 'purchases.read'), async (_req, res) => res.json(await Supplier.find().sort({ name: 1 }).lean()));

router.post('/', need('purchases.draft'), async (req, res) => {
  const name = String(req.body.name || '').trim();
  const phone = String(req.body.phone || '').replace(/\D/g, '');
  const gstin = String(req.body.gstin || '').trim().toUpperCase();
  const address = String(req.body.address || '').trim();

  if (!name) throw new HttpError(400, 'Enter the supplier name');
  if (!/^\d{10}$/.test(phone)) throw new HttpError(400, 'Contact number must be 10 digits');
  if (!address) throw new HttpError(400, 'Enter the supplier address');

  // The same number must not be saved twice.
  const dup = await Supplier.findOne({ phone }).lean();
  if (dup) throw new HttpError(409, `A supplier with this number already exists: ${dup.name}`);

  const body = { name, phone };
  if (gstin) body.gstin = gstin;
  if (address) body.address = address;
  res.status(201).json(await Supplier.create(body));
});

export default router;
