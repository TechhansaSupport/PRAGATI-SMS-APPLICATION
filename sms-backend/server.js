// Ensure default process timezone is set to Asia/Kolkata (IST) for production Linux/Docker environments
process.env.TZ = process.env.TZ || 'Asia/Kolkata';

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const errorHandler = require('./middlewares/errorHandler');

// Load environment variables (root .env, sms-backend/.env fallback, plus host-injected env)
dotenv.config();
dotenv.config({ path: path.join(__dirname, '.env') });

// Critical environment variable validation
if (!process.env.MONGO_URI && !process.env.MONGODB_URI) {
    console.error('FATAL ERROR: Missing MONGO_URI or MONGODB_URI in environment variables.');
    process.exit(1);
}
if (!process.env.JWT_SECRET) {
    console.error('FATAL SECURITY ERROR: JWT_SECRET environment variable is missing.');
    process.exit(1);
}

// Connect to database
connectDB();

const app = express();

// Trust Hostinger reverse proxy so rate limiting and req.protocol ('https') work accurately
app.set('trust proxy', 1);

// Security HTTP headers
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// Body parser
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Restrict CORS strictly to https://sms.thspragati.com in production
const normalizeOrigin = (url) => (typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '');

const PRODUCTION_ORIGIN = 'https://sms.thspragati.com';
const devOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'http://localhost:8081',
    'http://127.0.0.1:8081'
];

const allowedOrigins = process.env.NODE_ENV === 'development'
    ? Array.from(new Set([
        PRODUCTION_ORIGIN,
        ...devOrigins,
        ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(normalizeOrigin) : []),
        normalizeOrigin(process.env.FRONTEND_URL)
    ].filter(o => o && o !== '*')))
    : [PRODUCTION_ORIGIN];

app.use(cors({
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);
        const cleanOrigin = normalizeOrigin(origin);
        if (allowedOrigins.includes(cleanOrigin)) {
            return callback(null, true);
        }
        return callback(new Error('CORS blocked: Origin not allowed'));
    },
    credentials: true
}));

// NoSQL query sanitizer (strip $ and . operators to prevent injection)
const sanitizeNoSQL = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    for (const key of Object.keys(obj)) {
        if (key.startsWith('$') || key.includes('.')) {
            delete obj[key];
        } else if (typeof obj[key] === 'object') {
            sanitizeNoSQL(obj[key]);
        }
    }
    return obj;
};

app.use((req, res, next) => {
    if (req.body) sanitizeNoSQL(req.body);
    if (req.query) sanitizeNoSQL(req.query);
    if (req.params) sanitizeNoSQL(req.params);
    next();
});

// General API rate limiter
const generalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 1000,
    message: { success: false, message: 'Too many requests. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false
});
app.use('/api', generalApiLimiter);

// Prevent browser/CDN caching for all API routes
app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

// Basic health check route (available at /api/health and /health)
const healthHandler = (req, res) => {
    res.status(200).json({
        status: 'OK',
        service: 'sms-api',
        message: 'SMS Backend API is running',
        timestamp: new Date().toISOString()
    });
};
app.get('/api/health', healthHandler);
app.get('/health', healthHandler);

// Mount routes
app.use('/api/organisations', require('./routes/organisationRoutes'));
app.use('/api/onboarding', require('./routes/onboardingRoutes'));
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/items', require('./routes/itemRoutes'));
app.use('/api/frontdesks', require('./routes/frontdeskRoutes'));
app.use('/api/transactions', require('./routes/transactionRoutes'));
app.use('/api/audits', require('./routes/storeAuditRoutes'));
app.use('/api/invoices', require('./routes/invoiceRoutes'));
app.use('/api/customers', require('./routes/customerRoutes'));
app.use('/api/pragati', require('./routes/pragatiRoutes'));
app.use('/api/store', require('./routes/storeRoutes'));
app.use('/api/returns', require('./routes/returnRoutes'));
app.use('/api/wastage', require('./routes/wastageRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));

// Serve frontend static files & SPA routing in production (or whenever not in local dev mode)
let frontendDistPath = null;
if (process.env.NODE_ENV !== 'development') {
    const possibleDistPaths = [
        path.join(__dirname, 'public'),
        path.join(__dirname, 'dist'),
        path.join(__dirname, '../sms-frontend/dist'),
        path.join(__dirname, '../dist'),
        path.join(__dirname, '../public_html')
    ];
    frontendDistPath = possibleDistPaths.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || null;

    if (frontendDistPath) {
        const setNoCacheHtmlHeaders = (res) => {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        };

        // Serve hashed Vite assets with 1-year immutable cache, but never cache index.html
        app.use(express.static(frontendDistPath, {
            maxAge: '1y',
            immutable: true,
            setHeaders: (res, filePath) => {
                if (filePath.endsWith('.html')) {
                    setNoCacheHtmlHeaders(res);
                }
            }
        }));

        // SPA fallback for all non-/api GET routes
        app.get('{*splat}', (req, res, next) => {
            if (req.path.startsWith('/api')) {
                return next();
            }
            const indexPath = path.resolve(frontendDistPath, 'index.html');
            if (fs.existsSync(indexPath)) {
                setNoCacheHtmlHeaders(res);
                return res.sendFile(indexPath);
            }
            next();
        });
    }
}

// 404 handler for unmatched API routes or missing resources
app.use((req, res) => {
    if (req.path.startsWith('/api')) {
        return res.status(404).json({ success: false, message: 'API route not found' });
    }
    if (frontendDistPath) {
        const indexPath = path.resolve(frontendDistPath, 'index.html');
        if (fs.existsSync(indexPath)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            return res.sendFile(indexPath);
        }
    }
    res.status(404).json({ success: false, message: 'Route not found' });
});

// Centralized error handling middleware (must be last)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
    if (frontendDistPath) {
        console.log(`   Frontend Client: ${frontendDistPath}`);
    }
    console.log(`   Control Plane DB: ${process.env.CONTROL_PLANE_DB_NAME || 'pragati'}`);
    console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
});
