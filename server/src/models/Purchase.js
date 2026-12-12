import mongoose from 'mongoose';
import { round2 } from '../utils/pricing.js';

// A draft purchase NEVER adds stock. Only a confirmed goods receipt does.

// One received piece. A line with quantity 3 gets 3 of these when the goods are checked and confirmed.
const piece = new mongoose.Schema(
  {
    barcode: { type: String, required: true },
    item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
    netWeight: Number,
    grossWeight: Number,
    stoneWeight: { type: Number, default: 0 },
    costPrice: { type: Number, default: 0 },
  },
  { _id: false }
);

const line = new mongoose.Schema({
  // Old drafts used a product from the list. New lines have no product: the server finds or creates it
  // from metal + name + purity when the goods are received.
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  metal: { type: String, enum: ['gold', 'silver', 'artificial'] }, // required for new purchases: see pre('validate')
  category: { type: String, trim: true }, // jewellery type used for product SKU generation
  sku: { type: String, trim: true, uppercase: true }, // assigned when the receipt is confirmed
  name: { type: String, trim: true },
  purity: { type: String, default: '' }, // empty for artificial
  netWeight: { type: Number, min: 0 },
  grossWeight: { type: Number, required: true, min: 0 }, // "actual weight"
  stoneWeight: { type: Number, default: 0, min: 0 },
  stoneValue: { type: Number, default: 0, min: 0 }, // no longer typed in the form; kept so old data stays readable
  costPrice: { type: Number, default: 0, min: 0 }, // per piece, before purchase GST
  sellingPrice: { type: Number, min: 0 }, // manually entered per-item selling price for artificial jewellery
  gstPercent: { type: Number, min: 0, max: 100 }, // artificial jewellery GST on purchase cost
  purchaseUnit: { type: String, enum: ['piece', 'kg'] }, // how artificial jewellery was bought
  quantity: { type: Number, default: 1, min: 1, validate: { validator: Number.isInteger, message: 'Quantity must be a whole number' } },
  pieces: [piece], // filled when the goods are checked and received
  barcode: String, // legacy: old purchases had one piece per line
  item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' }, // legacy
});

const s = new mongoose.Schema(
  {
    purchaseNo: { type: String, required: true },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    invoiceNo: { type: String, trim: true },
    purchaseDate: { type: Date, default: Date.now },
    purchaseType: { type: String, enum: ['fresh', 'old_gold', 'job_work'], default: 'fresh' },
    status: { type: String, enum: ['draft', 'confirmed', 'cancelled'], default: 'draft' },
    lines: [line],
    totalCost: Number,
    note: String,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    confirmedAt: Date,
  },
  { timestamps: true }
);

// Rules for a NEW purchase only, so old purchases (which have a product and no metal) can still be saved, cancelled or confirmed.
s.pre('validate', function checkNew(next) {
  if (!this.isNew) return next();
  if (!this.lines.length) this.invalidate('lines', 'Add at least one piece');
  this.lines.forEach((l, i) => {
    const at = `lines.${i}`;
    if (!l.metal) this.invalidate(`${at}.metal`, 'Choose gold, silver or artificial');
    if (l.metal !== 'artificial' && !l.category) this.invalidate(`${at}.category`, 'Choose the product type');
    if (!l.name) this.invalidate(`${at}.name`, 'Enter the product name');
    if (l.metal && l.metal !== 'artificial' && !l.purity) this.invalidate(`${at}.purity`, 'Choose the purity');
    if (l.metal === 'artificial' && !(Number.isFinite(l.sellingPrice) && l.sellingPrice > 0)) this.invalidate(`${at}.sellingPrice`, 'Enter an artificial jewellery selling price above 0');
    if (l.metal === 'artificial' && !(Number.isFinite(l.gstPercent) && l.gstPercent >= 0 && l.gstPercent <= 100)) this.invalidate(`${at}.gstPercent`, 'Enter a GST percentage from 0 to 100');
    if (l.netWeight === undefined || l.netWeight === null) this.invalidate(`${at}.netWeight`, 'Enter the net weight');
    else if (l.netWeight > l.grossWeight) this.invalidate(`${at}.netWeight`, 'Net weight cannot be more than the actual weight');
  });
  // The server works out the total. It never trusts a number sent by the browser.
  this.totalCost = round2(this.lines.reduce((total, l) => {
    const baseCost = (l.costPrice || 0) * (l.quantity || 1);
    const purchaseGst = l.metal === 'artificial' ? round2(baseCost * (l.gstPercent || 0) / 100) : 0;
    return total + baseCost + purchaseGst;
  }, 0));
  next();
});

s.index({ tenant: 1, purchaseNo: 1 }, { unique: true });
export default mongoose.model('Purchase', s);
