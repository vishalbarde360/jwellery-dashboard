import { Router } from 'express';
import Item from '../models/Item.js';
import Product from '../models/Product.js';
import Supplier from '../models/Supplier.js';
import Purchase from '../models/Purchase.js';
import StockMovement from '../models/StockMovement.js';
import { protect, need, needAny } from '../middleware/auth.js';
import { nextNumber } from '../utils/counter.js';
import { runInTransaction } from '../utils/tx.js';
import { HttpError } from '../utils/errors.js';

const router = Router();
router.use(protect);

const METALS = ['gold', 'silver', 'artificial'];
const TYPES = ['fresh', 'old_gold', 'job_work'];
const MAX_QTY = 500;
const WEIGHT_TOLERANCE = 0.005; // net + stone must match the actual weight within 5 mg

// A Product created automatically the first time a new name is received.
// CHECK these against your Product model (required fields, allowed category values).
const NEW_PRODUCT = {
  category: 'Others',
  hsn: { gold: '7113', silver: '7113', artificial: '7117' },
  priceMethod: { gold: 'weight', silver: 'weight', artificial: 'fixed' }, // artificial is not priced by metal rate
  defaultWastagePercent: 0,
  defaultMakingType: 'fixed',
  defaultMakingValue: 0,
};

const num = (v, fallback) => (v === undefined || v === null || String(v).trim() === '' ? fallback : Number(v));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/', needAny('purchases.draft', 'purchases.read'), async (_req, res) => {
  res.json(await Purchase.find().sort({ createdAt: -1 }).limit(100).populate('supplier', 'name phone').lean());
});

// Steps 1-2: choose supplier, draft the purchase. A draft never adds stock.
router.post('/', need('purchases.draft'), async (req, res) => {
  const { supplierId, lines, note } = req.body;
  const invoiceNo = String(req.body.invoiceNo || '').trim();
  const purchaseType = req.body.purchaseType || 'fresh';
  const purchaseDate = req.body.purchaseDate ? new Date(req.body.purchaseDate) : new Date();

  const supplier = await Supplier.findById(supplierId).lean();
  if (!supplier) throw new HttpError(400, 'Choose a supplier first');
  if (!invoiceNo) throw new HttpError(400, 'Enter the invoice number');
  if (!TYPES.includes(purchaseType)) throw new HttpError(400, 'Choose a valid purchase type');
  if (Number.isNaN(purchaseDate.getTime())) throw new HttpError(400, 'Enter a valid date');
  if (purchaseDate.getTime() > Date.now() + 24 * 3600 * 1000) throw new HttpError(400, 'The purchase date cannot be in the future');
  if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'Add at least one piece to the purchase');

  // The same supplier invoice must not be entered twice.
  const dup = await Purchase.findOne({ supplier: supplier._id, invoiceNo, status: { $ne: 'cancelled' } }).lean();
  if (dup) throw new HttpError(409, `Invoice ${invoiceNo} is already entered for this supplier (${dup.purchaseNo})`);

  const built = lines.map((l, i) => {
    const at = `Piece ${i + 1}`;
    const metal = String(l.metal || '').toLowerCase();
    const name = String(l.name || '').trim();
    if (!METALS.includes(metal)) throw new HttpError(400, `${at}: choose gold, silver or artificial`);
    if (!name) throw new HttpError(400, `${at}: enter the product name`);
    const purity = metal === 'artificial' ? '' : String(l.purity || '').trim();
    if (metal !== 'artificial' && !purity) throw new HttpError(400, `${at}: choose the purity`);

    const gross = Number(l.grossWeight);
    const net = Number(l.netWeight);
    if (!(gross > 0)) throw new HttpError(400, `${at}: enter the actual weight`);
    if (!(net > 0)) throw new HttpError(400, `${at}: enter the net weight`);
    if (net > gross) throw new HttpError(400, `${at}: net weight cannot be more than the actual weight`);
    // Stone weight is what is left between actual and net. If it was typed, it must agree.
    const typedStone = num(l.stoneWeight, 0);
    const stone = Math.round((gross - net) * 1000) / 1000;
    if (typedStone > 0 && Math.abs(typedStone - stone) > WEIGHT_TOLERANCE) throw new HttpError(400, `${at}: net weight + stone weight must equal the actual weight`);

    const quantity = Number(l.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw new HttpError(400, `${at}: quantity must be a whole number from 1 to ${MAX_QTY}`);
    const costPrice = num(l.costPrice, 0);
    if (!(costPrice >= 0)) throw new HttpError(400, `${at}: enter the cost`);
    const sellingPrice = metal === 'artificial' ? Number(l.sellingPrice) : undefined;
    if (metal === 'artificial' && !(Number.isFinite(sellingPrice) && sellingPrice > 0)) throw new HttpError(400, `${at}: enter a selling price above 0`);

    return { metal, name, purity, grossWeight: gross, netWeight: net, stoneWeight: stone, costPrice, sellingPrice, quantity };
  });

  const purchaseNo = await nextNumber('purchase', 'PUR');
  res.status(201).json(await Purchase.create({
    purchaseNo, supplier: supplier._id, invoiceNo, purchaseDate, purchaseType, lines: built, note, status: 'draft',
    createdBy: req.user._id, // totalCost is worked out by the Purchase model
  }));
});

router.post('/:id/cancel', need('purchases.draft'), async (req, res) => {
  const p = await Purchase.findOneAndUpdate({ _id: req.params.id, status: 'draft' }, { status: 'cancelled' }, { new: true }).lean();
  p ? res.json(p) : res.status(409).json({ message: 'Only a draft can be cancelled' });
});

// Steps 3-5: goods arrive and are checked, then CONFIRM receipt. All pieces enter stock together, or none do.
// A line with quantity 3 needs 3 checked pieces, each with its own barcode.
router.post('/:id/confirm', need('stock.receive'), async (req, res, next) => {
  try {
    const pieces = req.body.pieces;
    const out = await runInTransaction(async (session) => {
      const p = await Purchase.findById(req.params.id).session(session);
      if (!p) throw new HttpError(404, 'Purchase not found');
      if (p.status !== 'draft') throw new HttpError(409, 'This purchase is already confirmed or cancelled');

      const qtyOf = (l) => Math.max(parseInt(l.quantity, 10) || 1, 1); // old drafts have no quantity: one piece
      const expected = p.lines.reduce((t, l) => t + qtyOf(l), 0);
      if (!Array.isArray(pieces) || pieces.length !== expected) throw new HttpError(400, `Enter the checked details for all ${expected} pieces`);

      const byLine = new Map();
      for (const x of pieces) {
        const k = String(x.lineId);
        if (!byLine.has(k)) byLine.set(k, []);
        byLine.get(k).push(x);
      }
      for (const k of byLine.keys()) if (!p.lines.some((l) => String(l._id) === k)) throw new HttpError(400, 'A piece does not belong to this purchase');

      const barcodes = pieces.map((x) => String(x.barcode || '').trim());
      if (barcodes.some((b) => !b) || new Set(barcodes).size !== barcodes.length) throw new HttpError(400, 'Every piece needs its own barcode');
      const taken = await Item.find({ barcode: { $in: barcodes } }).session(session).lean();
      if (taken.length) throw new HttpError(409, `Barcode already used: ${taken.map((t) => t.barcode).join(', ')}`);

      let total = 0;
      for (const line of p.lines) {
        const mine = byLine.get(String(line._id)) || [];
        if (mine.length !== qtyOf(line)) throw new HttpError(400, `${line.name} needs ${qtyOf(line)} checked piece(s), got ${mine.length}`);
        if (line.metal === 'artificial' && !(Number.isFinite(line.sellingPrice) && line.sellingPrice > 0)) throw new HttpError(400, `${line.name}: this artificial jewellery purchase has no valid selling price`);

        // Old drafts point to a product. New lines are matched by metal + name + purity, and created the first time.
        let product = line.product ? await Product.findById(line.product).session(session).lean() : null;
        if (!product) {
          if (!line.metal || !line.name) throw new HttpError(400, 'A line has no product details');
          product = await Product.findOne({ metal: line.metal, purity: line.purity || '', name: new RegExp(`^${esc(line.name)}$`, 'i') }).session(session).lean();
          if (!product) {
            [product] = await Product.create([{
              name: line.name, metal: line.metal, purity: line.purity || '', category: NEW_PRODUCT.category, hsn: NEW_PRODUCT.hsn[line.metal],
              defaultPriceMethod: NEW_PRODUCT.priceMethod[line.metal],
              defaultWastagePercent: NEW_PRODUCT.defaultWastagePercent, defaultMakingType: NEW_PRODUCT.defaultMakingType, defaultMakingValue: NEW_PRODUCT.defaultMakingValue,
            }], { session });
          }
          line.product = product._id;
        }

        for (const x of mine) {
          const gross = num(x.grossWeight, Number(line.grossWeight));
          const stone = num(x.stoneWeight, Number(line.stoneWeight) || 0);
          const net = num(x.netWeight, line.netWeight ?? gross - stone);
          if (!(gross > 0) || !(net > 0) || stone < 0 || net > gross) throw new HttpError(400, `Check the weights for ${line.name}`);
          if (Math.abs(net + stone - gross) > WEIGHT_TOLERANCE) throw new HttpError(400, `${line.name}: net weight + stone weight must equal the actual weight`);
          const cost = num(x.costPrice, Number(line.costPrice)) || 0;
          const barcode = String(x.barcode).trim();

          const [item] = await Item.create(
            [{
              product: product._id, barcode, name: product.name, category: product.category,
              metal: product.metal, purity: product.purity, hsn: product.hsn,
              grossWeight: gross, stoneWeight: stone, netWeight: net,
              stoneValue: num(x.stoneValue, Number(line.stoneValue)) || 0, costPrice: cost,
              ...(line.metal === 'artificial' ? { sellingPrice: line.sellingPrice, fixedPrice: line.sellingPrice } : {}),
              priceMethod: line.metal === 'artificial' ? 'fixed' : product.defaultPriceMethod || 'weight',
              wastagePercent: product.defaultWastagePercent, makingType: product.defaultMakingType, makingValue: product.defaultMakingValue,
              branch: req.user.branch, status: 'available',
            }],
            { session }
          );
          await StockMovement.create([{ item: item._id, type: 'purchase', toStatus: 'available', ref: p.purchaseNo, by: req.user._id, note: 'Goods receipt confirmed' }], { session });
          line.pieces.push({ barcode: item.barcode, item: item._id, netWeight: net, grossWeight: gross, stoneWeight: stone, costPrice: cost });
          if (qtyOf(line) === 1) { line.barcode = item.barcode; line.item = item._id; } // keeps old screens and reports working
          total += cost;
        }
      }
      p.status = 'confirmed';
      p.confirmedBy = req.user._id;
      p.confirmedAt = new Date();
      p.totalCost = total;
      await p.save({ session });
      return p;
    });
    res.json(out);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'A barcode is already used by another piece' });
    next(e);
  }
});

export default router;
