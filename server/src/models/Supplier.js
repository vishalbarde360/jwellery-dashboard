import mongoose from 'mongoose';

export default mongoose.model('Supplier', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  // 10-digit contact number. Not required here, so suppliers saved earlier without a number still work.
  phone: { type: String, trim: true, match: [/^\d{10}$/, 'Contact number must be 10 digits'] },
  gstin: String,
  address: String,
}, { timestamps: true }));
