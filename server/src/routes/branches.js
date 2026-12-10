import { Router } from 'express';
import Branch from '../models/Branch.js';
import { protect, need } from '../middleware/auth.js';

const router = Router();
router.use(protect, need('users.manage'));

router.get('/', async (_req, res) => {
  const branches = await Branch.find().sort({ name: 1 }).select('name code address').lean();
  res.json(branches);
});

export default router;
