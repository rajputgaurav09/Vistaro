import '../src/config.js';
import { prisma } from '../src/db/prisma.js';
import { initialSeedData } from '../src/db/seedData.js';
import {
  serializeRequirements,
  toOppStatusEnum,
  toOppTypeEnum,
  toOrgTypeEnum
} from '../src/db/mappers.js';

async function safeSeed() {
  console.log('Starting non-destructive PostgreSQL data import...');

  // 1. Organisations (insert only if id not present)
  for (const org of initialSeedData.organisations) {
    const existing = await prisma.organisation.findUnique({ where: { id: org.id } });
    if (!existing) {
      await prisma.organisation.create({
        data: {
          id: org.id,
          name: org.name,
          type: toOrgTypeEnum(org.type),
          registrationNumber: org.registration_number || null,
          city: org.city || null,
          state: org.state || null,
          address: org.address || null,
          website: org.website || null,
          verified: Boolean(org.verified),
          createdAt: org.created_at ? new Date(org.created_at) : new Date()
        }
      });
    }
  }

  // 2. Users + OrganisationMembers (check by id OR email — never overwrite existing records)
  for (const u of initialSeedData.users) {
    const existingById = await prisma.user.findUnique({ where: { id: u.id } });
    const existingByEmail = await prisma.user.findUnique({ where: { email: u.email.toLowerCase() } });
    if (!existingById && !existingByEmail) {
      await prisma.user.create({
        data: {
          id: u.id,
          name: u.name,
          email: u.email.toLowerCase(),
          passwordHash: u.password_hash,
          role: u.role === 'admin' ? 'ADMIN' : 'USER',
          accountRole: u.role,
          organisationId: u.organisation_id || null,
          title: u.title || null,
          phone: u.phone || null,
          createdAt: u.created_at ? new Date(u.created_at) : new Date()
        }
      });
    }

    if (u.organisation_id) {
      const targetUser = existingById || existingByEmail || { id: u.id };
      const existingMember = await prisma.organisationMember.findUnique({
        where: { userId_orgId: { userId: targetUser.id, orgId: u.organisation_id } }
      });
      if (!existingMember) {
        await prisma.organisationMember.create({
          data: {
            userId: targetUser.id,
            orgId: u.organisation_id,
            role: 'OWNER'
          }
        });
      }
    }
  }

  // 3. Vendor Profiles
  for (const vp of initialSeedData.vendor_profiles) {
    const existing = await prisma.vendorProfile.findFirst({
      where: { OR: [{ id: vp.id }, { orgId: vp.organisation_id }] }
    });
    if (!existing) {
      await prisma.vendorProfile.create({
        data: {
          id: vp.id,
          orgId: vp.organisation_id,
          businessName: vp.business_name,
          tagline: vp.tagline || '',
          categories: vp.service_categories || [],
          serviceAreas: vp.service_areas || [],
          description: vp.description || '',
          capacity: vp.capacity || '',
          experience: `${vp.experience_years || 1} years`,
          experienceYears: vp.experience_years || 1,
          contactPreferences: vp.contact_preferences || { email: true, in_app: true },
          verifiedStatus: vp.verified_status || 'Unverified',
          rating: vp.rating ?? 5.0,
          completedProjectsCount: vp.completed_projects_count ?? 0,
          certifications: vp.certifications || [],
          isPublic: true,
          createdAt: vp.created_at ? new Date(vp.created_at) : new Date()
        }
      });
    }
  }

  // 4. Vendor Portfolio Items
  for (const item of initialSeedData.vendor_portfolio_items) {
    const existing = await prisma.vendorPortfolioItem.findUnique({ where: { id: item.id } });
    if (!existing) {
      const vp = await prisma.vendorProfile.findUnique({ where: { id: item.vendor_id } });
      if (vp) {
        await prisma.vendorPortfolioItem.create({
          data: {
            id: item.id,
            vendorProfileId: item.vendor_id,
            title: item.title,
            category: item.category,
            clientName: item.client_name || '',
            year: item.year || '',
            description: item.description || '',
            images: item.images || [],
            tags: item.tags || [],
            link: item.link || ''
          }
        });
      }
    }
  }

  // 5. Opportunity Categories
  for (const cat of initialSeedData.opportunity_categories) {
    const existing = await prisma.opportunityCategory.findFirst({
      where: { OR: [{ id: cat.id }, { slug: cat.slug }] }
    });
    if (!existing) {
      await prisma.opportunityCategory.create({
        data: { id: cat.id, name: cat.name, slug: cat.slug }
      });
    }
  }

  // 6. Opportunities
  for (const opp of initialSeedData.opportunities) {
    const existing = await prisma.opportunity.findUnique({ where: { id: opp.id } });
    if (!existing) {
      await prisma.opportunity.create({
        data: {
          id: opp.id,
          orgId: opp.organisation_id,
          organisationName: opp.organisation_name,
          title: opp.title,
          category: opp.category,
          type: toOppTypeEnum(opp.type),
          visibility: opp.visibility || 'PUBLIC',
          scope: opp.scope,
          quantities: opp.quantities || '',
          location: opp.location,
          budgetMin: opp.budget_min ?? 0,
          budgetMax: opp.budget_max ?? 0,
          currency: opp.currency || 'INR',
          isBudgetDisclosed: opp.is_budget_disclosed ?? true,
          publishDate: opp.publish_date ? new Date(opp.publish_date) : new Date(),
          deadline: new Date(opp.submission_deadline),
          eventDate: opp.event_date || '',
          requirements: serializeRequirements(opp.requirements),
          attachments: opp.attachments || [],
          contactDetails: opp.contact_details || '',
          status: toOppStatusEnum(opp.status),
          proposalsCount: opp.proposals_count ?? 0,
          createdAt: opp.created_at ? new Date(opp.created_at) : new Date()
        }
      });
    }
  }

  // 7. Tender Invitations
  for (const inv of initialSeedData.tender_invitations) {
    const existing = await prisma.tenderInvitation.findUnique({ where: { id: inv.id } });
    if (!existing) {
      await prisma.tenderInvitation.create({
        data: {
          id: inv.id,
          opportunityId: inv.opportunity_id,
          vendorOrganisationId: inv.vendor_organisation_id || null,
          invitedEmail: inv.invited_email.toLowerCase(),
          status: inv.status || 'INVITED',
          notes: inv.notes || '',
          invitedAt: inv.invited_at ? new Date(inv.invited_at) : new Date()
        }
      });
    }
  }

  // 8. Saved Opportunities
  for (const s of initialSeedData.saved_opportunities) {
    const existing = await prisma.savedOpportunity.findUnique({
      where: { userId_oppId: { userId: s.user_id, oppId: s.opportunity_id } }
    });
    if (!existing) {
      await prisma.savedOpportunity.create({
        data: {
          userId: s.user_id,
          oppId: s.opportunity_id,
          notes: s.notes || '',
          createdAt: s.saved_at ? new Date(s.saved_at) : new Date()
        }
      });
    }
  }

  // 9. Proposals
  for (const p of initialSeedData.proposals) {
    const existing = await prisma.proposal.findUnique({ where: { id: p.id } });
    if (!existing) {
      await prisma.proposal.create({
        data: {
          id: p.id,
          opportunityId: p.opportunity_id,
          vendorOrganisationId: p.vendor_organisation_id,
          vendorUserId: p.vendor_user_id,
          vendorName: p.vendor_name,
          quoteAmount: p.quote_amount,
          currency: p.currency || 'INR',
          deliveryTimeline: p.delivery_timeline,
          proposalSummary: p.proposal_summary,
          breakdown: p.breakdown || [],
          status: p.status || 'submitted',
          readinessScore: p.readiness_score ?? 90,
          submittedAt: p.submitted_at ? new Date(p.submitted_at) : new Date(),
          clarificationThreads: p.clarification_threads || [],
          institutionNotes: p.institution_notes || '',
          createdAt: p.created_at ? new Date(p.created_at) : new Date()
        }
      });
    }
  }

  // 10. Readiness Assessments
  for (const r of initialSeedData.readiness_assessments) {
    const existing = await prisma.readinessAssessment.findUnique({
      where: {
        opportunityId_vendorOrganisationId: {
          opportunityId: r.opportunity_id,
          vendorOrganisationId: r.vendor_id
        }
      }
    });
    if (!existing) {
      await prisma.readinessAssessment.create({
        data: {
          id: r.id,
          opportunityId: r.opportunity_id,
          vendorOrganisationId: r.vendor_id,
          overallReadinessPct: r.overall_readiness_pct ?? 0,
          checklistItems: r.checklist_items || []
        }
      });
    }
  }

  // 11. Evaluations
  for (const ev of initialSeedData.evaluations) {
    const existing = await prisma.evaluation.findUnique({ where: { id: ev.id } });
    if (!existing) {
      await prisma.evaluation.create({
        data: {
          id: ev.id,
          proposalId: ev.proposal_id,
          reviewerUserId: ev.reviewer_user_id,
          criteriaScores: ev.criteria_scores || {},
          totalScore: ev.total_score,
          notes: ev.notes || '',
          status: ev.status || 'in_review',
          evaluatedAt: ev.evaluated_at ? new Date(ev.evaluated_at) : new Date()
        }
      });
    }
  }

  // 12. Vendor Enquiries
  for (const e of initialSeedData.vendor_enquiries) {
    const existing = await prisma.vendorEnquiry.findUnique({ where: { id: e.id } });
    if (!existing) {
      await prisma.vendorEnquiry.create({
        data: {
          id: e.id,
          senderOrganisationId: e.sender_organisation_id,
          senderUserId: e.sender_user_id,
          senderName: e.sender_name,
          vendorOrganisationId: e.vendor_organisation_id,
          subject: e.subject,
          message: e.message,
          budgetRange: e.budget_range || '',
          neededBy: e.needed_by || '',
          status: e.status || 'open',
          responses: e.responses || [],
          createdAt: e.created_at ? new Date(e.created_at) : new Date()
        }
      });
    }
  }

  // 13. Service Catalog
  for (const s of initialSeedData.service_catalog) {
    const existing = await prisma.serviceCatalog.findFirst({
      where: { OR: [{ id: s.id }, { slug: s.slug }] }
    });
    if (!existing) {
      await prisma.serviceCatalog.create({
        data: {
          id: s.id,
          slug: s.slug,
          name: s.name,
          tagline: s.tagline || '',
          description: s.description,
          indicativeProcess: s.indicative_process || [],
          scopeBoundaries: s.scope_boundaries || [],
          keyFields: s.key_fields || [],
          icon: s.icon || '',
          accentColor: s.accent_color || ''
        }
      });
    }
  }

  // 14. Service Requests
  for (const sr of initialSeedData.service_requests) {
    const existing = await prisma.serviceRequest.findUnique({ where: { id: sr.id } });
    if (!existing) {
      await prisma.serviceRequest.create({
        data: {
          id: sr.id,
          customerUserId: sr.customer_user_id,
          customerName: sr.customer_name,
          customerEmail: sr.customer_email,
          customerPhone: sr.customer_phone || '',
          serviceType: sr.service_type,
          serviceSlug: sr.service_slug,
          briefDetails: sr.brief_details,
          targetAudience: sr.target_audience || '',
          preferredDates: sr.preferred_dates || '',
          location: sr.location || '',
          budgetRange: sr.budget_range || '',
          assetsLink: sr.assets_link || '',
          status: sr.status || 'submitted',
          assignedToUserId: sr.assigned_to_user_id || null,
          assignedToName: sr.assigned_to_name || 'Unassigned',
          createdAt: sr.created_at ? new Date(sr.created_at) : new Date(),
          updatedAt: sr.updated_at ? new Date(sr.updated_at) : new Date()
        }
      });
    }
  }

  // 15. Service Quotes
  for (const sq of initialSeedData.service_quotes) {
    const existing = await prisma.serviceQuote.findFirst({
      where: { OR: [{ id: sq.id }, { serviceRequestId: sq.service_request_id }] }
    });
    if (!existing) {
      await prisma.serviceQuote.create({
        data: {
          id: sq.id,
          serviceRequestId: sq.service_request_id,
          scope: sq.scope,
          deliverables: sq.deliverables || [],
          timeline: sq.timeline,
          exclusions: sq.exclusions || '',
          price: sq.price,
          currency: sq.currency || 'INR',
          validityDate: sq.validity_date,
          status: sq.status || 'sent',
          sentAt: sq.sent_at ? new Date(sq.sent_at) : new Date(),
          acceptedAt: sq.accepted_at ? new Date(sq.accepted_at) : null
        }
      });
    }
  }

  // 16. Service Milestones
  for (const sm of initialSeedData.service_milestones) {
    const existing = await prisma.serviceMilestone.findUnique({ where: { id: sm.id } });
    if (!existing) {
      await prisma.serviceMilestone.create({
        data: {
          id: sm.id,
          serviceRequestId: sm.service_request_id,
          title: sm.title,
          description: sm.description || '',
          dueDate: sm.due_date || '',
          status: sm.status || 'pending',
          completedAt: sm.completed_at ? new Date(sm.completed_at) : null
        }
      });
    }
  }

  // 17. Tasks
  for (const t of initialSeedData.tasks) {
    const existing = await prisma.task.findUnique({ where: { id: t.id } });
    if (!existing) {
      await prisma.task.create({
        data: {
          id: t.id,
          userId: t.user_id,
          title: t.title,
          dueDate: new Date(t.due_date),
          status: t.status || 'todo',
          priority: t.priority || 'medium',
          relatedType: t.related_type || null,
          relatedId: t.related_id || null,
          createdAt: t.created_at ? new Date(t.created_at) : new Date()
        }
      });
    }
  }

  // 18. Notifications
  for (const n of initialSeedData.notifications) {
    const existing = await prisma.notification.findUnique({ where: { id: n.id } });
    if (!existing) {
      await prisma.notification.create({
        data: {
          id: n.id,
          userId: n.user_id,
          title: n.title,
          message: n.message,
          type: n.type,
          read: Boolean(n.read),
          link: n.link || null,
          createdAt: n.created_at ? new Date(n.created_at) : new Date()
        }
      });
    }
  }

  // 19. Audit Logs
  for (const a of initialSeedData.audit_logs) {
    const existing = await prisma.auditLog.findUnique({ where: { id: a.id } });
    if (!existing) {
      await prisma.auditLog.create({
        data: {
          id: a.id,
          actorId: a.actor_id,
          actorName: a.actor_name || null,
          action: a.action,
          entity: a.entity_type,
          entityId: a.entity_id,
          metadata: a.metadata || {},
          createdAt: a.timestamp ? new Date(a.timestamp) : new Date()
        }
      });
    }
  }

  const [usersCount, orgsCount, oppsCount, vendorsCount] = await Promise.all([
    prisma.user.count(),
    prisma.organisation.count(),
    prisma.opportunity.count(),
    prisma.vendorProfile.count()
  ]);

  console.log(`Non-destructive import complete. Current totals -> Users: ${usersCount}, Orgs: ${orgsCount}, Opportunities: ${oppsCount}, Vendors: ${vendorsCount}`);
}

safeSeed()
  .catch((err) => {
    console.error('Safe seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
