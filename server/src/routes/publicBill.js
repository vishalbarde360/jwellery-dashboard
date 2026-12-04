import express from 'express';
import Invoice from '../models/Invoice.js';
import Setting from '../models/Setting.js';
import { tenantStore } from '../config/tenantContext.js';

const router = express.Router();

// Login nasnara route. Customer la purn bill dakhavto.
router.get('/public/invoice/:token', async (req, res) => {
  const inv = await Invoice.findOne({ publicToken: req.params.token, status: 'paid' }).setOptions({ publicLookup: true }).lean();
  if (!inv) return res.status(404).json({ message: 'Not found' });
  // Purn invoice, fakt internal fields kadhun (tenant, user, branch, keys).
  const { tenant, idempotencyKey, createdBy, branch, customerId, publicToken, __v, ...safe } = inv;
  // Customer cha PAN public link var kadhi pathvaycha nahi (network tab madhunhi disu naye).
  if (safe.customer) {
    const { pan, ...customer } = safe.customer;
    safe.customer = customer;
  }
  // Shop logo for the bill header. Read inside this invoice's own tenant, so no other shop's data can be reached.
  try {
    const st = await tenantStore.run({ tenantId: inv.tenant }, () => Setting.findOne().select('logo').lean());
    if (st?.logo) safe.shopLogo = st.logo;
  } catch { /* the bill still opens without a logo */ }
  res.json(safe);
});

export default router;
