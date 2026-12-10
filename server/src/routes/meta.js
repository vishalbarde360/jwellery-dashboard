import { Router } from 'express';
import AuditLog from '../models/AuditLog.js';
import CustomRole from '../models/CustomRole.js';
import User from '../models/User.js';
import { protect, need } from '../middleware/auth.js';
import { CUSTOM_PERMISSION_CATALOG, PERMISSIONS, ROLE_INFO } from '../config/permissions.js';
import { SCOPE } from '../config/scope.js';
import { categoryList } from '../config/categories.js';

const router = Router();
router.use(protect);

router.get('/roles', async (_req, res) => {
  const customRoles = await CustomRole.find({ active: true }).sort({ name: 1 }).lean();
  const info = { ...ROLE_INFO };
  const permissions = { ...PERMISSIONS };
  for (const role of customRoles) {
    info[role.key] = { label: role.name, does: role.description || 'Custom role', cannot: 'Only the permissions selected for this role are available.' };
    permissions[role.key] = role.permissions;
  }
  res.json({ info, permissions, customRoles: customRoles.map(({ _id, key, name, description, permissions: perms }) => ({ _id, key, name, description, permissions: perms })), permissionCatalog: CUSTOM_PERMISSION_CATALOG });
});

const cleanPermissions = (permissions) => {
  if (!Array.isArray(permissions)) return null;
  const clean = [...new Set(permissions)];
  return clean.length === permissions.length && clean.every((p) => CUSTOM_PERMISSION_CATALOG.includes(p)) ? clean : null;
};

router.post('/roles', need('access.policy'), async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const permissions = cleanPermissions(req.body?.permissions);
  if (name.length < 2 || name.length > 40) return res.status(400).json({ message: 'Role name must be between 2 and 40 characters' });
  if (description.length > 180) return res.status(400).json({ message: 'Description must be 180 characters or fewer' });
  if (!permissions) return res.status(400).json({ message: 'Choose valid permissions for this role' });
  try {
    const role = new CustomRole({ name, nameKey: name.toLowerCase(), description, permissions });
    role.key = `custom_${role._id}`;
    await role.save();
    res.status(201).json({ _id: role._id, key: role.key, name: role.name, description: role.description, permissions: role.permissions });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'A role with that name already exists' });
    throw e;
  }
});

router.patch('/roles/:id', need('access.policy'), async (req, res) => {
  const role = await CustomRole.findById(req.params.id);
  if (!role) return res.status(404).json({ message: 'Custom role not found' });
  const patch = {};
  if (req.body?.name !== undefined) {
    if (typeof req.body.name !== 'string' || req.body.name.trim().length < 2 || req.body.name.trim().length > 40) return res.status(400).json({ message: 'Role name must be between 2 and 40 characters' });
    patch.name = req.body.name.trim();
    patch.nameKey = patch.name.toLowerCase();
  }
  if (req.body?.description !== undefined) {
    if (typeof req.body.description !== 'string' || req.body.description.trim().length > 180) return res.status(400).json({ message: 'Description must be 180 characters or fewer' });
    patch.description = req.body.description.trim();
  }
  if (req.body?.permissions !== undefined) {
    const permissions = cleanPermissions(req.body.permissions);
    if (!permissions) return res.status(400).json({ message: 'Choose valid permissions for this role' });
    patch.permissions = permissions;
  }
  Object.assign(role, patch);
  try {
    await role.save();
    res.json({ _id: role._id, key: role.key, name: role.name, description: role.description, permissions: role.permissions });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'A role with that name already exists' });
    throw e;
  }
});

router.delete('/roles/:id', need('access.policy'), async (req, res) => {
  const role = await CustomRole.findById(req.params.id).lean();
  if (!role) return res.status(404).json({ message: 'Custom role not found' });
  if (await User.exists({ tenant: req.user.tenant, role: role.key })) return res.status(409).json({ message: 'Reassign users from this role before deleting it' });
  await CustomRole.deleteOne({ _id: role._id });
  res.json({ ok: true });
});

router.get('/categories', (_req, res) => res.json(categoryList()));

router.get('/scope', (_req, res) => res.json(SCOPE));

router.get('/audit', need('audit.read'), async (req, res) => {
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = 50;
  const [rows, total] = await Promise.all([
    AuditLog.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('user', 'name role').lean(),
    AuditLog.countDocuments(),
  ]);
  res.json({ rows, total, page, pages: Math.ceil(total / limit) });
});

export default router;
