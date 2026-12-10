import express from 'express';
import { getRates } from '../services/aibRatesService.js';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    res.json(await getRates({ force: req.query.refresh === 'true' }));
  } catch (e) {
    res.status(503).json({ error: 'Rates unavailable', reason: e.message });
  }
});

export default router;
