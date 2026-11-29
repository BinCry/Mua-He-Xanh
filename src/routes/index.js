const express = require('express');
const router = express.Router();
const passport = require('passport');
const config = require('../config/env');
const { normalizeImagePath } = require('../utils/imagePaths');

// Controllers
const HomeController = require('../controllers/HomeController');
const ApiController = require('../controllers/ApiController');
const ExploreController = require('../controllers/ExploreController');
const JourneyController = require('../controllers/JourneyController');
const CheckinController = require('../controllers/CheckinController');
const SummaryController = require('../controllers/SummaryController');
const MapController = require('../controllers/MapController');
const PassportController = require('../controllers/PassportController');
const ChatController = require('../controllers/ChatController');
const AgentChatController = require('../controllers/AgentChatController');
const AgentHandoffController = require('../controllers/AgentHandoffController');
const AuthController = require('../controllers/AuthController');
const ShopController = require('../controllers/ShopController');
const ProfileController = require('../controllers/ProfileController');
const PersonalizationController = require('../controllers/PersonalizationController');
const TicketController = require('../controllers/TicketController');
const AdminController = require('../controllers/AdminController');
const AdminTraceController = require('../controllers/AdminTraceController');
const ReviewController = require('../controllers/ReviewController');
const StudioApiController = require('../controllers/StudioApiController');
const UploadController = require('../controllers/UploadController');
const upload = require('../middleware/upload');
const FestivalController = require('../controllers/FestivalController');
const EventController = require('../controllers/EventController');
const CommerceController = require('../controllers/CommerceController');
const WorkshopController = require('../controllers/WorkshopController');
const WorkshopManagementController = require('../controllers/WorkshopManagementController');
const { AgentWorkshopBookingController } = require('../controllers/AgentWorkshopBookingController');

// Middleware
const { ensureAuthenticated, ensureAdmin, ensureManager, ensureTourist } = require('../middleware/auth');
const { agentServiceAuth } = require('../middleware/agentServiceAuth');
const ManagerController = require('../controllers/ManagerController');

// ===== PUBLIC PAGES =====
router.get('/', HomeController.index);
// Journey preferences were retired in favor of a directly browsable tour catalogue.
router.all(['/onboarding', '/journey/onboarding', '/api/journey/onboarding'], ensureAuthenticated, (req, res) => res.redirect('/journey/tours'));
router.get('/checkin', ensureAuthenticated, CheckinController.index);

// Dynamic manifest.json endpoint to keep PWA name and logo synchronized with Admin Settings
router.get('/manifest.json', async (req, res) => {
    try {
        let settings = {};
        if (global._settingsCache) {
            settings = global._settingsCache;
        } else {
            const db = require('../core/database');
            const [rows] = await db.query('SELECT * FROM settings');
            rows.forEach(s => { settings[s.key_name] = s.key_value; });
        }
        
        res.setHeader('Cache-Control', 'public, max-age=3600');
        
        const manifest = {
            "name": settings.brand_name || "Bình Lợi - Miền Tây giữa lòng Sài Gòn",
            "short_name": settings.brand_name || "Bình Lợi",
            "description": settings.brand_subtext || "Hành trình khám phá và chữa lành tại làng quê Bình Lợi",
            "start_url": "/",
            "display": "standalone",
            "background_color": "#ffffff",
            "theme_color": "#922724",
            "orientation": "portrait-primary",
            "icons": [
                {
                    "src": "/images/favicon-192x192.png",
                    "sizes": "192x192",
                    "type": "image/png",
                    "purpose": "any maskable"
                },
                {
                    "src": "/images/favicon-512x512.png",
                    "sizes": "512x512",
                    "type": "image/png",
                    "purpose": "any maskable"
                }
            ]
        };
        
        res.header('Content-Type', 'application/manifest+json');
        res.json(manifest);
    } catch (e) {
        console.error("Error generating manifest dynamically:", e);
        res.header('Content-Type', 'application/manifest+json');
        res.json({
            "name": "Bình Lợi - Miền Tây giữa lòng Sài Gòn",
            "short_name": "Bình Lợi",
            "start_url": "/",
            "display": "standalone",
            "background_color": "#ffffff",
            "theme_color": "#922724",
            "orientation": "portrait-primary",
            "icons": [
                {
                    "src": "/images/favicon-192x192.png",
                    "sizes": "192x192",
                    "type": "image/png",
                    "purpose": "any maskable"
                },
                {
                    "src": "/images/favicon-512x512.png",
                    "sizes": "512x512",
                    "type": "image/png",
                    "purpose": "any maskable"
                }
            ]
        });
    }
});

// Dynamic sitemap.xml for Google Search Console & Search Engine Crawlers
router.get('/sitemap.xml', async (req, res) => {
    try {
        const baseUrl = config.BASE_URL || 'https://dulichbinhloi.com';
        const db = require('../core/database');
        
        const [dests] = await db.query('SELECT slug, updated_at FROM destinations WHERE is_active = 1');
        const [shops] = await db.query(
            "SELECT id, updated_at FROM workshops WHERE is_active = 1 AND catalog_kind = 'shop'"
        );
        const [workshops] = await db.query(
            "SELECT w.id, w.updated_at FROM workshops w JOIN destinations d ON d.id = w.destination_id WHERE w.is_active = 1 AND d.is_active = 1 AND w.catalog_kind = 'workshop'"
        );
        
        const now = new Date().toISOString().split('T')[0];
        
        let urls = [
            { loc: `${baseUrl}/`, priority: '1.0', changefreq: 'daily', lastmod: now },
            { loc: `${baseUrl}/explore`, priority: '0.9', changefreq: 'weekly', lastmod: now },
            { loc: `${baseUrl}/shops`, priority: '0.8', changefreq: 'weekly', lastmod: now },
            { loc: `${baseUrl}/festivals`, priority: '0.7', changefreq: 'monthly', lastmod: now },
            { loc: `${baseUrl}/map`, priority: '0.7', changefreq: 'monthly', lastmod: now },
            { loc: `${baseUrl}/reviews`, priority: '0.6', changefreq: 'daily', lastmod: now }
        ];

        dests.forEach(d => {
            urls.push({
                loc: `${baseUrl}/explore/${d.slug}`,
                priority: '0.8',
                changefreq: 'weekly',
                lastmod: d.updated_at ? new Date(d.updated_at).toISOString().split('T')[0] : now
            });
        });

        shops.forEach(w => {
            urls.push({
                loc: `${baseUrl}/shops/${w.id}`,
                priority: '0.7',
                changefreq: 'monthly',
                lastmod: w.updated_at ? new Date(w.updated_at).toISOString().split('T')[0] : now
            });
        });

        workshops.forEach(w => {
            urls.push({
                loc: `${baseUrl}/workshops/${w.id}`,
                priority: '0.7',
                changefreq: 'monthly',
                lastmod: w.updated_at ? new Date(w.updated_at).toISOString().split('T')[0] : now
            });
        });

        let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
        urls.forEach(u => {
            xml += `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>\n`;
        });
        xml += `</urlset>`;

        res.setHeader('Content-Type', 'application/xml');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(xml);
    } catch (e) {
        console.error("Sitemap generation error:", e);
        res.status(500).send('Error generating sitemap');
    }
});

// Test QR page - shows all destination QR codes for testing
// This diagnostic is deliberately unavailable in production. It is useful on
// a development workstation, but must not publish an operational test surface
// to visitors.
router.get('/test-qr', (req, res, next) => {
    if (process.env.NODE_ENV === 'production') return res.status(404).end();
    return next();
});
router.get('/test-qr', async (req, res) => {
    try {
        const db = require('../core/database');
        const [dests] = await db.query('SELECT name, slug FROM destinations WHERE is_active = 1 ORDER BY name');
        let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Test QR Codes</title>
        <style>body{font-family:sans-serif;padding:20px;background:#1a1a2e;color:white;text-align:center;}
        .grid{display:flex;flex-wrap:wrap;gap:20px;justify-content:center;}
        .card{background:#16213e;padding:20px;border-radius:16px;width:250px;}
        .card img{border-radius:8px;background:white;padding:8px;}
        h1{color:#e94560;}h3{margin:10px 0 5px;font-size:14px;}
        code{font-size:11px;color:#0f3460;background:#e2e2e2;padding:2px 6px;border-radius:4px;}</style></head>
        <body><h1>🔍 Test QR Codes</h1>
        <p>Quét các mã QR bên dưới để test check-in. Mỗi mã chứa slug của địa điểm.</p>
        <div class="grid">`;
        const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[char]));
        for (const d of dests) {
            html += `<div class="card">
                <img src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(d.slug)}" width="180" height="180">
                <h3>${escapeHtml(d.name)}</h3>
                <code>${escapeHtml(d.slug)}</code>
            </div>`;
        }
        html += `</div></body></html>`;
        res.send(html);
    } catch(e) {
        res.status(500).send('Error: ' + e.message);
    }
});

router.get(['/brand-logo.png', '/logo.png'], async (req, res) => {
    try {
        const db = require('../core/database');
        const [rows] = await db.query('SELECT key_value FROM settings WHERE key_name = $1', ['brand_logo']);
        const logoData = rows[0]?.key_value;

        const normalizedLogo = normalizeImagePath(logoData, '/images/logo.png');

        if (normalizedLogo && normalizedLogo.startsWith('data:image')) {
            const matches = normalizedLogo.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
            if (matches && matches.length === 3) {
                const contentType = matches[1];
                const base64Data = matches[2];
                const buffer = Buffer.from(base64Data, 'base64');
                res.setHeader('Content-Type', contentType);
                res.setHeader('Cache-Control', 'public, max-age=86400');
                return res.send(buffer);
            }
        } else if (normalizedLogo && normalizedLogo.startsWith('http')) {
            return res.redirect(normalizedLogo);
        } else if (normalizedLogo) {
            const path = require('path');
            const targetPath = path.join(process.cwd(), 'public', normalizedLogo.replace(/^\//, '').split('?')[0]);
            const fs = require('fs');
            if (fs.existsSync(targetPath)) {
                res.setHeader('Content-Type', 'image/png');
                res.setHeader('Cache-Control', 'public, max-age=86400');
                return fs.createReadStream(targetPath).pipe(res);
            }
        }

        const path = require('path');
        const fs = require('fs');
        const defaultLogo = path.join(process.cwd(), 'public/images/brand-logo.png');
        if (fs.existsSync(defaultLogo)) {
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return fs.createReadStream(defaultLogo).pipe(res);
        }
        const fallbackLogo = path.join(process.cwd(), 'public/images/logo.png');
        if (fs.existsSync(fallbackLogo)) {
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return fs.createReadStream(fallbackLogo).pipe(res);
        }
        return res.status(404).send('Logo not found');
    } catch (e) {
        console.error("Logo generate error:", e);
        const path = require('path');
        const fs = require('fs');
        const defaultLogo = path.join(process.cwd(), 'public/images/brand-logo.png');
        if (fs.existsSync(defaultLogo)) {
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return fs.createReadStream(defaultLogo).pipe(res);
        }
        const fallbackLogo = path.join(process.cwd(), 'public/images/logo.png');
        if (fs.existsSync(fallbackLogo)) {
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return fs.createReadStream(fallbackLogo).pipe(res);
        }
        return res.status(500).send('Logo error');
    }
});

// ===== LEGAL & META VERIFICATION =====
// Keep established aliases available for existing users and OAuth platform settings.
const renderLegalPage = (page, title) => (req, res) => {
    res.render('home/privacy', { title, page });
};

router.get(['/terms', '/terms-of-service', '/dieu-khoan-dich-vu'], renderLegalPage(
    'terms',
    'Điều khoản dịch vụ | Du Lịch Bình Lợi'
));
router.get(['/privacy', '/privacy-policy', '/chinh-sach-bao-mat', '/policy'], renderLegalPage(
    'privacy',
    'Chính sách bảo mật | Du Lịch Bình Lợi'
));
router.get(['/data-deletion', '/xoa-du-lieu'], renderLegalPage(
    'deletion',
    'Hướng dẫn xóa dữ liệu người dùng | Du Lịch Bình Lợi'
));
router.get(['/guide', '/huong-dan'], renderLegalPage(
    'guide',
    'Hướng dẫn sử dụng | Du Lịch Bình Lợi'
));
router.get(['/faq', '/cau-hoi-thuong-gap'], renderLegalPage(
    'faq',
    'Câu hỏi thường gặp | Du Lịch Bình Lợi'
));
router.get(['/contact', '/lien-he'], renderLegalPage(
    'contact',
    'Liên hệ | Du Lịch Bình Lợi'
));


router.get('/explore', ExploreController.list);
router.get('/explore/audio/:slug', ExploreController.audio);
router.get('/explore/:slug', ExploreController.show);

// ===== SHOP =====
// Shop is the established, contact-first product catalogue.  The data that
// managers maintain lives in the legacy workshop catalogue; it must remain
// the source of truth until a separately reconciled product migration exists.
const PublicCatalogController = require('../controllers/PublicCatalogController');
router.get('/api/public/products', PublicCatalogController.products);
router.get('/api/public/workshop-sessions', PublicCatalogController.workshops);
router.get('/shops', ShopController.index);
router.get('/shops/:id', ShopController.show);
// Legacy Shop bookings are archived for reconciliation only.  Shop products
// are contact-first, so no customer or staff route may mutate a booking.
router.get('/my-shops', ensureAuthenticated, (req, res) => res.redirect('/shops'));
router.get('/api/shop/slots', ensureAuthenticated, CommerceController.shopOrdersRetired);
router.post(['/api/shop/book', '/api/shop/cancel', '/api/shop/review'], ensureAuthenticated, CommerceController.shopOrdersRetired);
// Products are arranged by direct contact, not an online checkout.  Keep the
// former endpoints explicit and non-mutating so an old browser tab cannot
// silently create a new order after this policy change.
router.post('/api/products/orders', ensureAuthenticated, CommerceController.shopOrdersRetired);
router.post('/api/products/orders/:id/status', ensureAuthenticated, CommerceController.shopOrdersRetired);
router.post('/api/workshop-sessions/bookings', ensureAuthenticated, CommerceController.createWorkshopBooking);
router.post('/api/workshop-bookings/:id/status', ensureAuthenticated, CommerceController.transitionWorkshopBooking);
router.get(
    '/api/internal/agent/workshop-bookings',
    agentServiceAuth,
    AgentWorkshopBookingController.list
);
router.get('/workshops', WorkshopController.index);
router.get('/my-workshops', ensureAuthenticated, WorkshopController.myBookings);
router.get('/workshops/:id', WorkshopController.show);

// ===== COMMUNITY (Reviews) =====
router.get('/reviews', ReviewController.index);
router.get('/reviews/video-editor', ReviewController.videoEditor);

// ===== MAP =====
router.get('/map', MapController.index);

// ===== JOURNEY (Requires Login) =====
router.all(['/journey', '/journey/', '/hanh-trinh', '/hanh-trinh/'], ensureAuthenticated, (req, res) => res.redirect('/journey/tours'));
router.get(['/journey/tours', '/journey/tours/'], ensureAuthenticated, JourneyController.tours);
router.get('/journey/tours/:id', ensureAuthenticated, JourneyController.tourDetail);
router.all(['/hanh-trinh-cua-toi', '/hanh-trinh-cua-toi/', '/journey/story', '/journey/story/', '/journey/view', '/journey/my-journey', '/journey/create', '/journey/show', '/journey/detail'], ensureAuthenticated, JourneyController.index);
router.all(['/journey/suggestions', '/journey/suggestions/', '/journey/de-xuat', '/journey/de-xuat/'], ensureAuthenticated, (req, res) => res.redirect('/journey/tours'));
router.all(['/journey/confirm', '/journey/confirm/', '/journey/xac-nhan', '/journey/xac-nhan/'], ensureAuthenticated, JourneyController.confirm);
router.all(['/api/journey/lock-toggle', '/journey/lock-toggle'], ensureAuthenticated, JourneyController.lockJourney);
router.all(['/api/journey/delete', '/journey/delete'], ensureAuthenticated, JourneyController.deleteSavedJourney);
router.get('/journey/load-template/:id', ensureAuthenticated, JourneyController.loadTemplate);

// ===== AUTH PAGES =====
router.get('/passport', ensureTourist, PassportController.index);
router.get('/chat', ChatController.index);
router.get('/summary', SummaryController.index);
router.get('/festivals', FestivalController.index);
router.get('/events/:id', EventController.show);

// ===== PROFILE =====
router.get('/profile', ensureTourist, ProfileController.index);
router.get('/personalization', ensureAuthenticated, PersonalizationController.page);
router.get('/tickets', ensureAuthenticated, TicketController.minePage);
router.get('/api/me/personalization', ensureAuthenticated, PersonalizationController.get);
router.patch('/api/me/personalization', ensureAuthenticated, PersonalizationController.settings);
router.patch('/api/me/personalization/items/:key', ensureAuthenticated, PersonalizationController.edit);
router.delete('/api/me/personalization/items/:key', ensureAuthenticated, PersonalizationController.remove);
router.delete('/api/me/personalization/items', ensureAuthenticated, PersonalizationController.clear);
router.get('/profile/edit', ensureTourist, ProfileController.editPage);
router.post('/profile/update', ensureTourist, ProfileController.update);
router.get('/profile/rewards', ensureTourist, ProfileController.rewards);

// ===== ADMIN =====
router.get('/admin', ensureAdmin, AdminController.dashboard);
router.get('/admin/traces', ensureAdmin, AdminTraceController.index);
router.get('/admin/tickets', ensureAdmin, TicketController.adminPage);
router.post('/admin/traces/search', ensureAdmin, AdminTraceController.search);
router.get('/admin/profile', ensureAdmin, ProfileController.staffProfile);
router.post('/api/staff/profile', ensureAuthenticated, (req, res, next) => {
    upload.single('avatar')(req, res, (err) => {
        if (err) {
            const message = err.code === 'LIMIT_FILE_SIZE'
                ? 'Ảnh đại diện tối đa 25MB.'
                : (err.message || 'Không thể tải ảnh đại diện.');
            return res.status(400).json({ success: false, message });
        }
        ProfileController.updateStaffProfile(req, res).catch(next);
    });
});
router.get('/admin/users', ensureAdmin, AdminController.users);
router.get('/admin/destinations', ensureAdmin, AdminController.destinations);
router.get('/admin/settings', ensureAdmin, AdminController.siteSettings);
router.get('/admin/shops', ensureAdmin, AdminController.workshops);
router.get('/admin/workshops', ensureAdmin, WorkshopManagementController.index);
router.get('/admin/reviews', ensureAdmin, AdminController.reviews);
router.get('/admin/events', ensureAdmin, AdminController.events);
// Compatibility for saved staff links.  There is deliberately no Shop-order
// operations screen because Shop has no checkout workflow.
router.get('/admin/product-orders', ensureAdmin, (req, res) => res.redirect('/admin/shops'));
router.post('/api/admin/festivals/registration', ensureAdmin, AdminController.updateFestivalRegistration);
router.get('/admin/posters', ensureAdmin, AdminController.posters);
router.post('/admin/posters', ensureAdmin, upload.single('image'), AdminController.createPoster);
router.post('/admin/posters/delete', ensureAdmin, AdminController.deletePoster);
router.post('/api/admin/reorder-posters', ensureAdmin, AdminController.reorderPosters);
router.get('/admin/journey-templates', ensureAdmin, AdminController.journeyTemplates);
router.get('/admin/studio-templates', ensureAdmin, StudioApiController.adminListTemplates);
router.get('/admin/chat', ensureAdmin, AdminController.chat);
router.get('/admin/agent-review', ensureAdmin, AgentChatController.reviewPage);
router.get('/api/admin/chat-history', ensureAdmin, AdminController.getChatHistory);
router.post('/api/admin/reply-message', ensureAdmin, ApiController.replyMessage);
router.post('/api/delete-conversation', ensureAuthenticated, ApiController.deleteConversation);
router.post('/api/chat/recall-message', ensureAuthenticated, ApiController.recallMessage);
router.post('/api/recall-message', ensureAuthenticated, ApiController.recallMessage);
// ===== SHOP & WORKSHOP PRODUCT API (Admin & Manager) =====
const handleShopProductUpload = (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (err) {
            console.error('Shop Product Image Upload Error:', err);
            return res.status(400).json({ success: false, message: 'Lỗi tải ảnh sản phẩm: ' + err.message });
        }
        next();
    });
};

router.post(['/api/admin/create-shop', '/api/admin/create-shop-product', '/api/manager/create-shop'], ensureManager, handleShopProductUpload, ManagerController.createWorkshop);
router.post(['/api/admin/update-shop', '/api/admin/update-shop-product', '/api/manager/update-shop'], ensureManager, handleShopProductUpload, ManagerController.updateWorkshop);
router.post(['/api/admin/delete-shop', '/api/admin/delete-shop-product', '/api/manager/delete-shop'], ensureManager, ManagerController.deleteWorkshop);
// These legacy names used to write into the Shop catalogue. They cannot map
// exactly to Workshop sessions after the split, so reject them explicitly
// rather than silently creating the wrong data type.
router.post(['/api/admin/create-workshop', '/api/manager/create-workshop', '/api/admin/update-workshop', '/api/manager/update-workshop', '/api/admin/delete-workshop', '/api/manager/delete-workshop'], ensureManager, (req, res) => {
    return res.status(410).json({ success: false, code: 'WORKSHOP_LEGACY_ENDPOINT_RETIRED', message: 'Workshop đã có màn hình và API quản lý riêng.' });
});
router.post('/api/workshop-management/workshops', ensureManager, WorkshopManagementController.createWorkshop);
router.post('/api/workshop-management/workshops/:id', ensureManager, WorkshopManagementController.updateWorkshop);
router.post('/api/workshop-management/sessions', ensureManager, WorkshopManagementController.createSession);
router.post('/api/workshop-management/sessions/:id', ensureManager, WorkshopManagementController.updateSession);

// ===== MANAGER =====
router.get('/manager', ensureManager, ManagerController.index);
router.get('/manager/profile', ensureManager, ProfileController.staffProfile);
router.get('/manager/chat', ensureManager, ManagerController.chat);
router.get('/manager/destination', ensureManager, ManagerController.destination);
router.get('/manager/shops', ensureManager, ManagerController.workshops);
router.get('/manager/workshops', ensureManager, WorkshopManagementController.index);
router.post('/manager/update', ensureManager, ManagerController.updateDestination);
router.get('/api/manager/chat-history', ensureManager, ManagerController.getChatHistory);
router.post('/api/reply-message', ensureManager, ApiController.replyMessage);
router.get('/api/manager/shop-bookings', ensureManager, CommerceController.shopOrdersRetired);
router.post('/api/manager/update-booking-status', ensureManager, CommerceController.shopOrdersRetired);

// ===== AUTH ROUTES =====
router.get('/auth/login', AuthController.loginPage);
router.get('/auth/register', (req, res) => res.redirect('/auth/login'));
router.post('/auth/login', AuthController.handlePasswordLogin);
router.get('/admin/login', AuthController.adminLoginPage);
router.get('/auth/logout', AuthController.logout);

// Helper for canonical OAuth callback URLs (Du lịch Bình Lợi)
function getOAuthCallbackUrl(req, routePath) {
    const host = req.get('host') || '';
    if (host.includes('localhost') || host.includes('127.0.0.1')) {
        return `http://${host}${routePath}`;
    }
    return `https://www.dulichbinhloi.com${routePath}`;
}

// Google OAuth
router.get('/auth/google', (req, res, next) => {
    if (!config.auth.google.clientId || config.auth.google.clientId === 'MISSING_CLIENT_ID') {
        return res.redirect('/auth/login?error=Lỗi cấu hình Google: Thiếu Client ID trên Server.');
    }
    const dynamicCallbackUrl = getOAuthCallbackUrl(req, '/auth/google/callback');

    const loginHint = req.query.email || req.query.login_hint;
    const authOptions = { 
        scope: ['profile', 'email'],
        callbackURL: dynamicCallbackUrl
    };
    if (loginHint) {
        authOptions.loginHint = loginHint;
    }

    passport.authenticate('google', authOptions)(req, res, next);
});
router.get('/auth/google/callback', (req, res, next) => {
    const dynamicCallbackUrl = getOAuthCallbackUrl(req, '/auth/google/callback');

    passport.authenticate('google', { 
        failureRedirect: '/auth/login',
        callbackURL: dynamicCallbackUrl
    })(req, res, next);
}, AuthController.oauthCallback);

// Facebook OAuth
router.get('/auth/facebook', (req, res, next) => {
    if (!config.auth.facebook.appId || config.auth.facebook.appId === 'MISSING_APP_ID') {
        return res.redirect('/auth/login?error=Lỗi cấu hình Facebook: Thiếu App ID trên Server.');
    }
    const dynamicCallbackUrl = getOAuthCallbackUrl(req, '/auth/facebook/callback');

    passport.authenticate('facebook', { 
        scope: ['public_profile', 'email'],
        callbackURL: dynamicCallbackUrl
    })(req, res, next);
});
router.get('/auth/facebook/callback', (req, res, next) => {
    const dynamicCallbackUrl = getOAuthCallbackUrl(req, '/auth/facebook/callback');

    passport.authenticate('facebook', { 
        callbackURL: dynamicCallbackUrl
    }, (err, user, info) => {
        console.log('=== FACEBOOK CALLBACK DEBUG ===');
        console.log('Error:', err);
        console.log('User:', user ? user.id : 'NULL');
        console.log('Info:', info);
        console.log('===============================');
        
        if (err) {
            console.error('Facebook Auth Error:', err);
            const detailErr = err.message || JSON.stringify(err);
            return res.redirect('/auth/login?error=' + encodeURIComponent('Lỗi Facebook: ' + detailErr));
        }
        if (!user) {
            const msg = (info && info.message) ? info.message : (info ? JSON.stringify(info) : 'Đăng nhập Facebook thất bại');
            return res.redirect('/auth/login?error=' + encodeURIComponent('Lỗi Facebook: ' + msg));
        }
        
        req.logIn(user, (loginErr) => {
            if (loginErr) {
                console.error('Facebook Login Session Error:', loginErr);
                return res.redirect('/auth/login?error=' + encodeURIComponent('Lỗi tạo phiên đăng nhập'));
            }
            AuthController.oauthCallback(req, res, next);
        });
    })(req, res, next);
});

// ===== API ROUTES =====
router.all('/api/session', ApiController.session);
router.all('/api/session/:uuid', ApiController.session);
router.get('/api/destinations', ApiController.destinations);
router.get('/api/destinations/:slug', ApiController.destinationDetails);
router.post('/api/journey', ensureAuthenticated, ApiController.journey);
router.post('/api/journey/update-stop', ensureAuthenticated, ApiController.updateJourneyStop);
router.post('/api/checkin', ensureAuthenticated, ApiController.checkin);
router.post('/api/agent/chat', ensureAuthenticated, AgentChatController.chat);
router.post('/api/agent/handoff/preview', ensureAuthenticated, AgentHandoffController.preview);
router.post('/api/agent/handoff/send', ensureAuthenticated, AgentHandoffController.send);
router.get('/api/tickets/mine', ensureAuthenticated, TicketController.mine);
router.get('/api/tickets/:id', ensureAuthenticated, TicketController.detail);
router.get('/api/admin/tickets', ensureAdmin, TicketController.adminList);
router.post('/api/admin/tickets/:id/assign', ensureAdmin, TicketController.assign);
router.patch('/api/admin/tickets/:id/status', ensureAdmin, TicketController.updateStatus);
router.delete('/api/agent/conversation', ensureAuthenticated, AgentChatController.clear);
router.get('/api/admin/agent/approvals', ensureAdmin, AgentChatController.pendingApprovals);
router.post('/api/admin/agent/receipt', ensureAdmin, AgentChatController.inspectReview);
router.post('/api/admin/agent/resume', ensureAdmin, AgentChatController.resume);
router.post('/api/send-message', ensureAuthenticated, ApiController.sendMessage);
router.get('/api/get-messages', ApiController.getMessages);
router.get('/api/soundscapes', ApiController.getSoundscapes);

// Destination interactions
router.post('/api/destination/like', ensureAuthenticated, ApiController.like);
router.post('/api/destination/save', ensureAuthenticated, ApiController.save);
router.post('/api/destination/add-to-journey', ensureAuthenticated, ApiController.addToJourney);

// Review API
router.post('/api/reviews', ensureAuthenticated, ReviewController.create);
router.post('/api/reviews/like', ensureAuthenticated, ReviewController.toggleLike);
router.post('/api/reviews/comment', ensureAuthenticated, ReviewController.comment);
router.get('/api/reviews/comments', ReviewController.getComments);
router.get('/api/reviews/engagement', ReviewController.engagement);
router.get('/api/reviews/engagement/stream', ReviewController.engagementStream);
router.post('/api/reviews/delete-comment', ensureAuthenticated, ReviewController.deleteComment);
router.post('/api/reviews/delete', ensureAuthenticated, ReviewController.delete);

// Bình Lợi Studio APIs
router.get('/api/studio/templates', StudioApiController.getTemplates);
router.get('/api/studio/templates/:id', StudioApiController.getTemplateById);
router.get('/api/studio/destinations', StudioApiController.getDestinations);
router.post('/api/studio/generate-location-video', StudioApiController.generateLocationVideo);
router.post('/api/studio/save-project', StudioApiController.saveProject);
router.get('/api/studio/projects', StudioApiController.getUserProjects);
router.get('/api/studio/projects/:id', StudioApiController.loadProject);
router.post('/api/studio/delete-project', ensureAuthenticated, StudioApiController.deleteProject);

// Admin Studio Template APIs
router.post('/api/admin/save-studio-template', ensureAdmin, StudioApiController.adminSaveTemplate);
router.post('/api/admin/delete-studio-template', ensureAdmin, StudioApiController.adminDeleteTemplate);
router.post('/api/admin/toggle-studio-template', ensureAdmin, StudioApiController.adminToggleTemplate);

// Profile API
router.post('/api/redeem-reward', ensureAuthenticated, ProfileController.redeemReward);

// Admin API - Users
router.post('/api/admin/create-user', ensureAdmin, AdminController.createUser);
router.post('/api/admin/update-user', ensureAdmin, AdminController.updateUser);
router.post('/api/admin/delete-user', ensureAdmin, AdminController.deleteUser);

// Admin API - Destinations
router.post('/api/admin/resolve-maps-link', ensureAdmin, AdminController.resolveMapsLink);
router.post('/api/admin/create-destination', ensureAdmin, AdminController.createDestination);
router.post('/api/admin/update-destination', ensureAdmin, AdminController.updateDestination);
router.post('/api/admin/delete-destination', ensureAdmin, AdminController.deleteDestination);
router.post('/api/admin/toggle-destination', ensureAdmin, AdminController.toggleDestination);

// Admin API - Reviews
router.post('/api/admin/delete-review', ensureAdmin, AdminController.deleteReview);
router.post('/api/admin/create-soundscape', ensureAdmin, upload.single('audio'), AdminController.createSoundscape);
router.post('/api/admin/delete-soundscape', ensureAdmin, AdminController.deleteSoundscape);

// Admin API - Events
router.post('/api/admin/create-event', ensureAdmin, AdminController.createEvent);
router.post('/api/admin/update-event', ensureAdmin, AdminController.updateEvent);
router.post('/api/admin/delete-event', ensureAdmin, AdminController.deleteEvent);

// Admin API - Settings
router.post('/api/admin/update-settings', ensureAdmin, AdminController.updateSettings);

// Admin API - Journey Templates
router.post('/api/admin/create-journey-template', ensureAdmin, AdminController.createJourneyTemplate);
router.post('/api/admin/update-journey-template', ensureAdmin, AdminController.updateJourneyTemplate);
router.post('/api/admin/delete-journey-template', ensureAdmin, AdminController.deleteJourneyTemplate);
router.post('/api/admin/toggle-journey-template', ensureAdmin, AdminController.toggleJourneyTemplate);

// General & Chat Upload API (with multer error handling)
const handleUpload = (req, res, next) => {
    upload.any()(req, res, (err) => {
        if (err) {
            console.error('Multer Upload Error:', err);
            const message = err.code === 'LIMIT_FILE_SIZE' 
                ? 'File quá lớn! Giới hạn 25MB.' 
                : (err.message || 'Lỗi khi tải file lên.');
            return res.status(400).json({ success: false, message });
        }
        if (req.files && req.files.length > 0 && !req.file) {
            req.file = req.files[0];
        }
        UploadController.uploadImage(req, res).catch(next);
    });
};

router.post('/api/upload', ensureAuthenticated, handleUpload);
router.post('/api/chat/upload', ensureAuthenticated, handleUpload);
router.post('/api/admin/upload', ensureManager, handleUpload);

// Logo Upload API (Admin only, with multer error handling)
router.post('/api/admin/upload-logo', ensureAdmin, (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (err) {
            console.error('Multer Logo Upload Error:', err);
            const message = err.code === 'LIMIT_FILE_SIZE'
                ? 'File quá lớn! Giới hạn 25MB.'
                : (err.message || 'Lỗi khi tải file lên.');
            return res.status(400).json({ success: false, message });
        }
        UploadController.uploadLogo(req, res).catch(next);
    });
});

// Real-time Stats API
router.get('/api/stats/realtime', ApiController.getRealtimeStats);

module.exports = router;

