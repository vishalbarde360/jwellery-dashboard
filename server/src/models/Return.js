import mongoose from 'mongoose';

const s = new mongoose.Schema(
  {
    returnNo: { type: String, required: true },
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true },
    invoiceNo: { type: String, required: true },
    lines: [{ _id: false, item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' }, barcode: String, name: String, refundValue: Number }],
    reason: { type: String, required: true },
    settlement: { type: String, enum: ['refund', 'credit_note', 'exchange'], required: true },
    refundMode: { type: String, enum: ['cash', 'card', 'upi', 'bank'] },
    creditNoteNo: String,
    // Exchange: the returned pieces' value goes towards new pieces on a new bill.
    exchange: {
      barcodes: [String], // new pieces the customer takes
      payMode: { type: String, enum: ['cash', 'card', 'upi', 'bank'] }, // how the difference is paid (either way)
      estimate: Number, // new pieces' total when the request was made (the final price is worked out at approval)
      invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
      invoiceNo: String, // the new bill
      newTotal: Number,
      extraPaid: Number, // customer paid this on top of the returned value
      refundBack: Number, // shop paid this back (new pieces cost less than the returned value)
    },
    total: Number,
    status: { type: String, enum: ['pending', 'completed', 'rejected'], default: 'pending' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
  },
  { timestamps: true }
);
s.index({ tenant: 1, returnNo: 1 }, { unique: true });
export default mongoose.model('Return', s);
