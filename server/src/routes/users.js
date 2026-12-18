import { Router } from 'express';
import User from '../models/User.js';
import Branch from '../models/Branch.js';
import CustomRole from '../models/CustomRole.js';
import { protect, need } from '../middleware/auth.js';
import { ROLES } from '../config/permissions.js';

const router = Router();
router.use(protect, need('users.manage'));

const validText = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
const roleExists = async (role) => ROLES.includes(role) || !!(await CustomRole.exists({ key: role, active: true }));
const userView = (user) => ({
  _id: user._id,
  name: user.name,
  username: user.username,
  role: user.role,
  active: user.active,
  branch: user.branch || null,
});

router.get('/', async (req, res) => {
  const users = await User.find({ tenant: req.user.tenant })
    .sort({ createdAt: 1 })
    .populate('branch', 'name code')
    .lean();
  res.json(users.map(userView));
});

router.post('/', async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only the shop owner can create login credentials' });
  const { name, username, password, role = 'cashier', branch: branchId } = req.body || {};
  if (!validText(name, 2, 80)) return res.status(400).json({ message: 'Name must be between 2 and 80 characters' });
  if (!validText(username, 3, 40)) return res.status(400).json({ message: 'Username must be between 3 and 40 characters' });
  if (typeof password !== 'string' || password.length < 12) return res.status(400).json({ message: 'Password needs at least 12 characters' });
  if (typeof role !== 'string' || !(await roleExists(role))) return res.status(400).json({ message: 'Choose a valid role' });
  if (role === 'owner' && req.user.role !== 'owner') return res.status(403).json({ message: 'Only an owner can assign the Owner role' });
  let branch = req.user.branch;
  if (branchId) {
    const found = await Branch.findById(branchId).select('_id');
    if (!found) return res.status(400).json({ message: 'Choose a branch in this shop' });
    branch = found._id;
  }
  try {
    const user = await User.create({ tenant: req.user.tenant, name: name.trim(), username: username.trim().toLowerCase(), password, role, branch });
    await user.populate('branch', 'name code');
    res.status(201).json(userView(user));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'That username is already in use' });
    throw e;
  }
});

router.patch('/:id', async (req, res) => {
  const body = req.body || {};
  const self = String(req.params.id) === String(req.user._id);
  const hasAdminField = body.role !== undefined || body.active !== undefined || body.branch !== undefined;
  if (self && hasAdminField) return res.status(400).json({ message: 'You cannot change your own role, status, or branch' });

  const user = await User.findOne({ _id: req.params.id, tenant: req.user.tenant }).select('+password');
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (body.name !== undefined) {
    if (!validText(body.name, 2, 80)) return res.status(400).json({ message: 'Name must be between 2 and 80 characters' });
    user.name = body.name.trim();
  }
  if (body.username !== undefined) {
    if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only the shop owner can change login IDs' });
    if (!validText(body.username, 3, 40)) return res.status(400).json({ message: 'Username must be between 3 and 40 characters' });
    user.username = body.username.trim().toLowerCase();
  }
  if (body.role !== undefined) {
    if (typeof body.role !== 'string' || !(await roleExists(body.role))) return res.status(400).json({ message: 'Choose a valid role' });
    if (body.role === 'owner' && req.user.role !== 'owner') return res.status(403).json({ message: 'Only an owner can assign the Owner role' });
    if (user.role === 'owner' && body.role !== 'owner') {
      const owners = await User.countDocuments({ tenant: req.user.tenant, role: 'owner', active: true });
      if (user.active && owners <= 1) return res.status(409).json({ message: 'The shop must keep at least one active owner' });
    }
    user.role = body.role;
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') return res.status(400).json({ message: 'Status must be active or disabled' });
    if (!body.active && user.role === 'owner' && user.active) {
      const owners = await User.countDocuments({ tenant: req.user.tenant, role: 'owner', active: true });
      if (owners <= 1) return res.status(409).json({ message: 'The shop must keep at least one active owner' });
    }
    user.active = body.active;
  }
  if (body.branch !== undefined) {
    if (body.branch === null || body.branch === '') user.branch = undefined;
    else {
      const branch = await Branch.findById(body.branch).select('_id');
      if (!branch) return res.status(400).json({ message: 'Choose a branch in this shop' });
      user.branch = branch._id;
    }
  }
  try {
    await user.save();
    await user.populate('branch', 'name code');
    res.json(userView(user));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'That username is already in use' });
    throw e;
  }
});

router.post('/:id/reset-password', async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only the shop owner can set another user’s password' });
  if (String(req.params.id) === String(req.user._id)) return res.status(400).json({ message: 'Use My account to change your own password' });
  const { temporaryPassword } = req.body || {};
  if (typeof temporaryPassword !== 'string' || temporaryPassword.length < 12) return res.status(400).json({ message: 'Temporary password needs at least 12 characters' });
  const user = await User.findOne({ _id: req.params.id, tenant: req.user.tenant }).select('+password');
  if (!user) return res.status(404).json({ message: 'User not found' });
  user.password = temporaryPassword;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  res.json({ ok: true, message: 'Password updated. The user can sign in with the new password.' });
});

export default router;
