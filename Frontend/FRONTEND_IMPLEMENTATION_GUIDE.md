# SMS Mobile App (`Frontend`) — Complete Backend Analysis & Expo Implementation Blueprint

> **Target Stack:** Expo SDK 52 (`~52.0.49`) • Expo Router v4 (`~4.0.22`) • React Native `0.76.9` • TypeScript (`strict: true`)  
> **Backend Analyzed:** `sms-backend` (Express 5 + MongoDB + Pragati Control Plane)  
> **Platforms:** Android & iOS

---

## 1. Executive Summary: What Exists Today vs. What We Must Build

### 1.1 Current State of `Frontend/`
Your `Frontend` directory is currently a freshly initialized **Expo SDK 52** template with:
- `expo-router` (`app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/two.tsx`, `app/modal.tsx`)
- `react-native-reanimated`, `expo-symbols`, `expo-constants`, `expo-linking`, `expo-web-browser`
- TypeScript `strict: true` with `@/*` path alias mapped to `./*`

### 1.2 What `sms-backend` Provides
`sms-backend` is a multi-tenant **Store Management System (SMS)** running on **two MongoDB databases**:
1. **SMS Primary DB (`config/db.js`)**: Stores business data (`Store`, `Item`, `InventoryUnit`, `Invoice`, `Customer`, `Transaction`, `StoreAudit`, `ReturnRecord`, `License`, `Organisation`, `AuditLog`, `Category`, `History`).
2. **Pragati Control Plane DB (`models/controlPlane.js`)**: Stores tenant licensing/status (`PragatiTenant`) and user identities (`PragatiUser` & `Frontdesk` in the shared `users` collection).

Because of this architecture, the mobile app is **not just a simple CRUD app**—it must implement:
- **Unified Login & Session Lifecycle** (including **Single-Device Admin Lock** and **Live Frontdesk Access Gate**).
- **Unit-Level Serial/MAC & Bulk Inventory Management** with camera barcode scanning.
- **2-Step POS Billing (`Draft` → `Finalize`)** with Cash/UPI/Card/Split payments and authenticated PDF sharing/Email/WhatsApp/SMS dispatch.
- **Returns, Replacements & Defective Wastage Workflows** with strict price & serial verification.
- **Dynamic 19-Type Custom Field Engine** driven by `Store.productCustomFields`.
- **Role-Gated Views** (`store_admin` vs `frontdesk`).

---

## 2. Authentication, Single-Session Control & Error Codes (Critical!)

`sms-backend` (`routes/authRoutes.js`, `controllers/authController.js`, `middlewares/auth.js`) enforces strict multi-tenant and session-linked authentication. **Every API request in the frontend must respect these rules.**

### 2.1 Auth Endpoints (`/api/auth`)
| Method | Endpoint | Auth | Payload / Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/unified-login` | Public | `{ slug, username, password }` — **Recommended for Mobile Login.** Automatically resolves `store_admin` (PragatiUser) or `frontdesk` (`frontdeskEmail` scoped to `storeId`). Returns `{ success, role: 'admin' \| 'frontdesk', token, store \| user }`. |
| `POST` | `/api/auth/login` | Public | `{ slug, username, password }` — Explicit Store Admin login. |
| `POST` | `/api/auth/frontdesk-login` | Public | `{ slug, username, password }` — Explicit Frontdesk login (`username` = email). |
| `POST` | `/api/auth/logout` | Bearer | Store Admin logout **atomically clears** `isAdminLoggedIn: false`, `frontdeskAccessOpen: false`, `adminSessionId: null`, immediately locking out all Frontdesk devices. |
| `GET` | `/api/auth/session-status` | Bearer | Also aliased as `GET /api/auth/frontdesk-access`. Returns `{ success, valid, role, adminLoggedIn, frontdeskAccessOpen }`. |
| `PUT` | `/api/auth/frontdesk-access` | Admin Bearer | `{ isOpen: boolean }` — Allows Store Admin to **Open / Close Frontdesk Access live** without logging out. |
| `PUT` | `/api/auth/change-credentials` | Bearer | `{ currentPassword, newUsername?, newPassword }` — Updates password/username in Pragati (Admin) or Frontdesk DB. |

### 2.2 Single-Device Admin & Linked Frontdesk Rules
1. **Single Active Admin Session:** Logging in as `store_admin` generates a new `adminSessionId` and invalidates any previous Admin device's token.
2. **Frontdesk Depends on Active Admin:** A `frontdesk` user can only log in and call APIs when:
   - The Store Admin currently has a valid active 24-hour session (`isAdminLoggedIn: true`),
   - The Frontdesk token's `adminSessionId` matches the Admin's current `adminSessionId`, AND
   - `store.frontdeskAccessOpen === true`.
3. **24-Hour JWT Expiry:** Admin tokens expire in `1d`; Frontdesk tokens expire at `min(24h, remainingAdminSeconds)`. There is **no refresh token endpoint**, so the app must handle `401` cleanly.

### 2.3 Global Error Code Matrix (Must Handle in Axios Interceptor)
| HTTP | `error.response.data.code` | Meaning | Required Frontend Action |
| :--- | :--- | :--- | :--- |
| `401` | `TOKEN_INVALID` / `USER_NOT_FOUND` | Missing, invalid, or 24h expired JWT | Clear `SecureStore`, reset auth store, redirect to `/(auth)/login`. |
| `401` | `ADMIN_SESSION_REPLACED` | Admin logged in from another device | Clear session, redirect to `/(auth)/login`, show alert: *"Logged in from another device."* |
| `401` | `ADMIN_SESSION_REVOKED` | Admin session expired or logged out | Clear session, redirect to `/(auth)/login`. |
| `403` | `TENANT_SUSPENDED` | Pragati suspended/revoked the store | Clear session, route to `/blocked?reason=suspended` showing Techhansa support info. |
| `403` | `ADMIN_NOT_LOGGED_IN` | Frontdesk tried acting while Admin is offline | Lock/redirect Frontdesk to `/blocked?reason=admin_offline` (with "Retry / Check Status" button). |
| `403` | `ADMIN_SESSION_CHANGED` | Admin re-logged in on a new session | Prompt Frontdesk to re-login (`/(auth)/login`). |
| `403` | `FRONTDESK_ACCESS_CLOSED` | Admin toggled Frontdesk Access OFF | Lock/redirect Frontdesk to `/blocked?reason=access_closed`. |
| `429` | *(Rate Limiter)* | >20 logins/15m or >1000 API calls/15m | Show friendly cooldown toast; never auto-retry in a tight loop. |

> **Frontend Polling / Heartbeat Pattern:** While a `frontdesk` user is logged in, call `GET /api/auth/session-status` on app foreground (`AppState` change to `'active'`) and every ~30–60s on POS screens so the cashier is notified immediately if the Admin closes Frontdesk access.

---

## 3. Complete Backend Feature & API Mapping

### 3.1 Store Profile, Settings & Integrations (`/api/store`)
- `GET /api/store` — Fetches store profile (`name`, `code`, `owner`, `businessType`, `gstNumber`, `panNumber`, `aadhaarNumber`, address fields, `upiId`, `cardNumber`, `termsAndConditions`, `productCustomFields[]`, `itemModalSectionOrder[]`, `frontdeskAccessOpen`, email/WhatsApp settings).
- `PUT /api/store` — Updates store profile. **Frontend Validation Rules (from `models/Store.js`):**
  - `panNumber`: empty or `/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/`
  - `aadhaarNumber`: empty or `/^\d{4} \d{4} \d{4}$/`
  - Never send `storeId`, `entityId`, `code`, `status`, `licenseKey`, `licenseJwt`, `licenseExpiry` (backend strips them).
- `POST /api/store/custom-fields` — Create or upsert a custom field definition.
- `DELETE /api/store/custom-fields/:name` — Delete a custom field.
- `POST /api/store/test-email` — Test **Resend** or **SMTP** configuration.
- `POST /api/store/test-whatsapp` — Test **WhatsApp Gateway** (`whatsappApiUrl`, `whatsappApiKey`).

### 3.2 Inventory & Asset Tracking (`/api/items`)
- `GET /api/items/asset-stats` — Returns `{ totalAssets, activeCirculation, available, assigned, inRepair, damaged, sold }`.
- `GET /api/items?page=1&limit=100` — Paginated (`max 100/page`). Aggregates `InventoryUnit` documents per item and computes: `totalStock`, `availableStock`, `assignedStock`, `inRepairStock`, `damagedStock`, `wastageStock`, `soldStock`, `status` (`'Available' | 'Shortage' | 'Out of Stock'`), and `inventoryUnits[]`.
- `GET /api/items/:id` — Full item + `inventoryUnits[]`.
- `POST /api/items` *(Admin only)* — Creates item or **merges** into existing item if `name + category + companyName + modelName + variant` match (case-insensitive). Accepts:
  - `trackingType`: `'quantity' | 'batch' | 'lot' | 'serial' | 'batch-expiry' | 'non-tracked'`
  - `bulkQuantity` (number, for `quantity`/`non-tracked`) OR `inventoryUnits: [{ serialNumber, macAddress }]`
- `PUT /api/items/:id` *(Admin only)* — Updates item metadata and optionally appends new `bulkQuantity` or `inventoryUnits`.
- `DELETE /api/items/:id` *(Admin only)* — Deletes item and all its `InventoryUnit` records.

### 3.3 POS Billing, Invoices & Payment Stats (`/api/invoices`)
- **2-Step Checkout Flow (Mandatory):**
  1. `POST /api/invoices` — Creates invoice in **`draft`** status.
     - Validates `store.cardNumber` if `paymentMethod === 'Card'` or `splitPayments` contains `'Card'` (returns `400` if terminal number is missing).
     - Auto-sets `billedBy` (`frontdeskName` for Frontdesk, `store.name` for Admin).
  2. `POST /api/invoices/:id/finalize` — **Commits the sale**:
     - Updates matching `InventoryUnit` rows to `status: 'sold'`, `assignedTo: invoiceNumber`.
     - Inserts `StoreAudit` (`SOLD_ITEM`) and `Transaction` (`Billed Item`).
     - Upserts `Customer` CRM record if `customerPhone` or `customerEmail` is valid (not `'N/A'`).
     - Sets `invoice.status = 'finalized'`.
- `POST /api/invoices/:id/revoke` — Rolls back `InventoryUnit` to `'available'`, removes `Transaction` & `StoreAudit`, subtracts from `Customer.totalSpent`, and deletes the invoice.
- `GET /api/invoices?limit=200` & `GET /api/invoices/:id` (accepts `_id`, `invoiceNumber`, or `RPL-`/`RET-` record number).
- `GET /api/invoices/:id/download` *(Bearer)* & `GET /api/invoices/public/:invoiceNumber/download?token=<downloadToken>` *(Public PDF)*.
- `POST /api/invoices/:id/email` (`{ email? }`), `POST /api/invoices/:id/sms` (`{ phone? }`), `POST /api/invoices/:id/whatsapp` (`{ phone? }`).
- `GET /api/invoices/stats/payments?period=&startDate=&endDate=&staff=`
  - `period`: `'today' | 'yesterday' | 'week' | 'month' | 'year' | 'all' | 'custom'`
  - **Frontdesk restriction enforced by backend:** Only returns that frontdesk user's own invoices/refunds and caps date range to the **current month** (`year`/`all` become `month`).

### 3.4 Returns & Replacements (`/api/returns`)
- `GET /api/returns/invoices/search?query=` — Searches finalized invoices by invoice #, customer name, phone, or date (`DD-MM-YYYY` / `YYYY-MM-DD`). Returns augmented items with `alreadyReturnedQty`, `remainingReturnableQty`, `isFullyReturned`, `returnedSerials`, and `lastReturn`.
- `POST /api/returns/process` — Payload:
  ```json
  {
    "type": "refund | replacement",
    "originalInvoiceNumber": "INV-...",
    "returnedItem": { "itemId": "...", "name": "...", "quantity": 1, "serialNumber": "..." },
    "condition": "good | defective",
    "defectReason": "Defective | Damaged | Broken | Not Working | Missing Parts | Other",
    "defectNote": "...",
    "replacementItem": { "itemId": "...", "name": "...", "serialNumber": "..." },
    "additionalPaymentMethod": "Cash | UPI | Card",
    "refundMethod": "Cash | UPI | Card",
    "notes": "..."
  }
  ```
  - **Strict Backend Rule:** For `replacement`, `replacementProduct.sellingPrice >= paidOriginalTotal`. Cheaper replacements are rejected with `400`.
- `GET /api/returns?type=&limit=100` & `GET /api/returns/:id`.

### 3.5 Wastage & Defective Stock (`/api/wastage`) — *Admin Only (Protected Routes)*
- `GET /api/wastage` — Returns `{ count, summary: { totalPieces, totalWastageValue, serializedCount }, data: [...] }`.
- `GET /api/wastage/:id/download` — Authenticated PDF download.
- `POST /api/wastage/:id/whatsapp`, `POST /api/wastage/:id/sms`, `POST /api/wastage/:id/email`.
- Public links: `GET /api/wastage/public/:id` (HTML sheet) and `GET /api/wastage/public/:id/download` (PDF).

### 3.6 Customers, Staff, Transactions & Audits
- **Customers (`/api/customers`):** `GET /api/customers?limit=200`, `GET /api/customers/:id`, `POST /api/customers/whatsapp/bulk` (`{ customerIds, message }`).
- **Frontdesk Staff (`/api/frontdesks` — *Admin Only*):** Full CRUD (`GET`, `POST`, `PUT`, `DELETE`) with 7 permission flags (`canViewDashboard`, `canViewItems`, `canCreateItem`, `canEditItem`, `canDeleteItem`, `canViewItemDetails`, `canViewHistory`).
- **Transactions (`/api/transactions`):** `GET /api/transactions?limit=200`, `POST /api/transactions`.
- **Store Audits (`/api/audits`):** `GET /api/audits?limit=200`, `POST /api/audits`.

---

## 4. Backend Limitations Frontend Must Work Around (or Enhance)

1. **No Server-Side Search on `GET /api/items`:** `GET /api/items` only accepts `page` and `limit` (max 100). If a store has >100 items, the mobile app must either paginate through all pages into React Query / memory for barcode/name search, or add `?search=` / `?barcode=` to `itemController.js`.
2. **Frontdesk `permissions` Not Returned on Login:** `unifiedLogin` / `loginFrontdesk` return `{ id, storeId, name, email, role: 'frontdesk' }` without the 7 `permissions` flags, and `GET /api/frontdesks` is Admin-only. Right now, backend route guards enforce `authorize('store_admin', 'superadmin', 'admin')` on `POST/PUT/DELETE /api/items`, `/api/frontdesks/*`, and `/api/wastage/*`. Treat those routes as **Store Admin-only** in the mobile UI unless you also update the backend to return `permissions` and expose `GET /api/auth/me`.
3. **No Image Upload Route Mounted:** `middlewares/upload.js` exists, but no upload route or `imageUrl` field exists on `Item`/`Store`. Don't build product photo upload UI until a backend route is wired.
4. **NoSQL Sanitizer Strips `.` and `$` Keys:** Never send JSON keys containing dots (`.`) or starting with `$` in request bodies/query params.
5. **CORS & Dev URLs:** Native Android/iOS HTTP requests have no `Origin` header (always allowed by `server.js`), while `expo start --web` sends `http://localhost:8081` (must be added to `ALLOWED_ORIGINS` in `sms-backend/.env` with `NODE_ENV=development`).

---

## 5. What Packages to Install in `Frontend` (Expo SDK 52)

Per `Frontend/AGENTS.md`, **always use `npx expo install`** so versions match Expo SDK `~52.0.49`:

```bash
cd Frontend

# 1. Expo native & utility modules
npx expo install expo-secure-store expo-camera expo-file-system expo-sharing expo-print @react-native-community/netinfo

# 2. State, networking, forms & validation
npm install axios @tanstack/react-query zustand react-hook-form zod @hookform/resolvers

# 3. Performance lists & icons
npx expo install @shopify/flash-list lucide-react-native react-native-svg
```

> **Expo Go vs. Development Build Note:**
> All packages above (`expo-camera`, `expo-secure-store`, `expo-file-system`, `expo-sharing`, `expo-print`) work in **Expo Go** on SDK 52 for rapid testing! You only need a custom Development Build (`eas build --profile development` / `npx expo run:android`) if you later add native Bluetooth thermal receipt printing (`react-native-ble-plx`) or in-app native PDF rendering (`react-native-pdf`).

---

## 6. What We Have to Create in `Frontend/` (Architecture & File Plan)

> **Incremental Creation Rule:** **NEVER** create all folders and placeholder/empty files at once. Create each file and folder **only** when actively building that specific module.

### 6.1 Reference Module Structure (`sms-frontend`)
Follow the `sms-frontend` module & component naming convention when implementing features in `Frontend/src/` (adapted to `.ts`/`.tsx` for React Native + Expo):
- `src/config/api.ts` (API base URL & client config)
- `src/utils/` (`invoiceHelpers.ts`, `storage.ts`, `tabAuth.ts` / session helpers)
- `src/components/`:
  - `Billing.tsx`
  - `CustomerManager.tsx`
  - `DashboardStats.tsx`
  - `Footer.tsx`
  - `FrontdeskManager.tsx`
  - `HistoryLogs.tsx`
  - `InventoryTable.tsx`
  - `InvoiceDetailModal.tsx`
  - `ItemModal.tsx`
  - `LoginScreen.tsx`
  - `Navbar.tsx`
  - `PaymentMiniWidget.tsx`
  - `PaymentTracking.tsx`
  - `ReturnRefundModal.tsx`
  - `Sidebar.tsx`
  - `StoreProfile.tsx`
  - `TechnicalSpecs.tsx`
  - `WastageManager.tsx`

Keep Expo Router routes inside `Frontend/app/` (matching your existing `tsconfig.json` & `package.json`) and organize non-route code in `Frontend/src/`:

```text
Frontend/
├── app/                                # Expo Router screens ONLY
│   ├── _layout.tsx                     # Root providers: QueryClient, AuthGate, Toast, StatusBar
│   ├── blocked.tsx                     # Lock screen: TENANT_SUSPENDED, ADMIN_NOT_LOGGED_IN, FRONTDESK_ACCESS_CLOSED
│   ├── modal.tsx                       # Optional quick info / scanner modal
│   ├── (auth)/
│   │   ├── _layout.tsx
│   │   └── login.tsx                   # Unified Login (Workspace Slug + Username/Email + Password)
│   └── (app)/                          # Authenticated workspace
│       ├── (tabs)/                     # Role-aware Bottom Tabs
│       │   ├── _layout.tsx             # Tabs: Home, POS, Inventory, Invoices, More
│       │   ├── index.tsx               # Dashboard (KPIs, Today Stats, Quick Actions, Frontdesk Access Toggle for Admin)
│       │   ├── pos.tsx                 # POS Cart, Barcode/SN Scan, Customer Picker
│       │   ├── inventory.tsx           # Product Catalog + Stock Badges + Quick Scan
│       │   ├── invoices.tsx            # Invoice History + Search + Status Filters
│       │   └── more.tsx                # Menu Hub (Returns, Wastage, CRM, Reports, Staff, Settings, Audits, Logout)
│       ├── pos/
│       │   ├── checkout.tsx            # Payment Method (Cash/UPI/Card/Split) + 2-Step Draft->Finalize
│       │   └── receipt/[id].tsx        # Success Screen: Download/Share PDF, Email, WhatsApp, SMS
│       ├── inventory/
│       │   ├── [id].tsx                # Item Details + Serial/MAC Unit Tabs (Available/Sold/Damaged)
│       │   └── form.tsx                # Admin Add/Edit Item + Batch SN/MAC Scanner + Dynamic Custom Fields
│       ├── invoices/
│       │   └── [id].tsx                # Invoice Detail + Linked ReturnRecord + PDF + Revoke Invoice
│       ├── returns/
│       │   ├── index.tsx               # Search Invoices for Return + Return/Replacement History
│       │   └── process.tsx             # Step-by-step Refund / Replacement Wizard
│       ├── wastage/
│       │   ├── index.tsx               # Admin Wastage Summary + Defective Items List
│       │   └── [id].tsx                # Wastage Detail + PDF/WhatsApp/SMS/Email
│       ├── customers/
│       │   ├── index.tsx               # Customer CRM + Multi-select Bulk WhatsApp
│       │   └── [id].tsx                # Customer Purchase History
│       ├── staff/
│       │   ├── index.tsx               # Admin Frontdesk Staff List
│       │   └── form.tsx                # Admin Create/Edit Frontdesk & 7 Permissions
│       ├── settings/
│       │   ├── store.tsx               # Admin Store Profile, PAN/Aadhaar/GST, UPI/Card, Terms
│       │   ├── gateways.tsx            # Admin Resend/SMTP + WhatsApp Config + Test Buttons
│       │   ├── custom-fields.tsx       # Admin Dynamic Custom Field Builder (19 types)
│       │   └── security.tsx            # Change Password / Username (Admin & Frontdesk)
│       ├── reports.tsx                 # Payment Analytics (Period selector + Staff Breakdown)
│       └── audits.tsx                  # Store Audits & Transactions Feed
└── src/
    ├── api/
    │   ├── client.ts                   # Axios instance, Bearer interceptor, 401/403 code handler
    │   ├── auth.ts                     # unifiedLogin, logout, getSessionStatus, setFrontdeskAccess, changeCredentials
    │   ├── store.ts                    # getStore, updateStore, addCustomField, deleteCustomField, testEmail, testWhatsApp
    │   ├── items.ts                    # getItems (with all-page helper), getItem, createItem, updateItem, deleteItem, getAssetStats
    │   ├── invoices.ts                 # createInvoice, finalizeInvoice, revokeInvoice, getInvoices, getInvoice, getPaymentStats, email/sms/whatsapp
    │   ├── returns.ts                  # searchInvoicesForReturn, processReturnOrReplacement, getReturnRecords, getReturnRecordById
    │   ├── wastage.ts                  # getWastageItems, downloadWastagePDF, whatsapp/sms/email
    │   ├── customers.ts                # getCustomers, getCustomerById, sendBulkWhatsApp
    │   ├── frontdesk.ts                # CRUD frontdesk staff
    │   └── logs.ts                     # getTransactions, getStoreAudits
    ├── store/
    │   ├── authStore.ts                # Zustand store persisted via expo-secure-store
    │   └── cartStore.ts                # POS cart items, serial selections, tax/discount math, customer info
    ├── types/
    │   └── api.ts                      # Exact TypeScript interfaces for every backend schema & response
    ├── components/
    │   ├── ui/                         # Button, Card, Input, Badge, EmptyState, LoadingOverlay, ConfirmDialog
    │   ├── BarcodeScannerModal.tsx     # Expo CameraView scanner (single scan & continuous batch SN/MAC mode)
    │   ├── CustomFieldsRenderer.tsx    # Dynamic renderer for all 19 Store.productCustomFields types
    │   ├── SerialUnitPickerModal.tsx   # Select available serial/MAC units or scan to match
    │   └── RoleGuard.tsx               # Blocks/hides Admin-only UI when role === 'frontdesk'
    ├── hooks/
    │   ├── useSessionMonitor.ts        # AppState + interval check on /api/auth/session-status for frontdesk
    │   └── useNetworkStatus.ts         # NetInfo hook to guard 2-step POS checkout when offline
    └── utils/
        ├── format.ts                   # ₹ INR formatting, IST date formatting, PAN/Aadhaar masks
        ├── pdf.ts                      # Authenticated FileSystem.downloadAsync + Sharing.shareAsync
        └── validation.ts               # Zod schemas matching Mongoose Store/Item/Staff rules
```

---

## 7. Step-by-Step Implementation Guide ("How to Build Each Part")

### Step 1: Environment & API Client (`src/api/client.ts`)
Create `.env` in `Frontend/` using Expo's public env convention:
```env
# Android Emulator: http://10.0.2.2:5000/api
# iOS Simulator:    http://localhost:5000/api
# Physical Phone:   http://192.168.x.x:5000/api
# Production:       https://sms.thspragati.com/api
EXPO_PUBLIC_API_URL=http://192.168.1.10:5000/api
```

In `src/api/client.ts`:
1. Create an Axios instance with `baseURL: process.env.EXPO_PUBLIC_API_URL` and `timeout: 15000`.
2. **Request Interceptor:** Read `token` from `useAuthStore.getState().token` and attach `config.headers.Authorization = \`Bearer \${token}\``.
3. **Response Error Interceptor:** Inspect `error.response?.status` and `error.response?.data?.code`:
   - `401` (`TOKEN_INVALID`, `USER_NOT_FOUND`, `ADMIN_SESSION_REPLACED`, `ADMIN_SESSION_REVOKED`): Call `useAuthStore.getState().clearSession(code, message)` and route to `/(auth)/login` with an alert explaining why.
   - `403` (`TENANT_SUSPENDED`, `ADMIN_NOT_LOGGED_IN`, `ADMIN_SESSION_CHANGED`, `FRONTDESK_ACCESS_CLOSED`):
     - If `TENANT_SUSPENDED` or `ADMIN_NOT_LOGGED_IN` or `FRONTDESK_ACCESS_CLOSED`: Set `lockReason` in `authStore` and route to `/blocked`.
     - If `ADMIN_SESSION_CHANGED`: Clear session and route to `/(auth)/login`.

### Step 2: Secure Auth Store & Root Auth Gate (`src/store/authStore.ts` & `app/_layout.tsx`)
1. Persist `{ token, role, slug, storeId, username, storeName }` in **`expo-secure-store`** (never `AsyncStorage`).
2. Keep `lastSlug` saved separately in `SecureStore` so users don't have to re-type their store slug every 24 hours.
3. On app startup (`app/_layout.tsx`), hydrate `authStore` from `SecureStore`, verify session via `GET /api/auth/session-status` if a token exists, and then hide `SplashScreen`.
4. Wrap the app in `<QueryClientProvider>` and add a `useSegments()` + `useEffect()` redirect guard:
   - Unauthenticated -> `/(auth)/login`
   - Blocked (`lockReason` set) -> `/blocked`
   - Authenticated -> `/(app)/(tabs)`

### Step 3: Unified Login & Live Frontdesk Gate
- **Login Screen (`app/(auth)/login.tsx`):**
  - 3 inputs: `Workspace Slug`, `Username / Staff Email`, `Password` (with eye toggle).
  - Submit to `POST /api/auth/unified-login`.
  - Backend returns `role: 'admin' | 'frontdesk'`. Normalize `'admin'` -> `'store_admin'` internally (or keep `'admin' | 'frontdesk'` consistently).
  - Immediately prefetch `GET /api/store` so `cardNumber`, `upiId`, `productCustomFields`, and `termsAndConditions` are ready before the cashier opens POS.
- **Admin Dashboard Frontdesk Control (`app/(app)/(tabs)/index.tsx`):**
  - Show a live **"Frontdesk Access"** switch (`Open` / `Closed`) visible only to `store_admin`.
  - Toggling it calls `PUT /api/auth/frontdesk-access` with `{ isOpen }`, giving the store owner instant remote control over counter billing from their phone.
- **Admin Logout (`POST /api/auth/logout`):**
  - Warn Store Admin before logging out: *"Logging out will also close active Frontdesk sessions for this store."*

### Step 4: Camera Barcode & Batch Serial Scanner (`src/components/BarcodeScannerModal.tsx`)
Use `expo-camera` (`CameraView` + `useCameraPermissions`):
- **Single-Scan Mode (POS & Inventory Search):** Scans EAN-13 / UPC / Code-128 / QR, triggers haptic/visual beep, returns code immediately, and closes modal.
- **Continuous Batch Mode (Admin Add Stock):** Keeps camera open, checks scanned code against already-scanned items in the list (and highlights duplicates immediately before API submission), and appends `{ serialNumber }` (or toggles between SN and MAC fields) with a live counter badge.
- Remember to configure camera permission strings in `app.json`:
  - `ios.infoPlist.NSCameraUsageDescription`
  - `android.permissions: ["android.permission.CAMERA"]`

### Step 5: Dynamic 19-Type Custom Fields Engine (`src/components/CustomFieldsRenderer.tsx`)
`Store.productCustomFields` defines custom attributes per category. Build a reusable `CustomFieldsRenderer` component that filters fields by `applicableCategories` (matching the item's selected `category`, or all if empty) and switches on `field.type`:
- Text/Numeric: `text`, `textarea`, `number`, `decimal`, `currency`, `percentage`, `email`, `phone`, `url` -> `TextInput` with appropriate `keyboardType` (`numeric`, `decimal-pad`, `email-address`, `phone-pad`, `url`).
- Choices: `dropdown`, `radio` -> Bottom sheet / chip selector using `field.options`.
- Multi-choice: `multiselect`, `checkbox` -> Multi-toggle chip list (`string[]`).
- Boolean: `boolean` -> React Native `Switch`.
- Temporal: `date`, `datetime`, `time` -> Date/Time picker modal.
- Special: `color` (hex swatch picker), `measurement` (`{ val, unit }` matching `invoiceController.js` line 1262!).

### Step 6: POS Cart & 2-Step Checkout (`app/(app)/(tabs)/pos.tsx` & `app/(app)/pos/checkout.tsx`)
1. **Cart State (`src/store/cartStore.ts`):**
   - Stores `items: CartItem[]`, `customerName`, `customerPhone`, `customerEmail`, `discountTotal`, `paymentMethod`, `splitPayments`.
   - For serialized items: store selected `serialNumbers: string[]` (`quantity === serialNumbers.length`).
   - Calculate per-item `price`, `taxRate`, `discountRate`, `subtotal`, `tax`, and `total` matching `Invoice.js` schema.
2. **Checkout Guardrails (`checkout.tsx`):**
   - Check `useNetworkStatus()`: block checkout with a clear message if offline (prevents orphaned drafts or stale serial conflicts).
   - If `paymentMethod === 'Card'` or Split Payment includes `'Card'`, check `store.cardNumber` locally first (and handle 400 from backend gracefully).
   - For `Split Payment`, enforce `sum(splitPayments.amount) === total`.
   - Generate `invoiceNumber` (e.g., `INV-${DDMMYY}-${Math.floor(1000 + Math.random() * 9000)}`).
3. **Execute 2-Step API Sequence:**
   - Call `POST /api/invoices` -> store `draftId` in local component state so if Step 2 fails on a flaky network, a **"Retry Finalize"** button retries `POST /api/invoices/:id/finalize` with the same `draftId` instead of creating duplicate drafts!
   - On finalize success: invalidate React Query caches (`['items']`, `['asset-stats']`, `['invoices']`, `['payment-stats']`, `['customers']`), clear cart, and navigate to `/(app)/pos/receipt/${invoice._id}`.

### Step 7: Authenticated PDF Download & Native Sharing (`src/utils/pdf.ts`)
Because `GET /api/invoices/:id/download` and `GET /api/wastage/:id/download` require the `Authorization: Bearer <token>` header:
1. Build a helper `downloadAndSharePdf(endpointPath, filename)`:
   - Download via `FileSystem.downloadAsync(url, FileSystem.cacheDirectory + filename, { headers: { Authorization: \`Bearer \${token}\` } })`.
   - Verify `result.status === 200`.
   - Open native iOS/Android share & print sheet via `Sharing.shareAsync(result.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' })`.
2. Alternatively, for quick viewing in-app or browser, use the public URL with `downloadToken`: `${API_BASE}/invoices/public/${invoiceNumber}/download?token=${downloadToken}`.

### Step 8: Returns, Replacements & Wastage (`app/(app)/returns/` & `wastage/`)
1. **Search Screen:** Debounced search input calling `GET /api/returns/invoices/search?query=`. Show each invoice with item-level return eligibility (`remainingReturnableQty`, `isFullyReturned` badge, `returnedSerials`).
2. **Process Wizard:**
   - Step 1: Select item from invoice + quantity (up to `remainingReturnableQty`) + serial number (if serialized, pre-populate selectable serials from the invoice excluding `returnedSerials`, or scan with camera).
   - Step 2: Select **Condition** (`Good` vs `Defective`). If `Defective`, require `defectReason` (`Defective`, `Damaged`, `Broken`, `Not Working`, `Missing Parts`, `Other`) + optional `defectNote`.
   - Step 3: Choose **Action**:
     - **Refund:** Choose `refundMethod` (`Cash`, `UPI`, `Card`).
     - **Replacement:** Pick replacement product from inventory **filtering out items where `sellingPrice < paidOriginalTotal`** (explaining the backend's equal-or-higher-value policy). If serialized, scan/pick an `available` serial. If `priceDifference > 0`, pick `additionalPaymentMethod`.
   - Step 4: Submit `POST /api/returns/process`, invalidate `items`, `invoices`, `returns`, `wastage`, and `payment-stats` queries, and offer instant **Download Voucher PDF / Send WhatsApp / Email / SMS** on the generated `replacementInvoiceNumber` or `recordNumber`.

### Step 9: Admin-Only Screens (`RoleGuard`)
Wrap all Admin-only routes (`inventory/form`, `wastage/*`, `staff/*`, `settings/store`, `settings/gateways`, `settings/custom-fields`) in `<RoleGuard allowedRoles={['store_admin', 'admin']}>` AND hide their navigation entry points in `more.tsx` when `role === 'frontdesk'`:
- **Staff Management (`/staff/`):** List staff, toggle active/deleted status, edit 7 granular permission switches, reveal/reset password.
- **Store & Gateway Settings (`/settings/`):** Edit store details (with PAN/Aadhaar regex validation), configure Resend API Key or SMTP credentials + **Send Test Email**, configure WhatsApp Gateway URL/Key + **Send Test WhatsApp**, manage `productCustomFields`.
- **Payment Reports (`/reports`):** Period tabs (`Today`, `Yesterday`, `Week`, `Month`, plus `Year`, `All`, `Custom` hidden for Frontdesk), payment method breakdown cards (`Cash`, `UPI`, `Card`, `Refunds`, `Net Sales`), and `staffBreakdown` list.

---

## 8. Verification & Build Checklist

Before shipping or marking any phase complete (per `Frontend/AGENTS.md`):
1. **TypeScript Check:** `npx tsc --noEmit` (zero errors).
2. **Lint Check:** `npx expo lint` (zero errors).
3. **Device / Emulator Networking Check:**
   - Android Emulator -> `http://10.0.2.2:5000/api`
   - Physical Device -> LAN IP `http://<PC_IP>:5000/api` (Windows Firewall port `5000` open)
   - Production -> `https://sms.thspragati.com/api`
4. **Role & Session E2E Tests:**
   - Store Admin login -> logs out old Admin device with `ADMIN_SESSION_REPLACED`.
   - Store Admin toggles **Frontdesk Access = Closed** -> Frontdesk device immediately shows `FRONTDESK_ACCESS_CLOSED` lock screen.
   - Store Admin logs out -> Frontdesk device shows `ADMIN_NOT_LOGGED_IN`.
   - POS 2-step checkout (`draft` -> `finalize`) decrements `availableStock`, creates `Customer`, generates PDF, and revoking restores stock.
5. **EAS Build Profiles (`eas.json`):**
   - Configure `development`, `preview` (`android.buildType: "apk"` for easy store-staff testing), and `production` (`aab` / `ipa`) using `npx eas-cli@latest build`.
