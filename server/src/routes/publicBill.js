import express from 'express';
import Invoice from '../models/Invoice.js';
import Customer from '../models/Customer.js';
import Setting from '../models/Setting.js';
import Return from '../models/Return.js';
import { tenantStore } from '../config/tenantContext.js';

const router = express.Router();

// Login nasnara route. Customer la purn bill dakhavto.
router.get('/public/invoice/:token', async (req, res) => {
  const inv = await Invoice.findOne({ publicToken: req.params.token, status: 'paid' }).setOptions({ publicLookup: true }).lean();
  if (!inv) return res.status(404).json({ message: 'Not found' });
  // Purn invoice, fakt internal fields kadhun (tenant, user, branch, keys).
  const { tenant, idempotencyKey, createdBy, branch, customerId, publicToken, __v, ...safe } = inv;
  // Shop logo and completed returns / exchanges for this bill.
  // Read inside this invoice's own tenant, so no other shop's data can be reached.
  try {
    const [st, rets, customer] = await tenantStore.run({ tenantId: inv.tenant }, () => Promise.all([
      Setting.findOne().select('logo').lean(),
      Return.find({ invoice: inv._id, status: 'completed' }).select('returnNo lines.barcode lines.name lines.refundValue settlement refundMode creditNoteNo total exchange.invoiceNo exchange.newTotal exchange.extraPaid exchange.refundBack exchange.payMode decidedAt').lean(),
      !safe.customer?.address && (customerId
        ? Customer.findById(customerId).select('address').lean()
        : safe.customer?.phone ? Customer.findOne({ phone: safe.customer.phone }).select('address').lean() : null),
    ]));
    if (st?.logo) safe.shopLogo = st.logo;
    if (!safe.customer?.address && customer?.address) safe.customer = { ...(safe.customer || {}), address: customer.address };
    if (rets?.length) safe.returns = rets.map(({ _id, ...r }) => r);
  } catch { /* the bill still opens without a logo or returns */ }
  res.json(safe);
});

export default router;
