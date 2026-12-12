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
import { duplicateField, nextSku } from '../utils/sku.js';
import { round2 } from '../utils/pricing.js';

const router = Router();
router.use(protect);

const METALS = ['gold', 'silver', 'artificial'];
const TYPES = ['fresh', 'old_gold', 'job_work'];
const MAX_QTY = 500;
const WEIGHT_TOLERANCE = 0.005; // net + stone must match the actual weight within 5 mg
const collectionForMetal = (metal) => (metal === 'silver' ? 'silver' : metal === 'artificial' ? 'special_design' : 'gold');

// A Product created automatically the first time a new name is received.
// CHECK these against your Product model (required fields, allowed category values).
const NEW_PRODUCT = {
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
    const category = metal === 'artificial' ? '' : String(l.category || '').trim().toLowerCase();
    if (metal !== 'artificial' && !category) throw new HttpError(400, `${at}: choose the product type`);
    if (!name) throw new HttpError(400, `${at}: enter the product name`);
    const purity = metal === 'artificial' ? '' : String(l.purity || '').trim();
    if (metal !== 'artificial' && !purity) throw new HttpError(400, `${at}: choose the purity`);

    let gross = 0; let net = 0; let stone = 0;
    if (metal !== 'artificial') {
      gross = Number(l.grossWeight);
      net = Number(l.netWeight);
      if (!(gross > 0)) throw new HttpError(400, `${at}: enter the actual weight`);
      if (!(net > 0)) throw new HttpError(400, `${at}: enter the net weight`);
      if (net > gross) throw new HttpError(400, `${at}: net weight cannot be more than the actual weight`);
      // Stone weight is what is left between actual and net. If it was typed, it must agree.
      const typedStone = num(l.stoneWeight, 0);
      stone = Math.round((gross - net) * 1000) / 1000;
      if (typedStone > 0 && Math.abs(typedStone - stone) > WEIGHT_TOLERANCE) throw new HttpError(400, `${at}: net weight + stone weight must equal the actual weight`);
    }

    const quantity = Number(l.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw new HttpError(400, `${at}: quantity must be a whole number from 1 to ${MAX_QTY}`);
    const purchaseUnit = metal === 'artificial' ? String(l.purchaseUnit || 'piece').toLowerCase() : undefined;
    if (metal === 'artificial' && !['piece', 'kg'].includes(purchaseUnit)) throw new HttpError(400, `${at}: choose Piece or Kg as the buying unit`);
    // A Kg purchase records a total lot cost, split across the received item count.
    // Selling price is always entered and stored per item.
    const unitDivisor = purchaseUnit === 'kg' ? quantity : 1;
    const enteredCostPrice = num(l.costPrice, 0);
    if (!(enteredCostPrice >= 0)) throw new HttpError(400, `${at}: enter the cost`);
    const costPrice = enteredCostPrice / unitDivisor;
    const enteredSellingPrice = metal === 'artificial' ? Number(l.sellingPrice) : undefined;
    if (metal === 'artificial' && !(Number.isFinite(enteredSellingPrice) && enteredSellingPrice > 0)) throw new HttpError(400, `${at}: enter a selling price above 0`);
    const sellingPrice = metal === 'artificial' ? enteredSellingPrice : undefined;
    const gstPercent = metal === 'artificial' ? Number(l.gstPercent) : undefined;
    if (metal === 'artificial' && !(Number.isFinite(gstPercent) && gstPercent >= 0 && gstPercent <= 100)) throw new HttpError(400, `${at}: enter a GST percentage from 0 to 100`);

    return { metal, category, name, purity, grossWeight: gross, netWeight: net, stoneWeight: stone, costPrice, sellingPrice, gstPercent, purchaseUnit, quantity };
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
    let out;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        out = await runInTransaction(async (session) => {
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
            let product = line.product ? await Product.findById(line.product).session(session).lean() : null;
            const metal = line.metal || product?.metal;
            const name = line.name || product?.name;
            const purity = line.purity || product?.purity || '';
            if (!METALS.includes(metal) || !name) throw new HttpError(400, 'A line has no product details');
            if (metal === 'artificial' && !(Number.isFinite(line.sellingPrice) && line.sellingPrice > 0)) throw new HttpError(400, `${name}: this artificial jewellery purchase has no valid selling price`);

            // Reuse a product's SKU when its type matches. Old generic purchase products are adopted into the selected type.
            const collection = collectionForMetal(metal);
            const requestedCategory = String(line.category || product?.category || '').trim().toLowerCase();
            const identity = { metal, name: new RegExp(`^${esc(name)}$`, 'i') };
            if (metal !== 'artificial') identity.purity = purity;
            if (!product) {
              if (requestedCategory) product = await Product.findOne({ ...identity, category: requestedCategory }).session(session).lean();
              if (!product && requestedCategory) product = await Product.findOne({
                ...identity,
                $or: [{ category: /^others?$/i }, { category: { $exists: false } }, { category: null }, { category: '' }],
              }).session(session).lean();
              if (!product && !requestedCategory) product = await Product.findOne(identity).session(session).lean();
            }

            if (!product) {
              const category = requestedCategory || 'other';
              const sku = metal === 'artificial' ? undefined : await nextSku(collection, category, session);
              [product] = await Product.create([{
                name, ...(sku ? { sku } : {}), metal, purity: metal === 'artificial' ? '' : purity, category, collection,
                hsn: NEW_PRODUCT.hsn[metal], defaultPriceMethod: NEW_PRODUCT.priceMethod[metal],
                defaultWastagePercent: NEW_PRODUCT.defaultWastagePercent, defaultMakingType: NEW_PRODUCT.defaultMakingType, defaultMakingValue: NEW_PRODUCT.defaultMakingValue,
              }], { session });
            } else {
              const legacyCategory = !product.category || /^others?$/i.test(String(product.category));
              const skuType = requestedCategory && legacyCategory ? requestedCategory : product.category || requestedCategory || 'other';
              const usesSku = metal !== 'artificial';
              let sku = usesSku ? String(product.sku || '').trim().toUpperCase() : '';
              if (usesSku && !sku) {
                const existingPiece = await Item.findOne({ product: product._id, sku: { $exists: true, $nin: ['', null] } }).select('sku').session(session).lean();
                sku = String(existingPiece?.sku || '').trim().toUpperCase();
                if (sku) {
                  const otherOwner = await Product.findOne({ sku, _id: { $ne: product._id } }).select('_id').session(session).lean();
                  if (otherOwner) sku = '';
                }
                if (!sku) sku = await nextSku(collection, skuType, session);
              }
              const updates = {};
              if (usesSku && String(product.sku || '') !== sku) updates.sku = sku;
              if (!product.collection) updates.collection = collection;
              if (requestedCategory && legacyCategory) updates.category = requestedCategory;
              if (metal === 'artificial' && product.purity) updates.purity = '';
              if (Object.keys(updates).length) product = await Product.findOneAndUpdate({ _id: product._id }, { $set: updates }, { new: true, session }).lean();
            }

            line.product = product._id;
            line.sku = product.metal === 'artificial' ? undefined : product.sku;
            // Bring older pieces for this same product into line, without touching items that already have an SKU.
            if (product.metal !== 'artificial') {
              await Item.updateMany(
                { product: product._id, $or: [{ sku: { $exists: false } }, { sku: null }, { sku: '' }] },
                { $set: { sku: product.sku } },
              ).session(session);
            }

            for (const x of mine) {
              const gross = metal === 'artificial' ? 0 : num(x.grossWeight, Number(line.grossWeight));
              const stone = metal === 'artificial' ? 0 : num(x.stoneWeight, Number(line.stoneWeight) || 0);
              const net = metal === 'artificial' ? 0 : num(x.netWeight, line.netWeight ?? gross - stone);
              if (metal !== 'artificial') {
                if (!(gross > 0) || !(net > 0) || stone < 0 || net > gross) throw new HttpError(400, `Check the weights for ${line.name}`);
                if (Math.abs(net + stone - gross) > WEIGHT_TOLERANCE) throw new HttpError(400, `${line.name}: net weight + stone weight must equal the actual weight`);
              }
              const costBeforeGst = num(x.costPrice, Number(line.costPrice));
              if (!Number.isFinite(costBeforeGst) || costBeforeGst < 0) throw new HttpError(400, `Enter a valid purchase cost for ${line.name}`);
              const purchaseGstPercent = metal === 'artificial' ? Number(line.gstPercent ?? 0) : 0;
              if (metal === 'artificial' && (!Number.isFinite(purchaseGstPercent) || purchaseGstPercent < 0 || purchaseGstPercent > 100)) {
                throw new HttpError(400, `Purchase GST for ${line.name} must be from 0 to 100`);
              }
              const cost = metal === 'artificial'
                ? costBeforeGst * (100 + purchaseGstPercent) / 100
                : costBeforeGst;
              if (!Number.isFinite(cost)) throw new HttpError(400, `Purchase cost for ${line.name} is not valid`);
              const barcode = String(x.barcode).trim();
              const artificialSellingPrice = product.metal === 'artificial'
                ? Number(line.sellingPrice)
                : undefined;

              const [item] = await Item.create(
                [{
                  product: product._id, barcode, name: product.name,
                  ...(product.metal !== 'artificial' && product.sku ? { sku: product.sku } : {}), category: product.category,
                  metal: product.metal, purity: product.metal === 'artificial' ? '' : product.purity, hsn: product.hsn,
                  grossWeight: gross, stoneWeight: stone, netWeight: net,
                  stoneValue: num(x.stoneValue, Number(line.stoneValue)) || 0, costPrice: cost,
                  ...(product.metal === 'artificial' ? { sellingPrice: artificialSellingPrice, fixedPrice: artificialSellingPrice, purchaseUnit: line.purchaseUnit || 'piece' } : {}),
                  priceMethod: product.metal === 'artificial' ? 'fixed' : product.defaultPriceMethod || 'weight',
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
          p.totalCost = round2(total);
          await p.save({ session });
          return p;
        });
        break;
      } catch (e) {
        const field = e.code === 11000 ? duplicateField(e) : '';
        if (field === 'sku' && attempt < 4) continue;
        if (field === 'sku') return res.status(409).json({ message: 'SKU allocation conflicted with another save. Please confirm receipt again.' });
        if (field === 'barcode') return res.status(409).json({ message: 'A barcode is already used by another piece' });
        throw e;
      }
    }
    res.json(out);
  } catch (e) {
    next(e);
  }
});

export default router;
