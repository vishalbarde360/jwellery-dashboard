const express = require('express');
const { getRates } = require('../services/aibRatesService');
const router = express.Router();

router.get('/', async (req, res) => {
  try {
    res.json(await getRates());
  } catch (e) {
    console.error(e.message);
    res.status(503).json({ error: 'Rates unavailable' });
  }
});

module.exports = router;
