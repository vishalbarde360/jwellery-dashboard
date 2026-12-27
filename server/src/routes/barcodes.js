import { Router } from 'express';
import mongoose from 'mongoose';
import Item from '../models/Item.js';
import Counter from '../models/Counter.js';
import Setting from '../models/Setting.js';
import { protect, needAny } from '../middleware/auth.js';
import { HttpError } from '../utils/errors.js';

const router = Router();
router.use(protect);
const MAX_BARCODE_BATCH = 1000;

// Only an explicit confirmation after printing updates these records.
router.post('/printed', needAny('tags.print', 'products.write'), async (req, res) => {
  const ids = req.body.itemIds;
  const token = req.body.token;
  if (typeof token !== 'string' || !/^[a-zA-Z0-9-]{8,100}$/.test(token)) throw new HttpError(400, 'A valid print confirmation token is required');
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BARCODE_BATCH || ids.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
    throw new HttpError(400, `Provide 1 to ${MAX_BARCODE_BATCH} valid item IDs`);
  }
  const uniqueIds = [...new Set(ids)].sort();
  const filter = { _id: { $in: uniqueIds } };
  if (await Item.countDocuments(filter) !== uniqueIds.length) throw new HttpError(404, 'One or more labels could not be found');
  const printedAt = new Date();
  const tokens = { $ifNull: ['$labelPrintTokens', []] };
  const seen = { $in: [token, tokens] };
  // Each document update is atomic. The token makes retries safe even if a batch
  // was only partially updated before the connection failed.
  const result = await Item.updateMany(filter, [{ $set: {
    labelPrintCount: { $cond: [seen, { $ifNull: ['$labelPrintCount', 0] }, { $add: [{ $ifNull: ['$labelPrintCount', 0] }, 1] }] },
    labelLastPrintedAt: { $cond: [seen, '$labelLastPrintedAt', printedAt] },
    labelPrintTokens: { $cond: [seen, tokens, { $concatArrays: [tokens, [token]] }] },
  } }]);
  if (result.matchedCount !== uniqueIds.length) throw new HttpError(409, 'Some labels could not be updated; retry the confirmation');
  res.json({ count: uniqueIds.length, printedAt });
});

// Generate unique barcodes. Numbers come from a running counter and are double-checked against existing pieces.
router.post('/generate', needAny('stock.receive', 'products.write', 'tags.print'), async (req, res) => {
  const count = Number(req.body.count) || 1;
  if (!Number.isInteger(count) || count < 1 || count > MAX_BARCODE_BATCH) throw new HttpError(400, `Ask for 1 to ${MAX_BARCODE_BATCH} barcodes`);
  const prefix = (await Setting.findOne().lean())?.barcodePrefix || 'WN';
  const out = [];
  while (out.length < count) {
    const need = count - out.length;
    const c = await Counter.findOneAndUpdate({ key: 'barcode' }, { $inc: { seq: need } }, { new: true, upsert: true });
    const cand = Array.from({ length: need }, (_, i) => `${prefix}${String(c.seq - need + 1 + i).padStart(6, '0')}`);
    const taken = new Set((await Item.find({ barcode: { $in: cand } }).select('barcode').lean()).map((x) => x.barcode));
    out.push(...cand.filter((x) => !taken.has(x)));
  }
  res.json({ barcodes: out });
});

export default router;
