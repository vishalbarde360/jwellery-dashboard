import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import CustomRole from '../models/CustomRole.js';
import { can, ROLES } from '../config/permissions.js';
import { tenantStore } from '../config/tenantContext.js';

export const protect = async (req, res, next) => {
  let user;
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!token) return res.status(401).json({ message: 'Please sign in' });
    const { id, version = 0 } = jwt.verify(token, process.env.JWT_SECRET);
    user = await User.findById(id);
    if (!user || !user.active) return res.status(401).json({ message: 'Account not available' });
    if (Number(version) !== Number(user.tokenVersion || 0)) return res.status(401).json({ message: 'Session expired, please sign in again' });
  } catch {
    return res.status(401).json({ message: 'Session expired, please sign in again' });
  }

  // Everything after this point can only see this user's retailer. Custom role
  // permissions are loaded from that retailer's database on every request.
  const context = { tenantId: user.tenant };
  return tenantStore.run(context, async () => {
    const customRole = ROLES.includes(user.role)
      ? null
      : await CustomRole.findOne({ key: user.role, active: true }).lean();
    if (!ROLES.includes(user.role) && !customRole) return res.status(401).json({ message: 'This account role is no longer available' });
    if (customRole) {
      context.customRoleKey = customRole.key;
      context.customPermissions = customRole.permissions;
    }
    req.user = user;
    req.customRole = customRole;
    if (user.mustChangePassword && !(req.method === 'GET' && req.path === '/me') && !(req.method === 'POST' && req.path === '/change-password')) {
      return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Change your temporary password before continuing' });
    }
    return next();
  });
};

export const need = (perm) => (req, res, next) =>
  can(req.user.role, perm) ? next() : res.status(403).json({ message: `You don't have permission: ${perm}` });

export const needAny = (...perms) => (req, res, next) =>
  perms.some((p) => can(req.user.role, p)) ? next() : res.status(403).json({ message: "You don't have permission for this" });
