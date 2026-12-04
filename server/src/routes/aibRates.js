const express = require('express');
const { getRates } = require('../services/aibRatesService');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    res.json(await getRates());
  } catch (e) {
    res.status(503).json({ error: 'Rates unavailable' });
  }
});

module.exports = router;
