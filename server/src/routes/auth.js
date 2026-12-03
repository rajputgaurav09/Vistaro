import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { CONFIG } from '../config.js';
import { prisma } from '../db/prisma.js';
import { authenticateToken, loadUserContext } from '../middleware/auth.js';
import { validateRequest, registerSchema, loginSchema, addOrganisationSchema } from '../middleware/validate.js';
import { mapVendorProfile, toOrgTypeEnum } from '../db/mappers.js';

const router = express.Router();

const getCookieOptions = () => {
  const isProd = CONFIG.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
};

const setAuthCookie = (res, token) => {
  res.cookie('vistaro_token', token, getCookieOptions());
};

const createToken = (userCtx) => {
  return jwt.sign(
    {
      id: userCtx.id,
      email: userCtx.email,
      role: userCtx.role,
      organisation_id: userCtx.organisation_id
    },
    CONFIG.JWT_SECRET,
    { expiresIn: CONFIG.JWT_EXPIRES_IN }
  );
};

// GET /api/v1/auth/demo-users - Pre-seeded demo personas (disabled in production)
router.get('/demo-users', async (req, res, next) => {
  if (CONFIG.NODE_ENV === 'production') {
    return res.status(403).json({ error: 'Demo personas are disabled in production.' });
  }
  try {
    const users = await prisma.user.findMany({
      where: {
        email: {
          in: [
            'buyer@delhi-tech.edu',
            'events@zenithsummit.org',
            'contact@apexaudio.com',
            'orders@royalfeast.in',
            'hello@starlightmedia.com',
            'festhead@pulsecampus.org',
            'admin@vistaro.com'
          ]
        }
      },
      include: {
        organisation: true,
        memberships: { include: { org: true } }
      },
      orderBy: { createdAt: 'asc' }
    });

    const mapped = await Promise.all(users.map(u => loadUserContext(u.id)));
    res.json({
      demo_users: mapped.filter(Boolean).map(u => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        title: u.title,
        organisation_id: u.organisation_id,
        organisation_name: u.organisation?.name || ''
      }))
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/auth/switch-demo - Switch active session immediately in dev/test only
router.post('/switch-demo', async (req, res, next) => {
  if (CONFIG.NODE_ENV === 'production') {
    return res.status(403).json({ error: 'Demo role switching is disabled in production.' });
  }
  try {
    const { userId } = req.body;
    const userCtx = await loadUserContext(userId);
    if (!userCtx) {
      return res.status(404).json({ error: 'Demo user not found' });
    }

    const token = createToken(userCtx);
    setAuthCookie(res, token);

    res.json({
      message: `Logged in as ${userCtx.name} (${userCtx.role})`,
      token,
      user: userCtx
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/auth/register
router.post('/register', validateRequest(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password, role, organisationName, organisationType, phone, title } = req.validatedBody;
    const normalizedEmail = email.toLowerCase().trim();

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in to access your workspace or add a vendor organisation.',
        code: 'EMAIL_ALREADY_EXISTS'
      });
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);
    const orgEnumType = toOrgTypeEnum(role);

    const createdUserId = await prisma.$transaction(async (tx) => {
      let orgId = null;
      const trimmedOrg = organisationName ? organisationName.trim() : '';

      if (trimmedOrg) {
        const newOrg = await tx.organisation.create({
          data: {
            name: trimmedOrg,
            type: orgEnumType,
            verified: false
          }
        });
        orgId = newOrg.id;

        if (role === 'vendor') {
          await tx.vendorProfile.create({
            data: {
              orgId: newOrg.id,
              businessName: trimmedOrg,
              tagline: 'Professional Service Provider',
              categories: organisationType ? [organisationType] : [],
              serviceAreas: [],
              description: '',
              capacity: 'Self-reported capacity',
              experience: '1 year',
              experienceYears: 1,
              contactPreferences: { email: true, in_app: true },
              verifiedStatus: 'Unverified New Partner',
              rating: 5.0,
              completedProjectsCount: 0,
              certifications: []
            }
          });
        }
      }

      const newUser = await tx.user.create({
        data: {
          name: name.trim(),
          email: normalizedEmail,
          passwordHash,
          role: 'USER',
          accountRole: role,
          organisationId: orgId,
          phone: phone || '',
          title: title || ''
        }
      });

      if (orgId) {
        await tx.organisationMember.create({
          data: {
            userId: newUser.id,
            orgId,
            role: 'OWNER'
          }
        });
      }

      return newUser.id;
    });

    const userCtx = await loadUserContext(createdUserId);
    const token = createToken(userCtx);
    setAuthCookie(res, token);

    res.status(201).json({
      message: 'Account created successfully',
      token,
      user: userCtx
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.',
        code: 'EMAIL_ALREADY_EXISTS'
      });
    }
    next(err);
  }
});

// POST /api/v1/auth/organisations - Authenticated user adds an additional vendor or institution organisation
router.post('/organisations', authenticateToken, validateRequest(addOrganisationSchema), async (req, res, next) => {
  try {
    const { organisationName, role, organisationType } = req.validatedBody;
    const trimmedOrg = organisationName.trim();
    const orgEnumType = toOrgTypeEnum(role);

    const existingMembership = await prisma.organisationMember.findFirst({
      where: {
        userId: req.user.id,
        org: {
          name: { equals: trimmedOrg, mode: 'insensitive' },
          type: orgEnumType
        }
      }
    });

    if (existingMembership) {
      return res.status(409).json({
        error: `You already manage a ${role} organisation named "${trimmedOrg}".`,
        code: 'DUPLICATE_ORGANISATION'
      });
    }

    const newOrg = await prisma.$transaction(async (tx) => {
      const createdOrg = await tx.organisation.create({
        data: {
          name: trimmedOrg,
          type: orgEnumType,
          verified: false
        }
      });

      await tx.organisationMember.create({
        data: {
          userId: req.user.id,
          orgId: createdOrg.id,
          role: 'OWNER'
        }
      });

      if (role === 'vendor') {
        await tx.vendorProfile.create({
          data: {
            orgId: createdOrg.id,
            businessName: trimmedOrg,
            tagline: 'Professional Service Provider',
            categories: organisationType ? [organisationType] : [],
            serviceAreas: [],
            description: '',
            capacity: 'Self-reported capacity',
            experience: '1 year',
            experienceYears: 1,
            contactPreferences: { email: true, in_app: true },
            verifiedStatus: 'Unverified New Partner',
            rating: 5.0,
            completedProjectsCount: 0,
            certifications: []
          }
        });
      }

      return createdOrg;
    });

    const userCtx = await loadUserContext(req.user.id, newOrg.id);
    const token = createToken(userCtx);
    setAuthCookie(res, token);

    res.status(201).json({
      message: `${role === 'vendor' ? 'Vendor' : 'Institution'} organisation "${trimmedOrg}" added to your account.`,
      token,
      user: userCtx
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      return res.status(409).json({
        error: 'This organisation membership already exists on your account.',
        code: 'DUPLICATE_ORGANISATION'
      });
    }
    next(err);
  }
});

// POST /api/v1/auth/login
router.post('/login', validateRequest(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.validatedBody;
    const normalizedEmail = email.toLowerCase().trim();

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const userCtx = await loadUserContext(user.id);
    const token = createToken(userCtx);
    setAuthCookie(res, token);

    res.json({
      token,
      user: userCtx
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/auth/switch-organisation - Switch between authorised vendor/institution workspaces
router.post('/switch-organisation', authenticateToken, async (req, res, next) => {
  try {
    const { organisation_id } = req.body;
    if (!organisation_id) {
      return res.status(400).json({ error: 'organisation_id is required' });
    }

    const membership = await prisma.organisationMember.findUnique({
      where: {
        userId_orgId: {
          userId: req.user.id,
          orgId: organisation_id
        }
      }
    });

    if (!membership && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not a member of the requested organisation.' });
    }

    const userCtx = await loadUserContext(req.user.id, organisation_id);
    const token = createToken(userCtx);
    setAuthCookie(res, token);

    res.json({
      message: `Switched active workspace to ${userCtx.organisation?.name || organisation_id}`,
      token,
      user: userCtx
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/auth/me
router.get('/me', authenticateToken, async (req, res, next) => {
  try {
    let vendorProfile = null;
    if (req.user.role === 'vendor' && req.user.organisation_id) {
      const vp = await prisma.vendorProfile.findUnique({
        where: { orgId: req.user.organisation_id }
      });
      if (vp) vendorProfile = mapVendorProfile(vp, req.user.organisation);
    }

    res.json({
      user: {
        ...req.user,
        vendor_profile: vendorProfile
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/auth/logout
router.post('/logout', (req, res) => {
  const { httpOnly, secure, sameSite } = getCookieOptions();
  res.clearCookie('vistaro_token', { httpOnly, secure, sameSite });
  res.json({ message: 'Logged out successfully' });
});

export default router;
