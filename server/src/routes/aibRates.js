import express from 'express';
import { getRates } from '../services/aibRatesService.js';

const router = express.Router();

router.get('/', async (_req, res) => {
  try {
    res.json(await getRates());
  } catch {
    res.status(503).json({ error: 'Rates unavailable' });
  }
});

export default router;
