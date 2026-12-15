# SMS (Store Management System) — Backend Analysis & React Native (Expo) Mobile App Blueprint

This document provides a complete technical analysis of the `sms-backend` codebase and a step-by-step blueprint for building the **Android & iOS mobile application** using **React Native + Expo**.

---

## Table of Contents
1. [Backend Architecture Overview](#1-backend-architecture-overview)
2. [Authentication, Roles & Security Rules](#2-authentication-roles--security-rules)
3. [Complete API Endpoints & Business Logic](#3-complete-api-endpoints--business-logic)
4. [Data Models & Critical Domain Rules](#4-data-models--critical-domain-rules)
5. [Backend Quirks, Gaps & Action Items for Mobile](#5-backend-quirks-gaps--action-items-for-mobile)
6. [React Native & Expo Tech Stack (What You Need to Know)](#6-react-native--expo-tech-stack-what-you-need-to-know)
7. [Mobile App Architecture & Folder Structure (What to Create)](#7-mobile-app-architecture--folder-structure-what-to-create)
8. [Screen-by-Screen Implementation Blueprint](#8-screen-by-screen-implementation-blueprint)
9. [Android & iOS Specific Setup, Networking & Build Guide](#9-android--ios-specific-setup-networking--build-guide)
10. [Phased Development Roadmap](#10-phased-development-roadmap)

---

## 1. Backend Architecture Overview

`sms-backend` is a multi-tenant **Node.js + Express 5 + MongoDB (Mongoose)** REST API powering a retail Store Management System (POS billing, serialized/bulk inventory, customer CRM, returns/replacements, defective wastage tracking, and store staff management).

### Key Server Configuration (`sms-backend/server.js`)
- **Runtime & Timezone:** Default `TZ=Asia/Kolkata`, listening on `PORT` (default `5000`, host `0.0.0.0`).
- **Dual-Database Architecture:**
  - **Primary SMS DB** (`config/db.js`): Stores all operational store data (`Store`, `Item`, `InventoryUnit`, `Invoice`, `Customer`, `Transaction`, `StoreAudit`, `ReturnRecord`, `License`, `Organisation`, `AuditLog`, `Category`, `History`).
  - **Pragati Control Plane DB** (`models/controlPlane.js`, `models/PragatiDb.js`): Dedicated Mongoose connection to the `pragati` DB (`CONTROL_PLANE_DB_NAME`) storing authoritative `PragatiTenant` (`tenants`), `PragatiUser` (`users`), and `Frontdesk` (`users`).
- **Security & Request Pipeline:**
  - `helmet` HTTP headers (`crossOriginResourcePolicy: cross-origin`).
  - `express.json({ limit: '10mb' })` & `express.urlencoded({ limit: '10mb' })`.
  - **NoSQL Sanitizer:** Recursively deletes any object key starting with `$` or containing `.` in `req.body`, `req.query`, and `req.params`.
  - **Rate Limiting:** `/api` allows `1000` requests per `15 minutes` per IP. Auth login routes allow `20` attempts per `15 minutes`.
  - **Cache Control:** `Cache-Control: no-store` on all `/api` responses.
  - **CORS:** Allows requests with **no `Origin` header** (native Android/iOS apps work out of the box). In `NODE_ENV=development`, browser origins (`localhost:5173`, `3000`, `5000`, `8000`, plus `ALLOWED_ORIGINS` / `FRONTEND_URL`) are allowed. In production, only `https://sms.thspragati.com` is allowed for browser origins.
- **Health Check:** `GET /api/health` and `GET /health` return `{ status: 'OK', service: 'sms-api', ... }`.

---

## 2. Authentication, Roles & Security Rules

### 2.1 User Roles in the System
1. **`store_admin` (Store Owner / Manager):**
   - Authenticated against **Pragati DB** (`PragatiTenant` + `PragatiUser`) via `POST /api/auth/login`.
   - Full access to store settings, frontdesk staff CRUD, item creation/editing/deletion, billing, returns, wastage management, customer CRM, and full payment analytics.
2. **`frontdesk` (Store Cashier / Staff):**
   - Authenticated against **Pragati `users` collection** (`Frontdesk` model) via `POST /api/auth/frontdesk-login`, scoped to the store `slug`.
   - Can view items, create/finalize/revoke invoices, process returns/replacements, view customers, send invoices, and view **only their own** payment stats (capped to the current month).
   - **Blocked (403)** from: `/api/frontdesks/*`, `POST/PUT/DELETE /api/items/*`, and all protected `/api/wastage/*` routes.
3. **`superadmin` / Platform Admin:**
   - Uses `x-admin-key`/`x-api-key` (`ADMIN_API_KEY`) or JWT to access `/api/onboarding/*` and `/api/organisations/*` (platform-level store onboarding & license management). Not needed in the tenant store mobile app unless building a separate internal admin app.

### 2.2 Auth Endpoints (`/api/auth`)
| Method | Endpoint | Body | Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | `{ slug, username, password }` | `{ success, token, store: { storeId, name, username, code, owner } }` |
| `POST` | `/api/auth/frontdesk-login` | `{ slug, username, password }` (`username` = `frontdeskEmail`) | `{ success, token, user: { id, storeId, name, email, role: 'frontdesk' } }` |
| `PUT` | `/api/auth/change-credentials` | `{ currentPassword, newUsername?, newPassword }` | `{ success, message }` (Protected) |

### 2.3 Middleware Enforcement (`middlewares/auth.js`)
Every protected endpoint requires:
```http
Authorization: Bearer <jwt_token>
```
- **Token Expiry:** `1d` (24 hours). No refresh-token endpoint exists.
- **Live Tenant Suspension Check:** On every request (cached for 60s), `protect` queries `PragatiTenant` (`status === 'active'`). If suspended/revoked, the API returns:
  - **HTTP `403`**: `{ error: 'Your account has been suspended or revoked by Pragati...', code: 'TENANT_SUSPENDED' }`
- **Token Invalid / Expired:** Returns **HTTP `401`**.

---

## 3. Complete API Endpoints & Business Logic

### 3.1 Store Profile & Integrations (`/api/store`) — *Protected*
- `GET /api/store` — Get store profile, payment terminals (`upiId`, `cardNumber`), `productCustomFields`, `itemModalSectionOrder`, `termsAndConditions`, and gateway configs (cached 30s).
- `PUT /api/store` — Update store profile (strips immutable fields: `storeId`, `entityId`, `code`, `status`, `licenseKey`, `licenseJwt`, `licenseExpiry`). If `owner` changes, updates `StoreAudit` admin names.
- `POST /api/store/custom-fields` — Add or update a custom field in `productCustomFields` (`{ name, label, type, options, config, applicableCategories, showOnFrontdesk, showOnInvoice }`).
- `DELETE /api/store/custom-fields/:name` — Remove a custom field definition.
- `POST /api/store/test-email` — Test **Resend** or **Custom SMTP** email delivery.
- `POST /api/store/test-whatsapp` — Test store WhatsApp gateway (`whatsappApiUrl` + `whatsappApiKey`).

### 3.2 Inventory & Items (`/api/items`) — *Protected*
- `GET /api/items/asset-stats` — Returns `{ totalAssets, activeCirculation, available, assigned, inRepair, damaged, sold }`.
- `GET /api/items?page=1&limit=100` — Paginated list (max `100` per page) aggregating `InventoryUnit` documents per item and returning computed fields: `totalStock`, `availableStock`, `assignedStock`, `inRepairStock`, `damagedStock`, `wastageStock`, `soldStock`, `status` (`Available` | `Shortage` | `Out of Stock`), and full `inventoryUnits[]`.
- `GET /api/items/:id` — Single item with all `inventoryUnits` and computed stock stats.
- `POST /api/items` *(Admin only)* — Creates item OR merges into an existing item if `name + category + companyName + modelName + variant` match (case-insensitive). Accepts either `inventoryUnits: [{ serialNumber, macAddress }]` OR `bulkQuantity` (for `quantity`/`non-tracked` items). Validates against duplicate SN/MAC within the batch and DB.
- `PUT /api/items/:id` *(Admin only)* — Updates item metadata and optionally appends new `inventoryUnits` or `bulkQuantity`.
- `DELETE /api/items/:id` *(Admin only)* — Deletes item and all associated `InventoryUnit` documents.

### 3.3 Billing, Invoices & Payment Stats (`/api/invoices`)
- `GET /api/invoices/public/:invoiceNumber/download?token=<downloadToken>` — **Public** (no JWT). Streams inline PDF (`application/pdf`) for invoices or replacement/return records.
- `GET /api/invoices/stats/payments?period=&startDate=&endDate=&staff=` *(Protected)* —
  - `period`: `today` (default), `yesterday`, `week`, `month`, `year`, `all`, `custom`.
  - Frontdesk users are automatically restricted to **their own** `billedBy` records and cannot query beyond the current month (`year`/`all` coerce to `month`).
  - Returns totals (`totalSales`, `cashPayments`, `upiPayments`, `cardPayments`, `refundsTotal`, `netSales`, `invoiceCount`), `staffBreakdown[]`, and `transactions[]`.
- `POST /api/invoices` *(Protected)* — **Step 1 of Billing:** Creates invoice in `'draft'` status. Checks `store.cardNumber` if `paymentMethod === 'Card'` (or Split Payment includes `'Card'`). Sets `billedBy` automatically (`frontdeskName` for frontdesk, `store.name` for admin).
- `POST /api/invoices/:id/finalize` *(Protected)* — **Step 2 of Billing:**
  - Marks `InventoryUnit` records as `sold` (`assignedTo = invoiceNumber`).
  - Creates `StoreAudit` (`SOLD_ITEM`) and `Transaction` (`Billed Item`) records.
  - Upserts `Customer` CRM profile if valid phone or email is present (updates `purchases[]`, `totalSpent`, `lastVisit`).
  - Sets `invoice.status = 'finalized'`.
- `POST /api/invoices/:id/revoke` *(Protected)* — Rolls back `InventoryUnit` back to `available`, deletes `Transaction` and matching `StoreAudit`, subtracts from `Customer.totalSpent`, and deletes the invoice.
- `GET /api/invoices?limit=200` *(Protected)* — Lists latest invoices.
- `GET /api/invoices/:id` *(Protected)* — Lookup by `_id` or `invoiceNumber` (also resolves `ReturnRecord` numbers like `RPL-...` / `RET-...`).
- `GET /api/invoices/:id/download` *(Protected)* — Streams PDF attachment (`buildPDF` for sales, `buildReplacementPDF` for `RPL-`/`RET-`).
- `POST /api/invoices/:id/email` *(Protected)* — Body `{ email? }`. Generates PDF buffer and sends via store Resend/SMTP.
- `POST /api/invoices/:id/sms` *(Protected)* — Body `{ phone? }`. Sends SMS with public PDF link (uses `SMS_API_URL`/`SMS_API_KEY` or logs mock in console).
- `POST /api/invoices/:id/whatsapp` *(Protected)* — Body `{ phone? }`. Sends WhatsApp message with public PDF link via store WhatsApp gateway.

### 3.4 Returns, Replacements & Refunds (`/api/returns`) — *Protected*
- `GET /api/returns/invoices/search?query=` — Searches non-draft invoices by invoice number, customer name, phone, or purchase date (`DD-MM-YYYY` / `YYYY-MM-DD`). Augments each item with `alreadyReturnedQty`, `remainingReturnableQty`, `isFullyReturned`, `returnedSerials`, and `lastReturn`.
- `POST /api/returns/process` — Processes `'refund'` or `'replacement'`:
  - Prevents returning more units or repeating a serial number already returned on that invoice.
  - Verifies serial number matches the original invoice item (normalized matching).
  - Calculates exact paid price per unit (including item/invoice tax & discount).
  - Routes returned unit: `condition === 'good'` -> back to `available` stock; `condition === 'defective'` -> marked `damaged` (`WASTAGE: <reason>`).
  - For **`replacement`**: Strictly enforces `replacementPrice >= originalTotal` (lower-price replacement is rejected with `400`). Allocates replacement `InventoryUnit`, generates a finalized `RPL-...` invoice, logs `Transaction` & `StoreAudit`.
  - For **`refund`**: Logs negative `Transaction`, `StoreAudit`, and deducts `Customer.totalSpent`.
- `GET /api/returns?type=&limit=100` — Lists return/replacement records (`RET-...`, `RPL-...`).
- `GET /api/returns/:id` — Single return record by `_id`, `recordNumber`, or `replacementInvoiceNumber`.

### 3.5 Wastage & Defective Stock (`/api/wastage`)
- `GET /api/wastage/public/:id` — **Public** mobile-responsive HTML specification & audit sheet (supports `?format=pdf` or `?print=1`).
- `GET /api/wastage/public/:id/download` — **Public** inline PDF download.
- `GET /api/wastage` *(Admin only)* — Aggregates defective `ReturnRecord`s + `damaged` `InventoryUnit`s with `summary: { totalPieces, totalWastageValue, serializedCount }`.
- `GET /api/wastage/:id/download` *(Admin only)* — Authenticated PDF download.
- `POST /api/wastage/:id/whatsapp` *(Admin only)* — Sends public wastage sheet link via WhatsApp.
- `POST /api/wastage/:id/sms` *(Admin only)* — Sends public wastage sheet link via SMS.
- `POST /api/wastage/:id/email` *(Admin only)* — Sends HTML email + attached Wastage PDF.

### 3.6 Customers, Staff, Transactions & Audits
- **Customers (`/api/customers`) — *Protected***
  - `GET /api/customers?limit=200` — Sorted by `lastVisit` desc.
  - `GET /api/customers/:id` — Full customer details + `purchases[]`.
  - `POST /api/customers/whatsapp/bulk` — Body `{ customerIds: string[], message: string }`.
- **Frontdesk Staff (`/api/frontdesks`) — *Admin only***
  - `GET /api/frontdesks`, `GET /api/frontdesks/:id`, `POST /api/frontdesks`, `PUT /api/frontdesks/:id`, `DELETE /api/frontdesks/:id`.
- **Transactions (`/api/transactions`) — *Protected***
  - `GET /api/transactions?limit=200`, `POST /api/transactions`.
- **Store Audits (`/api/audits`) — *Protected***
  - `GET /api/audits?limit=200`, `POST /api/audits`.

*(Platform-level routes `/api/onboarding/*`, `/api/organisations/*`, and `/api/pragati/webhook` are for SuperAdmin provisioning and Pragati sync, not the daily Store Mobile App.)*

---

## 4. Data Models & Critical Domain Rules

1. **Product Identity Deduplication (`itemController.js`):**
   - Creating an item with matching `name + category + companyName + modelName + variant` updates the existing `Item` and appends the new `InventoryUnit`s instead of creating a duplicate product.
2. **Stock Is Unit-Driven (`InventoryUnit`):**
   - Stock counts are NOT a single integer field on `Item`. Every physical unit is a document in `InventoryUnit` with `status`: `'available' | 'assigned' | 'in_repair' | 'damaged' | 'sold'`.
   - `trackingType` enum: `'quantity' | 'batch' | 'lot' | 'serial' | 'batch-expiry' | 'non-tracked'`.
   - `serialNumber` and `macAddress` must be unique per `storeId` (when non-empty).
3. **Store Validations (`Store.js`):**
   - `panNumber`: `/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/` (uppercase, or empty).
   - `aadhaarNumber`: `/^\d{4} \d{4} \d{4}$/` (4-4-4 digits with spaces, or empty).
4. **Dynamic Custom Fields (`Store.productCustomFields`):**
   - Supports **19 field types**: `text`, `textarea`, `number`, `decimal`, `currency`, `percentage`, `dropdown`, `multiselect`, `radio`, `checkbox`, `boolean`, `date`, `datetime`, `time`, `email`, `phone`, `url`, `color`, `measurement`.
   - Each field has `applicableCategories[]`, `showOnFrontdesk` (display on POS), and `showOnInvoice` (print on PDF).
5. **No Standalone Customer Creation:**
   - Customers are created automatically during `POST /api/invoices/:id/finalize` only if a valid phone or email (not `'N/A'`) is supplied.

---

## 5. Backend Quirks, Gaps & Action Items for Mobile

Before or alongside building the mobile app, account for these verified behaviors in `sms-backend`:

| Area | Current Backend Behavior | Impact on React Native / Expo App | Recommended Action |
| :--- | :--- | :--- | :--- |
| **JWT Expiry** | 24-hour (`1d`) token, no `/refresh` route | Users will be logged out every 24h | Handle `401` globally in mobile app to redirect to Login; optionally add a refresh token or longer mobile session in `authController.js`. |
| **Frontdesk Permissions** | `loginFrontdesk` does NOT return `permissions`; no `/api/auth/me`; `checkPermission` middleware is unused; `itemRoutes` hard-blocks `frontdesk` on `POST/PUT/DELETE` | Mobile UI cannot know which permission flags (`canCreateItem`, `canViewHistory`, etc.) a frontdesk user has | Return `permissions` in `loginFrontdesk` response & add `GET /api/auth/me`. Align `itemRoutes.js` if frontdesk should edit items. |
| **Inventory Search & Barcode Scan** | `GET /api/items` only supports `page` & `limit` (max 100); no `?search=` or `?barcode=` filter | If a store has >100 items, mobile barcode scanning cannot rely on a single fetch | Add `?search=`, `?barcode=`, and `?serial=` query params to `GET /api/items` (or a dedicated `/api/items/lookup` endpoint). |
| **Authenticated PDF Downloads** | `/api/invoices/:id/download` requires `Authorization: Bearer` header | `Linking.openURL()` cannot pass auth headers | Use `expo-file-system` (`FileSystem.downloadAsync` with `headers: { Authorization }`) + `expo-sharing`, OR use the public URL with `downloadToken`. |
| **Image Uploads** | `middlewares/upload.js` (Multer, 5MB images) exists, but no upload route or `imageUrl` field exists on `Item`/`Store` | No product photos or store logo upload yet | Add `/api/upload` route + `imageUrl` field on `Item` & `Store` if mobile needs camera product photos or store logos on PDFs. |
| **Invoice PDF Totals Label** | `invoiceController.js` (`buildPDF`) hardcodes `"Tax (10%)"` and `"Discount: Rs. 0.00"` | PDF shows static labels even when `invoice.discountTotal > 0` or custom tax rates apply | Update `buildPDF` in `invoiceController.js` to display actual `invoice.discountTotal` and dynamic tax percentage. |
| **2-Step Checkout Risk** | `POST /api/invoices` saves `'draft'`, `finalize` commits stock | If app loses network between step 1 & 2, an orphaned `'draft'` remains | Always chain `createInvoice` -> `finalizeInvoice` with retry UI and a "Resume/Delete Draft" handler. |
| **Push Notifications** | None configured | No alerts for low stock or suspended accounts | Optional: add Expo Push Token storage on `Store`/`Frontdesk` + `expo-notifications` if alerts are desired. |

---

## 6. React Native & Expo Tech Stack (What You Need to Know)

### 6.1 Expo Workflow Choice
- Use **Expo SDK (Managed Workflow) + Expo Router + EAS Build**.
- **Important:** **Expo Go** is great for rapid UI & API testing, **but** once you add native features like Bluetooth thermal receipt printing or native PDF previews, switch to **Expo Development Builds (`expo-dev-client`)**.

### 6.2 Core Libraries to Use
| Concern | Recommended Package | Why |
| :--- | :--- | :--- |
| **Navigation** | `expo-router` | File-based routing with clean `(auth)` and `(app)` role-based layouts, deep-linking, and TypeScript route typing. |
| **HTTP Client** | `axios` | Interceptors for injecting `Bearer` JWT, catching `401` (expired) and `403 TENANT_SUSPENDED`. |
| **Server State / Caching** | `@tanstack/react-query` | Automatic caching, background refetching, pull-to-refresh, optimistic updates, and cache invalidation after billing/returns. |
| **Local Auth State** | `zustand` | Lightweight global store for `token`, `role`, `slug`, `user/store`, and `isSuspended`. |
| **Secure Token Storage** | `expo-secure-store` | Hardware-backed encrypted Keychain (iOS) / Keystore (Android) for JWT and store slug. Never use `AsyncStorage` for tokens. |
| **Forms & Validation** | `react-hook-form` + `zod` | Clean schema validation matching Mongoose rules (PAN, Aadhaar, GST, email, positive prices). |
| **Camera / Barcode / SN Scan** | `expo-camera` (`CameraView`) | Built-in `onBarcodeScanned` supports QR, EAN-13, Code-128, UPC, etc. *(Note: `expo-barcode-scanner` is deprecated—use `expo-camera`.)* |
| **PDF Download & Sharing** | `expo-file-system` + `expo-sharing` + `expo-print` | Download authenticated invoice/wastage PDFs to cache and open native iOS Share Sheet / Android Print & Share. |
| **High-Perf Lists** | `@shopify/flash-list` | Smooth 60fps scrolling for large inventories (100+ items with `inventoryUnits`) and invoice lists. |
| **UI / Styling** | `nativewind` (Tailwind CSS) or `react-native-paper` | Fast consistent styling; supports dark/light themes and warm `#c09460` / `#faf6f0` SMS brand palette. |
| **Offline Detection** | `@react-native-community/netinfo` | Essential for POS: warn cashiers before attempting 2-step checkout or serial validation while offline. |
| **Thermal Receipt Printing** *(optional POS)* | `react-native-ble-plx` or ESC/POS printer library (requires Dev Build) | Direct 58mm/80mm Bluetooth thermal receipt printing in-store. |

---

## 7. Mobile App Architecture & Folder Structure (What to Create)

Create a new Expo TypeScript project alongside `sms-backend` (e.g., `sms-mobile/`):

```bash
npx create-expo-app@latest sms-mobile --template tabs
```

### Recommended Directory Structure
```text
sms-mobile/
├── app/                          # Expo Router pages
│   ├── _layout.tsx               # Root Provider (QueryClient, AuthGuard, SafeArea, Toast)
│   ├── suspended.tsx             # Full-screen lock when TENANT_SUSPENDED (403) occurs
│   ├── (auth)/
│   │   ├── _layout.tsx
│   │   └── login.tsx             # Workspace Slug + Admin/Frontdesk Role Switcher + Login
│   └── (app)/                    # Authenticated App (Tabs + Stack modals)
│       ├── _layout.tsx           # Bottom Tab Navigator (role-filtered tabs)
│       ├── index.tsx             # Dashboard (KPIs, Today's Sales, Asset Stats, Quick Actions)
│       ├── pos/
│       │   ├── index.tsx         # POS Cart, Barcode/SN Scanner, Customer Info
│       │   ├── checkout.tsx      # Payment Method (Cash/UPI/Card/Split) & 2-Step Finalize
│       │   └── receipt/[id].tsx  # Post-sale PDF View, Share, Email/SMS/WhatsApp dispatch
│       ├── inventory/
│       │   ├── index.tsx         # Product list, Search, Category/Stock Status filters
│       │   ├── [id].tsx          # Product details + Serial/MAC unit status list
│       │   └── form.tsx          # Create/Edit Item + Bulk/SN Scanner + Custom Fields (Admin)
│       ├── invoices/
│       │   ├── index.tsx         # Invoice History + Return/Replacement badges
│       │   └── [id].tsx          # Invoice Detail, PDF Download, Email/WA/SMS, Revoke
│       ├── returns/
│       │   ├── index.tsx         # Return & Replacement History + Invoice Search
│       │   └── process.tsx       # Multi-step Return/Refund or Replacement Wizard
│       └── more/                 # Hub for Customers, Reports, Wastage, Staff, Settings
│           ├── index.tsx
│           ├── customers/
│           │   ├── index.tsx     # Customer CRM list + Bulk WhatsApp Campaign
│           │   └── [id].tsx      # Customer purchase history
│           ├── reports.tsx       # Payment Stats (Cash/UPI/Card/Refunds + Staff Breakdown)
│           ├── wastage/
│           │   ├── index.tsx     # Defective/Damaged Inventory & Loss Summary (Admin)
│           │   └── [id].tsx      # Wastage Spec Sheet + PDF/WA/SMS/Email
│           ├── staff/
│           │   ├── index.tsx     # Frontdesk Staff List (Admin)
│           │   └── form.tsx      # Create/Edit Frontdesk & Permissions (Admin)
│           ├── settings/
│           │   ├── store.tsx     # Store Profile, PAN/GST/Aadhaar, UPI/Card, T&Cs
│           │   ├── gateways.tsx  # Resend/SMTP Email & WhatsApp Gateway + Test buttons
│           │   ├── custom-fields.tsx # Dynamic Custom Fields Builder (19 types)
│           │   └── security.tsx  # Change Credentials (Admin & Frontdesk)
│           └── audits.tsx        # Transactions & Store Audit Logs
├── src/
│   ├── api/
│   │   ├── client.ts             # Axios instance + JWT + 401/403 interceptors
│   │   ├── auth.api.ts
│   │   ├── store.api.ts
│   │   ├── items.api.ts
│   │   ├── invoices.api.ts
│   │   ├── returns.api.ts
│   │   ├── wastage.api.ts
│   │   ├── customers.api.ts
│   │   ├── frontdesk.api.ts
│   │   └── logs.api.ts
│   ├── store/
│   │   ├── authStore.ts          # Zustand + SecureStore persistence
│   │   └── cartStore.ts          # POS Cart state (items, selected SNs, discounts, customer)
│   ├── types/
│   │   └── models.ts             # TypeScript interfaces matching all Mongoose schemas
│   ├── components/
│   │   ├── BarcodeScannerModal.tsx  # Reusable Expo Camera modal for Barcode/SN/MAC
│   │   ├── CustomFieldsForm.tsx     # Renders all 19 Store.productCustomFields types
│   │   ├── PdfViewerSheet.tsx       # Download + Preview/Share PDF helper
│   │   └── RoleGuard.tsx            # Hides/blocks Admin-only UI for Frontdesk
│   └── utils/
│       ├── formatters.ts         # INR currency (₹), IST dates, PAN/Aadhaar masks
│       └── pdfHelper.ts          # expo-file-system authenticated download & share
├── app.json / app.config.ts
└── eas.json
```

---

## 8. Screen-by-Screen Implementation Blueprint

### 8.1 Core Infrastructure (`src/api/client.ts` & `src/store/authStore.ts`)
- **Base URL:** Read from `EXPO_PUBLIC_API_URL` (e.g., `https://sms.thspragati.com/api` in prod; `http://<LAN_IP>:5000/api` in dev).
- **Request Interceptor:** Attach `Authorization: Bearer ${token}`.
- **Response Interceptor:**
  - If `status === 403 && data?.code === 'TENANT_SUSPENDED'`: Clear session and navigate to `/suspended` showing Pragati support message.
  - If `status === 401`: Clear token from `expo-secure-store` and navigate to `/(auth)/login`.

### 8.2 Authentication & Security Screens
- **Login (`/(auth)/login`):**
  - Toggle between **Store Admin** (`POST /api/auth/login`) and **Frontdesk Staff** (`POST /api/auth/frontdesk-login`).
  - Inputs: **Store Slug** (remember last used slug in `SecureStore`), **Username / Email**, **Password**.
  - On success: Save `{ token, role, storeId, username, storeName }`, then immediately fetch `GET /api/store` to hydrate store settings (`cardNumber`, `upiId`, `productCustomFields`, `termsAndConditions`) into app state.
- **Change Credentials (`/more/settings/security`):**
  - Calls `PUT /api/auth/change-credentials` with `{ currentPassword, newUsername, newPassword }`.

### 8.3 Dashboard (`/(app)/index.tsx`)
- Calls in parallel:
  - `GET /api/invoices/stats/payments?period=today`
  - `GET /api/items/asset-stats`
  - `GET /api/items?page=1&limit=100` (to surface `Shortage` and `Out of Stock` alerts)
- **Role Behavior:**
  - `store_admin`: Sees full store revenue, cash/UPI/card breakdown, top staff leaderboard, total asset stats (`available`, `sold`, `damaged`, `in_repair`).
  - `frontdesk`: Sees only their own today's sales + quick-launch buttons for **New Bill (POS)** and **Process Return**.

### 8.4 POS Billing & 2-Step Checkout (`/(app)/pos/`)
1. **Product & Unit Selection:**
   - Search items by name/SKU/barcode or tap **Scan Barcode/SN** (`BarcodeScannerModal`).
   - If the product has `trackingType === 'serial'` (or has `inventoryUnits` with `serialNumber`), present a picker listing only `status === 'available'` units, or let the user scan the unit's serial barcode to auto-select it.
   - Enforce `qty <= availableStock` in the cart UI.
   - Display custom fields where `showOnFrontdesk === true`.
2. **Customer Capture:**
   - Optional quick-pick from existing customers (`GET /api/customers`) or type Name, Phone, Email (reminding staff that CRM records are saved when phone or email is provided).
3. **Payment & 2-Step Finalize (`checkout.tsx`):**
   - Payment modes: `Cash`, `UPI`, `Card`, `Split Payment` (array of `{ method, amount }`).
   - **Pre-check:** If `Card` is selected (or included in Split Payment) and `store.cardNumber` is empty, block/warn upfront (mirrors backend check) and prompt Store Admin to configure POS Terminal Number in Store Settings.
   - Generate unique client `invoiceNumber` (e.g., `INV-DDMMYY-XXXX`) if expected by backend schema (`invoiceNumber` is `required: true` on `Invoice`).
   - **Step 1:** `POST /api/invoices` -> receives `draft` invoice `_id`.
   - **Step 2:** Immediately call `POST /api/invoices/:id/finalize` -> commits `InventoryUnit` (`sold`), `Transaction`, `StoreAudit`, and `Customer`.
4. **Receipt & Dispatch (`receipt/[id].tsx`):**
   - **Download / Share PDF:** Download `/api/invoices/:id/download` via `FileSystem.downloadAsync` with Bearer header (or open `/api/invoices/public/:invoiceNumber/download?token=...`) and trigger `Sharing.shareAsync()`.
   - **One-Tap Dispatch:** Buttons for **Send Email** (`POST /api/invoices/:id/email`), **Send WhatsApp** (`POST /api/invoices/:id/whatsapp`), **Send SMS** (`POST /api/invoices/:id/sms`) with optional inline prompt if customer phone/email wasn't entered at billing.

### 8.5 Inventory Management (`/(app)/inventory/`)
- **List (`index.tsx`):** FlashList of items with status pills (`Available`, `Shortage`, `Out of Stock`), filter chips by category/status, and quick barcode scan lookup.
- **Detail (`[id].tsx`):** Shows pricing (`purchasePrice`, `sellingPrice`, `mrp`, `tax`, `discount`), `unitDetails`, `stockSettings`, `customFields`, and segmented tabs for `inventoryUnits` by status (`available`, `sold`, `damaged`, `in_repair`).
- **Create / Edit (`form.tsx` — Admin Only):**
  - Respects `store.itemModalSectionOrder` for section ordering (`productInfo`, `tracking`, `pricing`, `bulkStock`, `summary`).
  - If `trackingType` is `quantity` or `non-tracked`, show a numeric `bulkQuantity` stepper.
  - If `trackingType` is `serial` / `batch` / `lot` / `batch-expiry`, show an interactive **Serial/MAC Unit List** with a **Continuous Camera Barcode Scanner** to rapidly scan multiple boxes into `inventoryUnits[]`.
  - Render `CustomFieldsForm` filtered by the selected `category` (`applicableCategories`).

### 8.6 Returns, Replacements & Wastage (`/(app)/returns/` & `more/wastage/`)
- **Invoice Search:** `GET /api/returns/invoices/search?query=<text>` (supports invoice #, customer name, phone, or `DD-MM-YYYY`).
- **Return Wizard (`process.tsx`):**
  - Disable items where `isFullyReturned === true`; display `remainingReturnableQty` and `returnedSerials`.
  - Select **Type:** `Replacement` or `Refund`.
  - Select **Condition:** `Good` (returns to stock) or `Defective` (moves to Wastage + requires `defectReason` such as `Defective`, `Damaged`, `Broken`, `Not Working`, `Missing Parts`, `Other` + optional `defectNote`).
  - If **Replacement**: Pick replacement item from inventory where `sellingPrice >= paidOriginalTotal` (pre-filter or disable cheaper items to prevent backend 400 error), scan/select replacement `serialNumber` if serialized, and collect `additionalPaymentMethod` if `priceDifference > 0`.
  - Submit `POST /api/returns/process`.
- **Wastage (`more/wastage/` — Admin Only):**
  - Fetches `GET /api/wastage` -> KPI cards (`totalPieces`, `totalWastageValue`, `serializedCount`) + list of defective items.
  - Detail actions: Download Wastage PDF (`GET /api/wastage/:id/download`) or share via WhatsApp / SMS / Email.

### 8.7 Customers CRM, Staff, Reports & Store Settings (`/(app)/more/`)
- **Customers:** List + detail purchase timeline + Multi-select checkbox mode for **Bulk WhatsApp** (`POST /api/customers/whatsapp/bulk`).
- **Payment Reports:** Period selector (`Today`, `Yesterday`, `This Week`, `This Month`, plus `This Year`, `All Time`, `Custom Date Range` for `store_admin` only) + Staff filter dropdown + `staffBreakdown` cards.
- **Staff Management (Admin Only):** CRUD for Frontdesk users, including toggle switches for all 7 `permissions` flags (`canViewDashboard`, `canViewItems`, `canCreateItem`, `canEditItem`, `canDeleteItem`, `canViewItemDetails`, `canViewHistory`).
- **Store Settings & Gateways (Admin Only):**
  - Form for business info, PAN/Aadhaar/GST validation, `upiId`, `cardNumber`, `termsAndConditions`.
  - Email config (`Resend` vs `SMTP` host/port/secure/user/pass) + **Test Email** button.
  - WhatsApp config (`whatsappApiUrl`, `whatsappApiKey`) + **Test WhatsApp** button.
  - Custom Field Builder (`POST /api/store/custom-fields`, `DELETE /api/store/custom-fields/:name`).

---

## 9. Android & iOS Specific Setup, Networking & Build Guide

### 9.1 Local Development Networking (Crucial Gotcha)
`server.js` runs on port `5000` on your development machine. Physical phones and emulators resolve `localhost` differently:
- **iOS Simulator:** `http://localhost:5000/api` works directly.
- **Android Emulator:** `localhost` refers to the emulator itself—use `http://10.0.2.2:5000/api`.
- **Physical Android / iOS Device (Expo Go / Dev Client):** Must be on the same Wi-Fi LAN and use your computer's local IP, e.g., `http://192.168.1.x:5000/api` (ensure Windows Firewall allows inbound TCP port `5000`).
- **Android HTTP Cleartext Traffic:** Android 9+ blocks plain `http://` in release/dev builds unless permitted. In `app.config.ts`, configure `expo-build-properties` (`usesCleartextTraffic: true` for dev only; **always use HTTPS** `https://sms.thspragati.com/api` in production!).

### 9.2 Required Permissions in `app.json` / `app.config.ts`
- **iOS (`infoPlist`):**
  - `NSCameraUsageDescription`: `"Used to scan product barcodes and serial numbers during billing and stock entry."`
- **Android (`permissions`):**
  - `android.permission.CAMERA`
  - *(If adding Bluetooth thermal printing later)*: `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT` (Android 12+) + iOS `NSBluetoothAlwaysUsageDescription`.

### 9.3 Building & Distributing with EAS (`eas.json`)
1. Install EAS CLI: `npm install -g eas-cli` and run `eas login` + `eas build:configure`.
2. Define 3 profiles in `eas.json`:
   - `development`: `developmentClient: true`, `distribution: "internal"` (APK for Android, simulator/ad-hoc for iOS).
   - `preview`: Internal QA builds (`apk` on Android so store staff can sideload and test immediately).
   - `production`: `app-bundle` (`.aab`) for Google Play Store and App Store archive (`.ipa`) for Apple App Store.
3. Configure `EXPO_PUBLIC_API_URL` per EAS environment (`eas env:create`).

---

## 10. Phased Development Roadmap

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 1: Foundation & Auth** | Project setup, TypeScript models, API client, SecureStore, Login, Role Guard, `TENANT_SUSPENDED` lock screen | Working Admin & Frontdesk login against `sms-backend`; global 401/403 handling |
| **Phase 2: Inventory & Scanner** | Item list, Unit detail view, Category/Status filters, Camera Barcode/SN scanner, Admin Add/Edit Item + Custom Fields | Full stock visibility & rapid serial/MAC scanning |
| **Phase 3: POS Billing & PDFs** | POS Cart, Serial unit picker, Payment modal (Cash/UPI/Card/Split), 2-step `create` -> `finalize`, PDF download/share, Email/SMS/WA | End-to-end mobile checkout & receipt sharing |
| **Phase 4: Returns & Wastage** | Invoice search, Return/Replacement wizard with price & serial checks, Wastage dashboard & Spec Sheet sharing | Complete post-sale lifecycle on mobile |
| **Phase 5: CRM, Analytics & Admin** | Payment Stats dashboard, Customer CRM + Bulk WhatsApp, Staff CRUD, Store & Gateway Settings + Test tools, Audit logs | Feature parity with web portal |
| **Phase 6: Backend Hardening & Release** | Add `/api/auth/me` + `permissions` in frontdesk login, add server-side `?search=`/`?barcode=` on `/api/items`, fix PDF tax/discount labels, EAS Store builds | Production-ready iOS & Android store submissions |
