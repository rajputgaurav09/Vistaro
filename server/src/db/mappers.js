export const parseRequirements = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  const trimmed = String(raw).trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fallback to delimiter split
    }
  }
  return trimmed
    .split(/[;\n]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .map((title, idx) => ({ id: `req-${idx + 1}`, title, mandatory: true }));
};

export const serializeRequirements = (reqs) => {
  if (!reqs) return '';
  if (Array.isArray(reqs)) return JSON.stringify(reqs);
  return String(reqs);
};

export const toOppTypeEnum = (type) => {
  const val = String(type || 'tender').toUpperCase();
  const valid = ['TENDER', 'RFP', 'RFQ', 'VENDOR_ENQUIRY', 'EVENT_REQUIREMENT', 'SERVICE_REQUEST'];
  return valid.includes(val) ? val : 'TENDER';
};

export const toOppStatusEnum = (status) => {
  const val = String(status || 'published').toUpperCase();
  const valid = ['DRAFT', 'PUBLISHED', 'CLOSED', 'UNDER_REVIEW', 'AWARDED'];
  return valid.includes(val) ? val : 'PUBLISHED';
};

export const toOrgTypeEnum = (roleOrType) => {
  const val = String(roleOrType || 'vendor').toLowerCase();
  if (val.includes('institution') || val.includes('university') || val.includes('corporate') || val.includes('foundation') || val.includes('festival') || val.includes('government')) {
    return 'INSTITUTION';
  }
  if (val === 'customer' || val === 'service_customer') return 'CUSTOMER';
  if (val === 'admin') return 'ADMIN';
  return 'VENDOR';
};

export const resolveUserRole = (user, activeOrg = null) => {
  if (!user) return null;
  if (user.role === 'ADMIN' || user.accountRole === 'admin') return 'admin';
  if (activeOrg?.type) {
    const t = String(activeOrg.type).toLowerCase();
    if (t === 'institution') return 'institution';
    if (t === 'vendor') return 'vendor';
    if (t === 'customer') return 'service_customer';
    if (t === 'admin') return 'admin';
  }
  if (user.accountRole) return user.accountRole;
  return 'vendor';
};

export const mapOrganisation = (org) => {
  if (!org) return null;
  return {
    id: org.id,
    name: org.name,
    type: String(org.type || 'VENDOR').toLowerCase(),
    registration_number: org.registrationNumber || '',
    address: org.address || '',
    city: org.city || '',
    state: org.state || '',
    website: org.website || '',
    logo: org.logo || '',
    verified: Boolean(org.verified),
    created_at: org.createdAt?.toISOString?.() || org.createdAt
  };
};

export const mapPortfolioItem = (item) => {
  if (!item) return null;
  return {
    id: item.id,
    vendor_id: item.vendorProfileId,
    title: item.title,
    category: item.category,
    client_name: item.clientName || '',
    year: item.year || '',
    description: item.description || '',
    images: item.images || [],
    tags: item.tags || [],
    link: item.link || '',
    created_at: item.createdAt?.toISOString?.() || item.createdAt
  };
};

export const mapVendorProfile = (vp, org = null, portfolio = null) => {
  if (!vp) return null;
  const mapped = {
    id: vp.id,
    organisation_id: vp.orgId,
    business_name: vp.businessName || org?.name || '',
    tagline: vp.tagline || '',
    service_categories: vp.categories || [],
    service_areas: vp.serviceAreas || [],
    description: vp.description || '',
    capacity: vp.capacity || '',
    experience: vp.experience || '',
    experience_years: vp.experienceYears ?? 1,
    contact_preferences: vp.contactPreferences || { email: true, in_app: true },
    verified_status: vp.verifiedStatus || 'Unverified',
    rating: vp.rating ?? 5.0,
    completed_projects_count: vp.completedProjectsCount ?? 0,
    certifications: vp.certifications || [],
    is_public: vp.isPublic ?? true,
    created_at: vp.createdAt?.toISOString?.() || vp.createdAt,
    updated_at: vp.updatedAt?.toISOString?.() || vp.updatedAt
  };
  if (org) mapped.organisation = mapOrganisation(org);
  if (portfolio) mapped.portfolio = portfolio.map(mapPortfolioItem);
  return mapped;
};

export const mapOpportunity = (opp, extras = {}) => {
  if (!opp) return null;
  return {
    id: opp.id,
    organisation_id: opp.orgId,
    organisation_name: opp.organisationName || opp.org?.name || '',
    title: opp.title,
    category: opp.category,
    type: String(opp.type || 'TENDER').toLowerCase(),
    scope: opp.scope,
    quantities: opp.quantities || '',
    location: opp.location,
    budget_min: opp.budgetMin ?? 0,
    budget_max: opp.budgetMax ?? 0,
    currency: opp.currency || 'INR',
    is_budget_disclosed: opp.isBudgetDisclosed ?? true,
    publish_date: opp.publishDate?.toISOString?.() || opp.publishDate,
    submission_deadline: opp.deadline?.toISOString?.() || opp.deadline,
    event_date: opp.eventDate || '',
    requirements: parseRequirements(opp.requirements),
    attachments: Array.isArray(opp.attachments) ? opp.attachments : [],
    contact_details: opp.contactDetails || '',
    status: String(opp.status || 'PUBLISHED').toLowerCase(),
    visibility: opp.visibility || 'PUBLIC',
    proposals_count: opp.proposalsCount ?? 0,
    created_at: opp.createdAt?.toISOString?.() || opp.createdAt,
    updated_at: opp.updatedAt?.toISOString?.() || opp.updatedAt,
    ...(opp.org ? { organisation: mapOrganisation(opp.org) } : {}),
    ...extras
  };
};

export const mapInvitation = (inv) => {
  if (!inv) return null;
  const mapped = {
    id: inv.id,
    opportunity_id: inv.opportunityId,
    vendor_organisation_id: inv.vendorOrganisationId,
    invited_email: inv.invitedEmail,
    status: inv.status,
    notes: inv.notes || '',
    invited_at: inv.invitedAt?.toISOString?.() || inv.invitedAt,
    revoked_at: inv.revokedAt?.toISOString?.() || inv.revokedAt || null
  };
  if (inv.vendorOrganisation) {
    mapped.vendor_organisation = mapOrganisation(inv.vendorOrganisation);
    if (inv.vendorOrganisation.vendorProfile) {
      mapped.vendor_profile = mapVendorProfile(inv.vendorOrganisation.vendorProfile, inv.vendorOrganisation);
    }
  }
  return mapped;
};

export const mapEvaluation = (ev) => {
  if (!ev) return null;
  return {
    id: ev.id,
    proposal_id: ev.proposalId,
    reviewer_user_id: ev.reviewerUserId,
    criteria_scores: ev.criteriaScores || {},
    total_score: ev.totalScore,
    notes: ev.notes || '',
    status: ev.status,
    evaluated_at: ev.evaluatedAt?.toISOString?.() || ev.evaluatedAt
  };
};

export const mapProposal = (p, extras = {}) => {
  if (!p) return null;
  return {
    id: p.id,
    opportunity_id: p.opportunityId,
    vendor_organisation_id: p.vendorOrganisationId,
    vendor_user_id: p.vendorUserId,
    vendor_name: p.vendorName,
    quote_amount: p.quoteAmount,
    currency: p.currency || 'INR',
    delivery_timeline: p.deliveryTimeline,
    proposal_summary: p.proposalSummary,
    breakdown: Array.isArray(p.breakdown) ? p.breakdown : [],
    status: p.status,
    readiness_score: p.readinessScore,
    clarification_threads: Array.isArray(p.clarificationThreads) ? p.clarificationThreads : [],
    institution_notes: p.institutionNotes || '',
    decision_reason: p.decisionReason || '',
    submitted_at: p.submittedAt?.toISOString?.() || p.submittedAt,
    created_at: p.createdAt?.toISOString?.() || p.createdAt,
    updated_at: p.updatedAt?.toISOString?.() || p.updatedAt,
    ...extras
  };
};

export const mapReadiness = (r) => {
  if (!r) return null;
  return {
    id: r.id,
    opportunity_id: r.opportunityId,
    vendor_id: r.vendorOrganisationId,
    vendor_organisation_id: r.vendorOrganisationId,
    checklist_items: Array.isArray(r.checklistItems) ? r.checklistItems : [],
    overall_readiness_pct: r.overallReadinessPct ?? 0,
    updated_at: r.updatedAt?.toISOString?.() || r.updatedAt
  };
};

export const mapEnquiry = (e, senderOrg = null) => {
  if (!e) return null;
  return {
    id: e.id,
    sender_organisation_id: e.senderOrganisationId,
    sender_user_id: e.senderUserId,
    sender_name: e.senderName,
    vendor_organisation_id: e.vendorOrganisationId,
    subject: e.subject,
    message: e.message,
    requirements: e.requirements || '',
    budget_range: e.budgetRange || '',
    needed_by: e.neededBy || '',
    status: e.status,
    responses: Array.isArray(e.responses) ? e.responses : [],
    created_at: e.createdAt?.toISOString?.() || e.createdAt,
    updated_at: e.updatedAt?.toISOString?.() || e.updatedAt,
    ...(e.vendorOrganisation ? { vendor_organisation: mapOrganisation(e.vendorOrganisation) } : {}),
    ...(senderOrg ? { sender_organisation: mapOrganisation(senderOrg) } : {})
  };
};

export const mapServiceCatalog = (s) => {
  if (!s) return null;
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    tagline: s.tagline || '',
    description: s.description,
    indicative_process: s.indicativeProcess || [],
    scope_boundaries: s.scopeBoundaries || [],
    key_fields: s.keyFields || [],
    icon: s.icon || '',
    accent_color: s.accentColor || ''
  };
};

export const mapServiceQuote = (q) => {
  if (!q) return null;
  return {
    id: q.id,
    service_request_id: q.serviceRequestId,
    scope: q.scope,
    deliverables: q.deliverables || [],
    timeline: q.timeline,
    exclusions: q.exclusions || '',
    price: q.price,
    currency: q.currency || 'INR',
    validity_date: q.validityDate,
    status: q.status,
    sent_at: q.sentAt?.toISOString?.() || q.sentAt,
    accepted_at: q.acceptedAt?.toISOString?.() || q.acceptedAt || null,
    decline_reason: q.declineReason || ''
  };
};

export const mapServiceMilestone = (m) => {
  if (!m) return null;
  return {
    id: m.id,
    service_request_id: m.serviceRequestId,
    title: m.title,
    description: m.description || '',
    due_date: m.dueDate || '',
    status: m.status,
    completed_at: m.completedAt?.toISOString?.() || m.completedAt || null
  };
};

export const mapServiceRequest = (sr) => {
  if (!sr) return null;
  return {
    id: sr.id,
    customer_user_id: sr.customerUserId,
    customer_name: sr.customerName,
    customer_email: sr.customerEmail,
    customer_phone: sr.customerPhone || '',
    service_type: sr.serviceType,
    service_slug: sr.serviceSlug,
    brief_details: sr.briefDetails,
    target_audience: sr.targetAudience || '',
    preferred_dates: sr.preferredDates || '',
    location: sr.location || '',
    budget_range: sr.budgetRange || '',
    assets_link: sr.assetsLink || '',
    additional_notes: sr.additionalNotes || '',
    status: sr.status,
    assigned_to_user_id: sr.assignedToUserId || null,
    assigned_to_name: sr.assignedToName || 'Unassigned',
    admin_notes: sr.adminNotes || '',
    created_at: sr.createdAt?.toISOString?.() || sr.createdAt,
    updated_at: sr.updatedAt?.toISOString?.() || sr.updatedAt,
    ...(sr.quote !== undefined ? { quote: mapServiceQuote(sr.quote) } : {}),
    ...(sr.milestones !== undefined ? { milestones: sr.milestones.map(mapServiceMilestone) } : {})
  };
};

export const mapTask = (t) => {
  if (!t) return null;
  return {
    id: t.id,
    user_id: t.userId,
    title: t.title,
    due_date: t.dueDate?.toISOString?.() || t.dueDate,
    status: t.status,
    priority: t.priority,
    related_type: t.relatedType || null,
    related_id: t.relatedId || null,
    created_at: t.createdAt?.toISOString?.() || t.createdAt
  };
};

export const mapNotification = (n) => {
  if (!n) return null;
  return {
    id: n.id,
    user_id: n.userId,
    title: n.title,
    message: n.message,
    type: n.type,
    read: Boolean(n.read),
    link: n.link || null,
    created_at: n.createdAt?.toISOString?.() || n.createdAt
  };
};

export const mapAuditLog = (a) => {
  if (!a) return null;
  return {
    id: a.id,
    actor_id: a.actorId,
    actor_name: a.actorName || '',
    action: a.action,
    entity_type: a.entity,
    entity_id: a.entityId,
    metadata: a.metadata || {},
    timestamp: a.createdAt?.toISOString?.() || a.createdAt
  };
};
