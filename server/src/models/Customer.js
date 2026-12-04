import mongoose from 'mongoose';

// Customer data: name, phone, optional address, PAN, GSTIN, date of birth and note.
const s = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, trim: true,required: true },
    pan: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
      match: [/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN is not valid. Format: ABCDE1234F'],
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
      match: [/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'GST number is not valid'],
    },
    dob: {
      type: Date,
      default: undefined,
      required: true,
      validate: { validator: (d) => !d || d <= new Date(), message: 'Date of birth cannot be in the future' },
    },
    note: String,
  },
  { timestamps: true }
);
s.index({ tenant: 1, phone: 1 }, { unique: true });
export default mongoose.model('Customer', s);
