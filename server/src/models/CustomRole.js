import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    nameKey: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 180, default: '' },
    permissions: { type: [String], default: [] },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

schema.index({ tenant: 1, nameKey: 1 }, { unique: true });
schema.index({ tenant: 1, key: 1 }, { unique: true });

export default mongoose.model('CustomRole', schema);
