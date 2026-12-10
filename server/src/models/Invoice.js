import mongoose from 'mongoose';
import crypto from 'crypto';

const lineSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    barcode: String, name: String, metal: String, purity: String,
    // Artificial (imitation) jewellery: these pieces are saved with metal "gold" and an SKU starting ART-,
    // so the flag is worked out at billing and kept here. The bill then uses the short artificial layout.
    artificial: Boolean,
    hsn: String,
    // Hallmark HUID typed at billing (6 letters / digits). Optional.
    huid: { type: String, trim: true, uppercase: true, match: /^[A-Z0-9]{6}$/ },
    grossWeight: Number, netWeight: Number, ratePerGram: Number,
    breakup: Object, // full price breakup, frozen at the moment of sale
    charges: Object, // the rate and charge settings used (making, wastage, stones, GST), frozen too
    // Set only when a manager changed this line at billing: what was changed, from what to what, and why.
    edits: Object,
    total: Number,
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  { mode: { type: String, enum: ['cash', 'card', 'upi', 'bank', 'exchange'], required: true }, amount: { type: Number, required: true }, ref: String }, // exchange = value of returned pieces, ref = return number
  { _id: false }
);

const s = new mongoose.Schema(
  {
    invoiceNo: { type: String, required: true },
    idempotencyKey: String, // second safety net: the same key can never create two invoices
    branch: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch' },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    // Customer details frozen at the moment of sale, so old bills never change when the customer is edited.
    customer: { name: String, phone: String, address: String, dob: Date, pan: String, gstin: String },
    // Shop details frozen at the moment of sale, so old bills never change when settings change.
    shop: { name: String, gstin: String, licenseNo: String, address: String, phone: String, stateCode: String },
    placeOfSupply: String, // GST state code of the buyer; differs from shop.stateCode = IGST sale
    lines: [lineSchema],
    subtotal: Number,
    discount: { type: Number, default: 0 },
    gstPercent: Number,
    taxable: Number,
    gst: Number,
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    interState: { type: Boolean, default: false },
    grandTotal: Number,
    amountPaid: Number,
    payments: [paymentSchema],
    status: { type: String, enum: ['paid', 'void'], default: 'paid' },
    // Set when this bill was made by exchanging pieces from an older bill.
    exchangeOf: { invoiceNo: String, returnNo: String },
    // Free text typed at billing; printed on the bill under "Narration".
    remark: { type: String, trim: true, maxlength: 300 },
    // Cancelled bill: kept for GST records (its number is never reused), but it no longer counts as a sale.
    voidReason: String,
    voidedAt: Date,
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Random token for the customer's public bill link (/bill/:token). Created automatically for every new invoice.
    publicToken: { type: String, default: () => crypto.randomBytes(8).toString('hex'), index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);
s.index({ tenant: 1, invoiceNo: 1 }, { unique: true });
s.index({ tenant: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
export default mongoose.model('Invoice', s);
