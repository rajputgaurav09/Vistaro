import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, optionalAuth, requireRole, logAudit } from '../middleware/auth.js';
import { mapPortfolioItem, mapVendorProfile } from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/vendors - Public search & directory
router.get('/', async (req, res, next) => {
  try {
    const { search, category, location, verified } = req.query;

    let profiles = await prisma.vendorProfile.findMany({
      where: { isPublic: true },
      include: {
        org: true,
        portfolioItems: { orderBy: { createdAt: 'desc' } }
      },
      orderBy: { rating: 'desc' }
    });

    if (search) {
      const q = search.toLowerCase();
      profiles = profiles.filter(p =>
        (p.businessName || p.org?.name || '').toLowerCase().includes(q) ||
        (p.tagline || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        p.categories.some(cat => cat.toLowerCase().includes(q))
      );
    }

    if (category && category !== 'all') {
      profiles = profiles.filter(p =>
        p.categories.some(cat => cat.toLowerCase().includes(category.toLowerCase()))
      );
    }

    if (location && location !== 'all') {
      const locLower = location.toLowerCase();
      profiles = profiles.filter(p =>
        p.serviceAreas.some(area => area.toLowerCase().includes(locLower))
      );
    }

    if (verified === 'true') {
      profiles = profiles.filter(p => p.verifiedStatus?.includes('Verified'));
    }

    const enriched = profiles.map(profile => ({
      ...mapVendorProfile(profile, profile.org),
      portfolio_sample: profile.portfolioItems.slice(0, 2).map(mapPortfolioItem),
      total_portfolio_items: profile.portfolioItems.length
    }));

    res.json({ vendors: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/vendors/me - Current user's own vendor profile
router.get('/me', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    if (!req.user.organisation_id) {
      return res.status(404).json({ error: 'Vendor profile not initialized for this account' });
    }
    const profile = await prisma.vendorProfile.findUnique({
      where: { orgId: req.user.organisation_id },
      include: {
        org: true,
        portfolioItems: { orderBy: { createdAt: 'desc' } }
      }
    });
    if (!profile) {
      return res.status(404).json({ error: 'Vendor profile not initialized for this account' });
    }

    res.json({
      profile: mapVendorProfile(profile, profile.org, profile.portfolioItems)
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/vendors/me - Update own vendor profile
router.patch('/me', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    if (!req.user.organisation_id) {
      return res.status(400).json({ error: 'Vendor organisation required' });
    }

    const {
      business_name,
      tagline,
      service_categories,
      service_areas,
      description,
      capacity,
      experience_years,
      contact_preferences,
      certifications
    } = req.body;

    const existing = await prisma.vendorProfile.findUnique({
      where: { orgId: req.user.organisation_id }
    });

    const data = {};
    if (business_name !== undefined) data.businessName = business_name;
    if (tagline !== undefined) data.tagline = tagline;
    if (service_categories !== undefined) data.categories = service_categories;
    if (service_areas !== undefined) data.serviceAreas = service_areas;
    if (description !== undefined) data.description = description;
    if (capacity !== undefined) data.capacity = capacity;
    if (experience_years !== undefined) {
      data.experienceYears = Number(experience_years);
      data.experience = `${Number(experience_years)} years`;
    }
    if (contact_preferences !== undefined) data.contactPreferences = contact_preferences;
    if (certifications !== undefined) data.certifications = certifications;

    let updatedProfile;
    if (existing) {
      updatedProfile = await prisma.vendorProfile.update({
        where: { id: existing.id },
        data,
        include: { org: true, portfolioItems: true }
      });
    } else {
      updatedProfile = await prisma.vendorProfile.create({
        data: {
          orgId: req.user.organisation_id,
          businessName: business_name || req.user.organisation?.name || req.user.name,
          tagline: tagline || '',
          categories: service_categories || [],
          serviceAreas: service_areas || [],
          description: description || '',
          capacity: capacity || '',
          experience: `${Number(experience_years) || 1} years`,
          experienceYears: Number(experience_years) || 1,
          contactPreferences: contact_preferences || { email: true, in_app: true },
          verifiedStatus: 'Unverified New Partner',
          rating: 5.0,
          completedProjectsCount: 0,
          certifications: certifications || []
        },
        include: { org: true, portfolioItems: true }
      });
    }

    await logAudit(req.user.id, req.user.name, 'VENDOR_PROFILE_UPDATED', 'vendor_profile', updatedProfile.id);

    res.json({
      message: 'Profile updated successfully',
      profile: mapVendorProfile(updatedProfile, updatedProfile.org, updatedProfile.portfolioItems)
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/vendors/me/portfolio - Add portfolio item
router.post('/me/portfolio', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const profile = await prisma.vendorProfile.findUnique({
      where: { orgId: req.user.organisation_id }
    });
    if (!profile) return res.status(404).json({ error: 'Vendor profile not found' });

    const { title, category, client_name, year, description, images, tags, link } = req.body;
    if (!title || !description) {
      return res.status(400).json({ error: 'Title and description are required for portfolio items' });
    }

    const newItem = await prisma.vendorPortfolioItem.create({
      data: {
        vendorProfileId: profile.id,
        title,
        category: category || 'Event Production',
        clientName: client_name || 'Confidential Client',
        year: year || '2026',
        description,
        images: images && images.length ? images : ['https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=800&q=80'],
        tags: tags || [],
        link: link || ''
      }
    });

    res.status(201).json({ message: 'Portfolio item added successfully', item: mapPortfolioItem(newItem) });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/vendors/:id - Public vendor profile detail
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const profile = await prisma.vendorProfile.findFirst({
      where: {
        OR: [
          { id: req.params.id },
          { orgId: req.params.id }
        ]
      },
      include: {
        org: true,
        portfolioItems: { orderBy: { createdAt: 'desc' } }
      }
    });

    if (!profile) {
      return res.status(404).json({ error: 'Vendor profile not found' });
    }

    res.json({
      vendor: mapVendorProfile(profile, profile.org, profile.portfolioItems)
    });
  } catch (err) {
    next(err);
  }
});

export default router;
