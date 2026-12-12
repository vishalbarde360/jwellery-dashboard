import Item from '../models/Item.js';
import Rate from '../models/Rate.js';
import Setting from '../models/Setting.js';
import { can } from '../config/permissions.js';
import { STATUS_LABEL } from '../config/lifecycle.js';
import { buildLines } from './invoiceCalc.js';
import { isArtificialItem, usesFixedPrice } from './pricing.js';
import { HttpError } from './errors.js';

export function parseCodes(barcodes) {
  if (!Array.isArray(barcodes) || !barcodes.length) throw new HttpError(400, 'Scan at least one tag');
  const codes = barcodes.map(String);
  if (new Set(codes).size !== codes.length) throw new HttpError(400, 'The same tag is on the bill twice');
  if (codes.length > 50) throw new HttpError(400, 'A bill can hold up to 50 pieces');
  return codes;
}

// A manager's logged price change for a piece: { barcode, price (before tax), reason }.
export function parseOverrides(list, codes) {
  const out = {};
  for (const o of Array.isArray(list) ? list : []) {
    const price = Number(o.price);
    if (!codes.includes(o.barcode)) throw new HttpError(400, `Price change is for ${o.barcode}, which is not on the bill`);
    if (!(price >= 0)) throw new HttpError(400, 'A changed price must be 0 or more');
    if (!String(o.reason || '').trim()) throw new HttpError(400, 'Give a reason for changing the price');
    out[o.barcode] = { price, reason: String(o.reason).trim() };
  }
  return out;
}

export function parseDiscount(d) {
  const n = Number(d) || 0;
  if (n < 0) throw new HttpError(400, 'Discount cannot be negative');
  return n;
}

// Step 2 of "Selling a piece": check stock and work out the price. Used for the preview AND for the final save.
// Place of supply: a 2-digit GST state code. Missing, or the same as the shop's state = same-state sale (CGST + SGST).
export function parsePlaceOfSupply(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v).trim();
  if (!/^(0[1-9]|[1-3]\d|9[7-9])$/.test(s)) throw new HttpError(400, 'Place of supply must be a 2-digit GST state code, e.g. 27');
  return s;
}

const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
const same = (a, b) => (typeof a === 'number' || typeof b === 'number' ? r3(a ?? 0) === r3(b ?? 0) : String(a ?? '') === String(b ?? ''));

// Applies a manager's line edits to COPIES of the items. The stock records are never changed.
// Returns the edited items (same order) and, for each edited barcode, what changed: { reason, changes: { field: { from, to } } }.
function applyLineEdits(items, lineEdits) {
  const byCode = new Map(lineEdits.map((e) => [e.barcode, e]));
  const editsByCode = {};

  const edited = items.map((orig) => {
    const e = byCode.get(orig.barcode);
    if (!e) return orig;

    const item = { ...orig };
    const changes = {};
    const note = (field, from, to) => { if (!same(from, to)) changes[field] = { from, to }; };

    // Weights: gross is always net + stone, so any price method (net or gross) works out from consistent numbers.
    const origNet = Number(orig.netWeight) || 0;
    const origStone = orig.stoneWeight !== undefined && orig.stoneWeight !== null ? Number(orig.stoneWeight) : Math.max((Number(orig.grossWeight) || 0) - origNet, 0);
    const net = e.netWeight !== undefined ? e.netWeight : origNet;
    const stone = e.stoneWeight !== undefined ? e.stoneWeight : origStone;
    if (e.netWeight !== undefined || e.stoneWeight !== undefined) {
      item.netWeight = r3(net);
      item.stoneWeight = r3(stone);
      item.grossWeight = r3(net + stone);
      note('netWeight', origNet, item.netWeight);
      note('stoneWeight', r3(origStone), item.stoneWeight);
    }

    if (e.stoneValue !== undefined) {
      item.stoneValue = e.stoneValue;
      note('stoneValue', Number(orig.stoneValue) || 0, e.stoneValue);
    }

    // Purity: the bill is priced at the rate of the new purity (that rate must be set for today).
    if (e.purity !== undefined) {
      if (orig.metal === 'artificial') throw new HttpError(400, `${orig.barcode} is artificial jewellery and has no purity`);
      item.purity = e.purity;
      note('purity', orig.purity, e.purity);
    }

    if (e.name !== undefined) {
      item.name = e.name;
      note('name', orig.name, e.name);
    }

    // Making: the screen sends the new making as one value. Wastage is cleared so it is not counted twice.
    if (e.makingType !== undefined || e.makingValue !== undefined) {
      const type = e.makingType !== undefined ? e.makingType : orig.makingType;
      const value = e.makingValue !== undefined ? e.makingValue : orig.makingValue;
      item.makingType = type;
      item.makingValue = value;
      item.wastagePercent = 0;
      note('making', `${orig.makingType || ''} ${orig.makingValue ?? ''}`.trim(), `${type} ${value}`.trim());
    }

    if (Object.keys(changes).length) editsByCode[orig.barcode] = { reason: e.reason, changes };
    return item;
  });

  return { edited, editsByCode };
}

export async function quote({ codes, discount, overrides = {}, lineEdits = [], role, session, placeOfSupply, includeArtificialGst = false }) {
  const opt = (q) => (session ? q.session(session) : q);

  const found = new Map((await opt(Item.find({ barcode: { $in: codes } }).lean())).map((i) => [i.barcode, i]));
  const bad = codes.filter((c) => found.get(c)?.status !== 'available');
  if (bad.length) {
    const why = bad.map((c) => `${c} (${found.has(c) ? STATUS_LABEL[found.get(c).status] : 'not found'})`);
    throw new HttpError(409, `Not available for sale: ${why.join(', ')}`);
  }
  const ordered = codes.map((c) => found.get(c));
  const hasArtificial = ordered.some(isArtificialItem);
  const hasMetalJewellery = ordered.some((item) => !isArtificialItem(item));
  if (hasArtificial && hasMetalJewellery) {
    throw new HttpError(400, 'Artificial jewellery and gold/silver jewellery must be billed separately.');
  }

  if (Object.keys(overrides).length && !can(role, 'price.override')) throw new HttpError(403, 'Changing a price needs manager approval');
  if (lineEdits.length && !can(role, 'price.override')) throw new HttpError(403, 'Changing a bill line needs manager approval');

  // Edits are applied to copies, so stock records stay as they are; the bill is priced from the edited copies.
  const { edited, editsByCode } = applyLineEdits(ordered, lineEdits);

  const settings = (await opt(Setting.findOne().lean())) || {};
  const rateMap = {};
  for (const key of new Set(edited.filter((i) => !usesFixedPrice(i)).map((i) => `${i.metal}|${i.purity}`))) {
    const [metal, purity] = key.split('|');
    const r = await opt(Rate.findOne({ metal, purity }).sort({ createdAt: -1 }).lean());
    if (!r) throw new HttpError(422, `Set today's ${metal} ${purity} rate first`);
    rateMap[key] = r.perGram;
  }
  const shopState = settings.stateCode || String(settings.gstin || '').slice(0, 2) || undefined;
  const interState = Boolean(placeOfSupply && shopState && placeOfSupply !== shopState);
  const calc = buildLines(edited, (i) => rateMap[`${i.metal}|${i.purity}`], settings, discount, overrides, interState, includeArtificialGst);

  // Attach what was edited to each line, so it is saved on the bill and written to the audit log.
  calc.lines = calc.lines.map((l) => (editsByCode[l.item.barcode] ? { ...l, edits: editsByCode[l.item.barcode] } : l));

  if (discount > 0) {
    if (discount >= calc.subtotal) throw new HttpError(400, 'Discount must be less than the bill value');
    if (!can(role, 'billing.discount')) throw new HttpError(403, 'A discount needs manager approval');
    const maxPct = settings.maxDiscountPercent ?? 5;
    if (discount > (calc.subtotal * maxPct) / 100 && !can(role, 'discount.large')) {
      throw new HttpError(403, `Discounts above ${maxPct}% need the owner`);
    }
  }
  return { ordered, calc, settings, interState, shopState };
}
