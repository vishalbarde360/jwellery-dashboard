import Product from '../models/Product.js';
import Item from '../models/Item.js';
import { escapeRegex } from './text.js';

const COLLECTION_CODES = { gold: 'GLD', silver: 'SLV', special_design: 'ART' };

const typeCode = (key) => {
  const words = String(key || '').split('_').filter(Boolean);
  return (words.length > 1 ? words.map((word) => word[0]).join('') : (words[0] || 'GEN').slice(0, 4)).toUpperCase();
};

// The sequence checks products and physical items, so it also skips values used by older records.
export async function nextSku(collection, type, session) {
  const prefix = `${COLLECTION_CODES[collection] || 'GEN'}-${typeCode(type)}-`;
  const pattern = new RegExp(`^${escapeRegex(prefix)}(\\d+)$`, 'i');
  // Keep transaction queries sequential; parallel operations on one Mongo session are unsupported.
  const products = await Product.find({ sku: pattern }).select('sku').session(session).lean();
  const items = await Item.find({ sku: pattern }).select('sku').session(session).lean();
  const max = [...products, ...items].reduce((current, record) => {
    const match = String(record.sku || '').match(pattern);
    return match ? Math.max(current, Number(match[1]) || 0) : current;
  }, 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

export function duplicateField(error) {
  const keys = Object.keys(error.keyValue || error.keyPattern || {});
  if (keys.includes('sku')) return 'sku';
  if (keys.includes('barcode')) return 'barcode';
  return keys[0] || (/index:\s*([A-Za-z0-9]+?)_/.exec(error.message || '') || [])[1] || '';
}
