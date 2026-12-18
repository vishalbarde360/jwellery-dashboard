import { Router } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import CustomRole from '../models/CustomRole.js';
import Tenant from '../models/Tenant.js';
import { protect } from '../middleware/auth.js';
import { PERMISSIONS, ROLE_INFO, ROLES } from '../config/permissions.js';
import { tenantStore } from '../config/tenantContext.js';

const router = Router();
const shape = async (u, customRole = null) => ({
  shop: (await Tenant.findById(u.tenant).lean())?.name,
  id: u._id,
  name: u.name,
  username: u.username,
  role: u.role,
  roleLabel: customRole?.name || ROLE_INFO[u.role]?.label || 'Unavailable role',
  permissions: customRole?.permissions || PERMISSIONS[u.role] || [],
});

const passwordToken = (user) => jwt.sign({ id: user._id, version: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES || '12h' });

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const user = await User.findOne({ username: (username || '').toLowerCase() }).select('+password');
  if (!user || !user.active || !(await user.matchPassword(password || ''))) {
    return res.status(401).json({ message: 'Wrong username or password' });
  }
  return tenantStore.run({ tenantId: user.tenant }, async () => {
    const customRole = ROLES.includes(user.role) ? null : await CustomRole.findOne({ key: user.role, active: true }).lean();
    if (!ROLES.includes(user.role) && !customRole) return res.status(401).json({ message: 'This account role is no longer available' });
    req.user = user; // so the audit log knows who signed in
    res.json({ token: passwordToken(user), user: await shape(user, customRole) });
  });
});

router.get('/me', protect, async (req, res) => res.json(await shape(req.user, req.customRole)));

router.patch('/profile', protect, async (req, res) => {
  const { name, username } = req.body || {};
  const user = await User.findOne({ _id: req.user._id, tenant: req.user.tenant }).select('+password');
  if (!user) return res.status(401).json({ message: 'Account not available' });
  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) return res.status(400).json({ message: 'Name must be between 2 and 80 characters' });
    user.name = name.trim();
  }
  if (username !== undefined) {
    if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only the shop owner can change login IDs' });
    if (typeof username !== 'string' || username.trim().length < 3 || username.trim().length > 40) return res.status(400).json({ message: 'Username must be between 3 and 40 characters' });
    user.username = username.trim().toLowerCase();
  }
  try {
    await user.save();
    res.json(await shape(user, req.customRole));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'That username is already in use' });
    throw e;
  }
});

router.post('/change-password', protect, async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only the shop owner can change passwords' });
  const { currentPassword, newPassword } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 12) return res.status(400).json({ message: 'New password needs at least 12 characters' });
  const user = await User.findById(req.user._id).select('+password');
  if (!user) return res.status(401).json({ message: 'Account not available' });
  if (!(await user.matchPassword(currentPassword || ''))) return res.status(400).json({ message: 'Current password is incorrect' });
  user.password = newPassword;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  const updated = await shape(user, req.customRole);
  res.json({ token: passwordToken(user), user: updated, message: 'Password updated' });
});

export default router;
