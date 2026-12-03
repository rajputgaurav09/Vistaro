import jwt from 'jsonwebtoken';
import { CONFIG } from '../config.js';
import { prisma } from '../db/prisma.js';
import { mapOrganisation, resolveUserRole } from '../db/mappers.js';

export async function loadUserContext(userId, preferredOrgId = null) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      organisation: true,
      memberships: {
        include: { org: true },
        orderBy: { joinedAt: 'asc' }
      }
    }
  });
  if (!user) return null;

  let activeOrg = null;
  if (preferredOrgId) {
    const member = user.memberships.find(m => m.orgId === preferredOrgId);
    if (member) {
      activeOrg = member.org;
    } else if (user.organisation && user.organisation.id === preferredOrgId) {
      activeOrg = user.organisation;
    }
  }
  if (!activeOrg) {
    activeOrg = user.organisation || user.memberships[0]?.org || null;
  }

  const resolvedRole = resolveUserRole(user, activeOrg);
  const memberships = user.memberships.map(m => ({
    id: m.id,
    role: String(m.role).toLowerCase(),
    organisation_id: m.orgId,
    organisation: mapOrganisation(m.org)
  }));

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: resolvedRole,
    organisation_id: activeOrg?.id || user.organisationId || null,
    title: user.title || '',
    phone: user.phone || '',
    organisation: mapOrganisation(activeOrg),
    memberships
  };
}

const extractToken = (req) => {
  const authHeader = req.headers['authorization'];
  let token = authHeader && authHeader.split(' ')[1];
  if (!token && req.cookies) {
    token = req.cookies.vistaro_token || req.cookies.token;
  }
  return token || null;
};

export const authenticateToken = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication token required' });
  }

  try {
    const decoded = jwt.verify(token, CONFIG.JWT_SECRET);
    const userCtx = await loadUserContext(decoded.id, decoded.organisation_id);

    if (!userCtx) {
      return res.status(401).json({ error: 'User account no longer exists' });
    }

    req.user = userCtx;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired session token' });
  }
};

export const optionalAuth = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, CONFIG.JWT_SECRET);
    req.user = await loadUserContext(decoded.id, decoded.organisation_id);
  } catch {
    req.user = null;
  }
  next();
};

export const requireRole = (allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (req.user.role === 'admin') {
      return next();
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access restricted. Your role '${req.user.role}' is not authorized for this resource.`
      });
    }

    next();
  };
};

export const logAudit = async (actorId, actorName, action, entityType, entityId, metadata = {}) => {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: actorId || 'system',
        actorName: actorName || null,
        action,
        entity: entityType,
        entityId,
        metadata
      }
    });
  } catch (err) {
    console.error('Audit logging error:', err);
  }
};
