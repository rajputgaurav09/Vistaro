# ACADEMIC PROJECT REPORT
## VISTARO: A Modern B2B Sourcing, Tender Procurement & Turnkey Services Platform

---

### **Student & Institutional Details**
- **Student Name:** Gaurav Singh  
- **Enrollment Number:** S24CSEU0790  
- **Course & Department:** B.Tech. Computer Science & Engineering (CSE)  
- **Semester:** Semester V  
- **Institution:** Bennett University (The Times Group), Greater Noida, Uttar Pradesh  
- **Academic Year:** 2026–2027  
- **Repository:** `https://github.com/rajputgaurav09/Vistaro`  
- **Live Deployment:** `https://vistaro-app.vercel.app`  

---

## 1. Abstract / Executive Summary
Procurement in tertiary institutions, large enterprises, and summit organizers is conventionally burdened by fragmented communications, untracked PDF technical riders, lack of objective vendor readiness verification, and compromised bid confidentiality. **Vistaro** is an enterprise-grade, full-stack B2B procurement marketplace designed to streamline this process. 

Vistaro unites two primary stakeholders within a unified role- and organization-based access control (RBAC) architecture:
1. **Option A (Find Tenders):** Vendors and specialized suppliers discovering public procurement listings, accessing confidential private tenders, completing technical readiness checklists, and submitting sealed bids.
2. **Option B (Publish Tenders):** Institutions, universities, enterprises, and event hosts drafting structured RFQs/RFPs, setting multi-tier evaluation rubrics, dispatching private tender invitations, and scoring proposals side-by-side.

The application also integrates turnkey institutional services (promotional video production, technical AV logistics, stage fabrication) backed by automated quotation and milestone tracking. The user interface was engineered adhering to an editorial, minimal visual language (Valdera aesthetic: flat charcoal `#1F1F1F`, high-contrast typography, and restrained lime accents `#D8FF45`), eliminating AI-generated decorative clutter.

---

## 2. Problem Statement & Motivation
- **Fragmented Procurement Channels:** Institutions historically rely on unstructured emails, offline quotations, and third-party classifieds, creating data silos and operational delays.
- **Leakage of Commercial Bids:** In open bid processes, competitor price leaks undermine fair market pricing. A cryptographic/enforced sealed-bid model is essential.
- **Lack of Verification & Technical Readiness:** Vendors frequently submit non-compliant bids without reviewing technical riders (e.g., 4K LED broadcast specs, 3-phase power, security clearances).
- **Public vs. Private Ambiguity:** Sensitive organizational tenders (VIP convocations, board summits) must be completely invisible to search engines and uninvited vendors while remaining discoverable to vetted partners.

---

## 3. System Architecture & Tech Stack

```
+-----------------------------------------------------------------------+
|                            CLIENT TIER                                |
|   React 19 SPA (Vite 8) | Tailwind CSS 4 | Lucide Icons | Responsive  |
+-----------------------------------------------------------------------+
                                    | (HTTPS / REST API / JSON / Cookies)
+-----------------------------------------------------------------------+
|                            BACKEND TIER                               |
|   Node.js & Express.js REST API (/api/v1)                             |
|   - Helmet Security Headers       - Express Rate Limiting (300/15m)   |
|   - Cookie-Parser (JWT HTTP-Only) - Zod Schema Validation             |
|   - BCrypt Salted Password Hash   - RBAC & Organization Context       |
+-----------------------------------------------------------------------+
                                    | (Prisma Client ORM)
+-----------------------------------------------------------------------+
|                            DATABASE TIER                              |
|   PostgreSQL / Prisma ORM 5.22 Relational Database Schema             |
|   - Users, Organizations, Opportunities, Invitations, Submissions     |
|   - Services, Quotations, Milestones, Audit Logs                      |
+-----------------------------------------------------------------------+
```

### Detailed Technology Specifications:
- **Frontend Framework:** React 19, Vite 8 build system, Tailwind CSS 4.
- **State Management & Routing:** React Router v6, React Context for session and active workspace persistence.
- **Backend Framework:** Node.js LTS, Express 4.x REST API architecture.
- **Database & ORM:** PostgreSQL relational database with Prisma ORM 5.22, backed by atomic file-based local persistence fallbacks for resilient development.
- **Security & Middleware:** `helmet` for CSP and HTTP security headers, `cookie-parser` for HTTP-only JWT storage, `express-rate-limit` for DDoS prevention, and `zod` for strict request body validation.

---

## 4. Key Functional Modules & Features

### 4.1 Two Primary User Entry Flows
- **Option A — Find Tenders (Vendors & Suppliers):**
  - Public tender catalog with multi-facet filtering (Category, Budget Range, Deadline).
  - Private Invitations Feed: Displays RFQs explicitly issued to the vendor's organization.
  - Interactive **Tender Readiness Checklist**: Pre-bid compliance audit (equipment specs, insurance, manpower).
  - Sealed Bid Submission Engine: Cryptographically separated commercial bids with itemized cost sheets.
- **Option B — Publish Tenders (Institutions & Buyers):**
  - Listing Creation Wizard: Public vs. Private tender toggle, technical riders, milestone schedules.
  - Invitation Manager: Direct vendor invitation via verified supplier directory or domain email.
  - Submissions Evaluation Inbox: Multi-criterion scoring rubric (Technical Compliance, Cost Competitiveness, Equipment Caliber).
  - Contract Award Mechanism with immutable audit trail.

### 4.2 Turnkey Event & Promotional Services
- Institutional catalog covering 4K event recording, stage/truss rigging, lighting arrays, and live broadcasting.
- Quotation workflow: Custom scoping, milestone payment stages, and admin operations dispatch.

### 4.3 Editorial B2B Design Language (Valdera Direction)
- Flat charcoal base (`#1F1F1F`) and elevated card surfaces (`#242424`).
- Restrained lime-green accenting (`#D8FF45`) for high-intent calls to action.
- Zero AI-generated decorative clutter: eliminated purple/blue neon gradients, glowing buttons, floating emojis, and celebratory confetti to maintain a serious enterprise demeanor.

---

## 5. Security & Access Control Matrix

| Feature / Resource | Unauthenticated Public | Uninvited Vendor | Invited Vendor | Listing Institution Owner |
| :--- | :---: | :---: | :---: | :---: |
| **Public Tender Details** | ✅ Readable | ✅ Readable | ✅ Readable | ✅ Full Control |
| **Private Tender Discovery** | ❌ Hidden (404/Omit) | ❌ Hidden (404/Omit) | ✅ Visible | ✅ Visible |
| **Private Tender Direct URL**| 🚫 403 Forbidden | 🚫 403 Forbidden | ✅ 200 OK | ✅ 200 OK |
| **Bid / Proposal Submission** | 🚫 Auth Required | 🚫 403 if Private | ✅ Permitted | 🚫 Cannot Bid on Self |
| **Competitor Bid Visibility**| 🚫 403 Forbidden | 🚫 403 Forbidden | 🚫 403 Forbidden | ✅ Full Proposal Review |

---

## 6. Testing, Verification & Code Quality

An automated integration test suite was developed using Node.js native test runner (`node:test` and `node:assert`):
- **Test File:** `server/test/api.test.js`
- **Result:** **10/10 Test Suites Passing** (Execution time: ~799ms).

### Key Test Cases Verified:
1. `GET /api/v1/health` — Verifies system uptime and database connectivity.
2. `POST /api/v1/auth/login` — Verifies secure session creation and role mapping.
3. `GET /api/v1/opportunities` — Validates that private tenders are excluded from public lists.
4. `GET /api/v1/opportunities/:id` (Private Tender) — Asserts **403 Forbidden** for unauthorized visitors.
5. `POST /api/v1/opportunities/:id/invitations` — Validates institution invitation dispatch.
6. `POST /api/v1/opportunities/:id/submissions` — Asserts cross-vendor bid confidentiality.
7. `PUT /api/v1/opportunities/:id/award` — Validates contract award state transition.

---

## 7. Deployment & DevOps
- **Version Control:** Git repository initialized and pushed to GitHub: `rajputgaurav09/Vistaro` (branch `main`).
- **Cloud Hosting:** Deployed to production on **Vercel** via serverless infrastructure (`vercel.json`) serving static frontend assets and `/api` serverless endpoints.
- **Build Verification:** Client production build (`vite build`) generates optimized tree-shaken bundles in under 800ms.
- **Offline Artifact:** Packaged standalone distribution archive (`VISTARO-PREMIUM-FINAL.zip`).

---

## 8. Conclusion & Future Scope
The Vistaro project demonstrates a production-grade, highly secure B2B procurement architecture developed to modern enterprise web standards. By resolving bid security, technical verification, and visual professionalism, the platform successfully modernizes institutional sourcing.

### Future Work:
- Integration of DigiLocker / Aadhaar e-KYC for automated vendor verification.
- Smart contract integration on Ethereum / Polygon for escrowed milestone payouts.
- Real-time WebSockets for live tender auctions and reverse bidding.

---
*Report submitted in partial fulfillment of the requirements for Semester V, B.Tech CSE, Bennett University.*
