// server/index.js
const express = require('express');
const cors    = require('cors');
const mysql   = require('mysql2/promise');
const bcrypt  = require('bcrypt');

const PORT = 3000;

const DB_CONFIG = {
    host:     'localhost',
    user:     'root',
    password: 'Anjana@123',
    database: 'disaster',
};

// ─────────────────────────────────────────────────────────────────────────────
// ALLOCATION CONFIG
// ─────────────────────────────────────────────────────────────────────────────
const ALLOCATION_CONFIG = {
    maxCandidateRadiusKm: 150,
    maxTravelTimeSec:     7200,
    weights: {
        travelTime: 0.50,
        stock:      0.35,
        distance:   0.15,
    },
    osrmBaseUrl: process.env.OSRM_URL || 'http://router.project-osrm.org',
};

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
function haversineDistance(lat1, lng1, lat2, lng2) {
    const toRad = d => (d * Math.PI) / 180;
    const R     = 6371;
    const dLat  = toRad(lat2 - lat1);
    const dLng  = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

async function getTravelTimeSec(fromLat, fromLng, toLat, toLng) {
    try {
        const url =
            `${ALLOCATION_CONFIG.osrmBaseUrl}/route/v1/driving/` +
            `${fromLng},${fromLat};${toLng},${toLat}` +
            `?overview=false&steps=false`;
        const res  = await fetch(url);
        const json = await res.json();
        return json.routes?.[0]?.duration ?? null;
    } catch {
        return null;
    }
}

function computeScore({ travelTimeSec, stockAvailable, requestedQty, distanceKm }) {
    const { maxTravelTimeSec, maxCandidateRadiusKm, weights } = ALLOCATION_CONFIG;
    const timeScore  = 1 - Math.min(travelTimeSec / maxTravelTimeSec, 1);
    const stockScore = Math.min(stockAvailable / Math.max(requestedQty, 1), 1);
    const distScore  = 1 - Math.min(distanceKm  / maxCandidateRadiusKm, 1);
    return (
        weights.travelTime * timeScore +
        weights.stock      * stockScore +
        weights.distance   * distScore
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// ALLOCATION ENGINE
// ─────────────────────────────────────────────────────────────────────────────
const push = {
    notifyNGO: async (partnerId, payload) => {
        console.log(`[Push → Partner #${partnerId}]`, payload.message);
    },
    notifyUser: async (requestId, payload) => {
        console.log(`[Push → Customer for request #${requestId}]`, payload.message);
    },
};

async function buildRankedCandidates(pool, request) {
    let partners = [];

    // Step 1 — specific item match if customer described what they need
    if (request.description) {
        const keyword = request.description.trim().split(/\s+/)[0];
        const [specificPartners] = await pool.execute(
            `SELECT
               u.id, u.name, u.phone, u.lat, u.lng,
               SUM(i.quantity) AS stock_qty
             FROM users u
             JOIN items i ON i.partner_id = u.id
             WHERE u.role      = 'partner'
               AND i.category  = ?
               AND i.item_name LIKE ?
               AND i.quantity  > 0
             GROUP BY u.id, u.name, u.phone, u.lat, u.lng`,
            [request.category, `%${keyword}%`]
        );
        partners = specificPartners;
        console.log(
            `[Allocator] Specific match for "${keyword}" in ${request.category}: ` +
            `${partners.length} candidate(s)`
        );
    }

    // Step 2 — fall back to full category if no specific match
    if (!partners.length) {
        if (request.description) {
            console.log(
                `[Allocator] No specific match found. Falling back to full category: ${request.category}`
            );
        }
        const [categoryPartners] = await pool.execute(
            `SELECT
               u.id, u.name, u.phone, u.lat, u.lng,
               SUM(i.quantity) AS stock_qty
             FROM users u
             JOIN items i ON i.partner_id = u.id
             WHERE u.role     = 'partner'
               AND i.category = ?
               AND i.quantity > 0
             GROUP BY u.id, u.name, u.phone, u.lat, u.lng`,
            [request.category]
        );
        partners = categoryPartners;
    }

    if (!partners.length) return [];

    const scored = await Promise.all(
        partners.map(async partner => {
            const distKm = haversineDistance(
                Number(partner.lat), Number(partner.lng),
                request.customerLat, request.customerLng
            );
            if (distKm > ALLOCATION_CONFIG.maxCandidateRadiusKm) return null;

            const travelTimeSec = await getTravelTimeSec(
                Number(partner.lat), Number(partner.lng),
                request.customerLat, request.customerLng
            );
            const effectiveTime = travelTimeSec ?? (distKm / 40) * 3600;

            const score = computeScore({
                travelTimeSec:  effectiveTime,
                stockAvailable: partner.stock_qty,
                requestedQty:   request.quantityRequested,
                distanceKm:     distKm,
            });

            return { partner, score, distKm };
        })
    );

    return scored.filter(Boolean).sort((a, b) => b.score - a.score);
}

async function cascadeToNext(pool, request, candidates, index) {
    if (index >= candidates.length) {
        await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [request.id]);
        console.error(`[Allocator] All candidates exhausted for request #${request.id}`);
        return;
    }

    const { partner, score } = candidates[index];
    console.log(
        `[Allocator] Assigning partner #${partner.id} ` +
        `(rank ${index + 1}, score ${score.toFixed(3)}) ` +
        `for request #${request.id}`
    );

    await pool.execute(
        `UPDATE requests
         SET status               = 'in_progress',
             allocated_partner_id = ?,
             allocated_at         = NOW(),
             allocation_score     = ?,
             attempt_count        = attempt_count + 1
         WHERE id = ?`,
        [partner.id, score, request.id]
    );

    await pool.execute(
        `UPDATE allocation_attempts
         SET status = 'notified', notified_at = NOW()
         WHERE request_id = ? AND partner_id = ?`,
        [request.id, partner.id]
    );

    await pool.execute(
        `UPDATE items
         SET quantity = GREATEST(0, quantity - ?)
         WHERE partner_id = ? AND category = ?
         ORDER BY quantity DESC LIMIT 1`,
        [request.quantityRequested, partner.id, request.category]
    );

    await push.notifyNGO(partner.id, {
        type:      'NEW_REQUEST',
        requestId: request.id,
        message:   'A request has been assigned to you. Tap cancel only if you cannot fulfil it.',
    });

    await push.notifyUser(request.id, {
        type:    'REQUEST_ASSIGNED',
        message: `Your request has been assigned to ${partner.name}. Help is on the way!`,
    });

    console.log(`[Allocator] Request #${request.id} assigned to partner #${partner.id}.`);
}

async function allocateRequest(pool, request) {
    console.log(`[Allocator] Starting allocation for request #${request.id}`);

    const candidates = await buildRankedCandidates(pool, request);

    if (!candidates.length) {
        console.warn(`[Allocator] No candidates for request #${request.id}`);
        await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [request.id]);
        return;
    }

    await pool.query(
        `INSERT INTO allocation_attempts
           (request_id, partner_id, score, rank_position, status)
         VALUES ?`,
        [candidates.map((c, i) => [request.id, c.partner.id, c.score, i + 1, 'notified'])]
    );

    await cascadeToNext(pool, request, candidates, 0);
}

async function cascadeToNextFromDB(pool, request, candidates, index) {
    if (index >= candidates.length) {
        await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [request.id]);
        console.error(`[Allocator] No more candidates for request #${request.id}.`);
        return;
    }

    const candidate = candidates[index];
    console.log(
        `[Allocator] Re-assigning to partner #${candidate.id} ` +
        `(rank ${candidate.rank_position}) for request #${request.id}`
    );

    await pool.execute(
        `UPDATE requests
         SET status               = 'in_progress',
             allocated_partner_id = ?,
             allocated_at         = NOW(),
             allocation_score     = ?,
             attempt_count        = attempt_count + 1
         WHERE id = ?`,
        [candidate.id, candidate.score, request.id]
    );

    await pool.execute(
        `UPDATE allocation_attempts
         SET status = 'notified', notified_at = NOW()
         WHERE request_id = ? AND partner_id = ?`,
        [request.id, candidate.id]
    );

    await pool.execute(
        `UPDATE items
         SET quantity = GREATEST(0, quantity - ?)
         WHERE partner_id = ? AND category = ?
         ORDER BY quantity DESC LIMIT 1`,
        [request.quantityRequested, candidate.id, request.category]
    );

    await push.notifyNGO(candidate.id, {
        type:      'NEW_REQUEST',
        requestId: request.id,
        message:   'A request has been assigned to you. Tap cancel only if you cannot fulfil it.',
    });

    await push.notifyUser(request.id, {
        type:    'REQUEST_REASSIGNED',
        message: 'Your request has been reassigned to a new partner.',
    });
}

async function handlePartnerCancellation(pool, requestId, partnerId) {
    console.log(`[Allocator] Partner #${partnerId} cancelled request #${requestId}. Cascading.`);

    await pool.execute(
        `UPDATE allocation_attempts
         SET status = 'rejected', responded_at = NOW()
         WHERE request_id = ? AND partner_id = ? AND status = 'notified'`,
        [requestId, partnerId]
    );

    const [[reqData]] = await pool.execute(
        `SELECT quantity_requested, category FROM requests WHERE id = ?`,
        [requestId]
    );

    if (reqData) {
        await pool.execute(
            `UPDATE items
             SET quantity = quantity + ?
             WHERE partner_id = ? AND category = ?
             ORDER BY id ASC LIMIT 1`,
            [reqData.quantity_requested, partnerId, reqData.category]
        );
    }

    const [[requestRow]] = await pool.execute(
        `SELECT r.id,
                r.quantity_requested AS quantityRequested,
                r.category,
                r.description,
                c.lat AS customerLat,
                c.lng AS customerLng
         FROM   requests r
         JOIN   users c ON c.id = r.customer_id
         WHERE  r.id = ?`,
        [requestId]
    );

    const [remaining] = await pool.execute(
        `SELECT u.id, u.name, u.phone, u.lat, u.lng,
                aa.score, aa.rank_position
         FROM   allocation_attempts aa
         JOIN   users u ON u.id = aa.partner_id
         WHERE  aa.request_id = ? AND aa.status = 'notified'
         ORDER  BY aa.rank_position ASC`,
        [requestId]
    );

    if (!remaining.length) {
        await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [requestId]);
        console.error(`[Allocator] No more candidates for request #${requestId}.`);
        return;
    }

    await cascadeToNextFromDB(pool, requestRow, remaining, 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER
// ─────────────────────────────────────────────────────────────────────────────
async function startServer() {
    const app  = express();
    const pool = mysql.createPool(DB_CONFIG);

    app.use(cors());
    app.use(express.json());

    // ===== 1. USERS =====
    app.get('/api/users/:id', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                'SELECT id, name, lat, lng FROM users WHERE id = ?',
                [req.params.id]
            );
            if (rows.length === 0) return res.status(404).json({ message: 'User not found' });
            res.json(rows[0]);
        } catch (err) {
            console.error('Get user error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    // ===== 2. AUTH =====
    app.post('/api/signup', async (req, res) => {
        try {
            const { name, role, phone, email, password, address_text, lat, lng } = req.body;
            if (!name || !role || !phone || !email || !password) {
                return res.status(400).json({ message: 'Missing required fields' });
            }
            const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
            if (existing.length > 0) return res.status(409).json({ message: 'Email already registered' });
            const password_hash = await bcrypt.hash(password, 10);
            const [result] = await pool.execute(
                `INSERT INTO users (name, role, phone, email, password_hash, address_text, lat, lng)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [name, role, phone, email, password_hash, address_text ?? null, lat ?? null, lng ?? null]
            );
            return res.status(201).json({ message: 'User created', userId: result.insertId });
        } catch (err) {
            console.error('Signup error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    app.post('/api/login', async (req, res) => {
        try {
            const { email, password } = req.body;
            if (!email || !password) return res.status(400).json({ message: 'Missing email or password' });
            const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
            const user   = rows[0];
            if (!user || !await bcrypt.compare(password, user.password_hash)) {
                return res.status(401).json({ message: 'Invalid credentials' });
            }
            return res.json({ message: 'Login successful', userId: user.id, name: user.name, role: user.role });
        } catch (err) {
            console.error('Login error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    // ===== 3. NEAREST NGO =====
    app.get('/api/ngos/nearest', async (req, res) => {
        try {
            const { category, customerId } = req.query;
            if (!category || !customerId) {
                return res.status(400).json({ error: 'Missing category or customerId' });
            }
            const [custRows] = await pool.execute('SELECT lat, lng FROM users WHERE id = ?', [customerId]);
            const customer   = custRows[0];
            if (!customer?.lat || !customer?.lng) {
                return res.json({ ngo: null, message: 'Customer location not set' });
            }
            const [ngos] = await pool.execute(
                `SELECT u.id, u.name, u.address_text AS address, u.lat, u.lng,
                        (6371 * acos(cos(radians(?)) * cos(radians(u.lat)) *
                        cos(radians(u.lng) - radians(?)) + sin(radians(?)) *
                        sin(radians(u.lat)))) AS distance
                 FROM users u
                 WHERE u.role = 'partner'
                   AND u.lat IS NOT NULL AND u.lng IS NOT NULL
                   AND EXISTS (SELECT 1 FROM items i WHERE i.partner_id = u.id AND i.category = ?)
                 HAVING distance < 20
                 ORDER BY distance LIMIT 1`,
                [customer.lat, customer.lng, customer.lat, category]
            );
            res.json(ngos.length > 0 ? { ngo: ngos[0] } : { ngo: null, message: 'No nearby NGOs found' });
        } catch (error) {
            console.error('Nearest NGO error:', error);
            res.status(500).json({ error: 'Server error finding nearest NGO' });
        }
    });

    // ===== 4. REQUIREMENTS =====
    app.post('/api/requirements', async (req, res) => {
        try {
            const { customerId, category, item_name, quantity, details } = req.body;
            if (!customerId || !category || !item_name || !quantity) {
                return res.status(400).json({ message: 'Missing required fields' });
            }
            const [result] = await pool.execute(
                `INSERT INTO requirements (customer_id, category, item_name, quantity, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [customerId, category, item_name, quantity, details || null]
            );
            return res.status(201).json({ message: 'Requirement created', requirementId: result.insertId });
        } catch (err) {
            console.error('Create requirement error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/requirements', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                `SELECT r.*, u.name AS customer_name, u.lat AS customer_lat, u.lng AS customer_lng
                 FROM requirements r JOIN users u ON r.customer_id = u.id
                 ORDER BY r.created_at DESC`
            );
            return res.json(rows);
        } catch (err) {
            console.error('List requirements error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    // ===== 5. ITEMS =====
    app.post('/api/items', async (req, res) => {
        try {
            const { partnerId, category, item_name, quantity, details } = req.body;
            if (!partnerId || !category || !item_name || !quantity) {
                return res.status(400).json({ message: 'Missing required fields' });
            }
            const [result] = await pool.execute(
                `INSERT INTO items (partner_id, category, item_name, quantity, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [partnerId, category, item_name, quantity, details || null]
            );
            return res.status(201).json({ message: 'Item created', itemId: result.insertId });
        } catch (err) {
            console.error('Create item error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/items', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                `SELECT i.*, u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
                 FROM items i JOIN users u ON i.partner_id = u.id
                 ORDER BY i.created_at DESC`
            );
            return res.json(rows);
        } catch (err) {
            console.error('List items error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/ngo-items', async (req, res) => {
        try {
            const { customerId, category } = req.query;
            if (!customerId) return res.status(400).json({ message: 'Missing customerId' });
            const [custRows] = await pool.execute(
                'SELECT lat, lng FROM users WHERE id = ? AND role = ?', [customerId, 'customer']
            );
            const customer = custRows[0];
            if (!customer || customer.lat == null || customer.lng == null) {
                return res.status(400).json({ message: 'Customer has no coordinates' });
            }
            const [itemsRows] = await pool.execute(
                `SELECT i.id, i.partner_id, i.category, i.item_name, i.quantity, i.details,
                        u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
                 FROM items i JOIN users u ON i.partner_id = u.id
                 WHERE u.role = 'partner' ${category ? 'AND i.category = ?' : ''}`,
                category ? [category] : []
            );
            const enriched = itemsRows
                .filter(r => r.partner_lat != null && r.partner_lng != null)
                .map(row => ({
                    id:          row.id,
                    partnerId:   row.partner_id,
                    partnerName: row.partner_name,
                    category:    row.category,
                    item_name:   row.item_name,
                    quantity:    row.quantity,
                    details:     row.details,
                    partnerLat:  Number(row.partner_lat),
                    partnerLng:  Number(row.partner_lng),
                    distanceKm:  Number(haversineDistance(
                        Number(customer.lat), Number(customer.lng),
                        Number(row.partner_lat), Number(row.partner_lng)
                    ).toFixed(2)),
                }))
                .sort((a, b) => a.distanceKm - b.distanceKm);
            return res.json(enriched);
        } catch (err) {
            console.error('List NGO items error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    // ===== 6. REQUESTS =====

    app.post('/api/requests', async (req, res) => {
        try {
            const { customerId, category, itemId, quantityRequested, description } = req.body;
            if (!customerId || !quantityRequested || (!category && !itemId)) {
                return res.status(400).json({ message: 'Missing required fields.' });
            }
            const [[customer]] = await pool.execute(
                'SELECT lat, lng FROM users WHERE id = ?', [customerId]
            );
            if (!customer?.lat || !customer?.lng) {
                return res.status(400).json({ message: 'Customer location not set. Update your profile.' });
            }
            let resolvedCategory = category;
            let resolvedItemId   = itemId ?? null;
            if (itemId && !category) {
                const [[itemRow]] = await pool.execute('SELECT category FROM items WHERE id = ?', [itemId]);
                if (!itemRow) return res.status(404).json({ message: 'Item not found.' });
                resolvedCategory = itemRow.category;
            }
            if (itemId) {
                const [[stockRow]] = await pool.execute('SELECT quantity FROM items WHERE id = ?', [itemId]);
                if (!stockRow || Number(stockRow.quantity) < Number(quantityRequested)) {
                    return res.status(400).json({ message: 'Not enough quantity available.' });
                }
            }
            const [result] = await pool.execute(
                `INSERT INTO requests
                   (customer_id, item_id, quantity_requested, category, description, status)
                 VALUES (?, ?, ?, ?, ?, 'pending')`,
                [customerId, resolvedItemId, quantityRequested, resolvedCategory, description ?? null]
            );
            const requestId = result.insertId;
            res.status(201).json({
                message:   'Request received. Finding the best partner now.',
                requestId,
                status:    'pending',
            });
            allocateRequest(pool, {
                id:                requestId,
                category:          resolvedCategory,
                quantityRequested: Number(quantityRequested),
                customerLat:       Number(customer.lat),
                customerLng:       Number(customer.lng),
                description:       description ?? null,
            }).catch(err =>
                console.error(`[Route] Allocation error for request #${requestId}:`, err)
            );
        } catch (err) {
            console.error('Create request error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.patch('/api/requests/:id/respond', async (req, res) => {
        try {
            const requestId = Number(req.params.id);
            const { partnerId, response } = req.body;
            if (!partnerId || response !== 'cancelled') {
                return res.status(400).json({ message: "response must be 'cancelled'." });
            }
            const [[request]] = await pool.execute(
                'SELECT id, allocated_partner_id, status FROM requests WHERE id = ?', [requestId]
            );
            if (!request) return res.status(404).json({ message: 'Request not found.' });
            if (request.allocated_partner_id !== Number(partnerId)) {
                return res.status(403).json({ message: 'This request is not assigned to you.' });
            }
            if (request.status !== 'in_progress') {
                return res.status(409).json({ message: `Request is already ${request.status}.` });
            }
            res.json({ message: 'Cancellation recorded. Reassigning.' });
            await handlePartnerCancellation(pool, requestId, Number(partnerId));
        } catch (err) {
            console.error('Cancel request error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    // PATCH /api/requests/:id/complete — mark as delivered/received
    app.patch('/api/requests/:id/complete', async (req, res) => {
        try {
            const requestId = Number(req.params.id);
            const { userId } = req.body;

            if (!userId) return res.status(400).json({ message: 'Missing userId' });

            const [[request]] = await pool.execute(
                'SELECT id, customer_id, allocated_partner_id, status FROM requests WHERE id = ?',
                [requestId]
            );

            if (!request) return res.status(404).json({ message: 'Request not found.' });

            if (request.customer_id          !== Number(userId) &&
                request.allocated_partner_id !== Number(userId)) {
                return res.status(403).json({ message: 'Not authorised to complete this request.' });
            }

            if (request.status !== 'in_progress') {
                return res.status(409).json({ message: `Request is already ${request.status}.` });
            }

            await pool.execute(
                `UPDATE requests SET status = 'completed' WHERE id = ?`,
                [requestId]
            );

            console.log(`[Request #${requestId}] Marked as completed by user #${userId}`);
            res.json({ message: 'Request marked as completed.' });

        } catch (err) {
            console.error('Complete request error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/requests/:id/status', async (req, res) => {
        try {
            const [[request]] = await pool.execute(
                `SELECT
                   r.id, r.status, r.allocation_score, r.attempt_count,
                   r.allocated_at, r.quantity_requested, r.category, r.description,
                   p.id    AS partner_id,
                   p.name  AS partner_name,
                   p.phone AS partner_phone,
                   p.lat   AS partner_lat,
                   p.lng   AS partner_lng,
                   COALESCE(
                       (SELECT SUM(i.quantity) FROM items i
                        WHERE i.partner_id = p.id AND i.category = r.category), 0
                   ) AS partner_stock
                 FROM   requests r
                 LEFT   JOIN users p ON p.id = r.allocated_partner_id
                 WHERE  r.id = ?`,
                [Number(req.params.id)]
            );
            if (!request) return res.status(404).json({ message: 'Request not found.' });
            res.json(request);
        } catch (err) {
            console.error('Get request status error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/partner-requests', async (req, res) => {
        try {
            const { partnerId } = req.query;
            if (!partnerId) return res.status(400).json({ message: 'Missing partnerId' });
            const [rows] = await pool.execute(
                `SELECT
                   r.id, r.status, r.quantity_requested, r.allocated_at,
                   r.allocation_score, r.category, r.description,
                   COALESCE(i.item_name, r.category) AS item_name,
                   COALESCE(i.quantity, 0)            AS item_quantity,
                   c.name AS customer_name,
                   c.lat  AS customer_lat,
                   c.lng  AS customer_lng,
                   p.name AS partner_name,
                   p.lat  AS partner_lat,
                   p.lng  AS partner_lng
                 FROM   requests r
                 JOIN   users c  ON c.id = r.customer_id
                 JOIN   users p  ON p.id = r.allocated_partner_id
                 LEFT   JOIN items i ON i.id = r.item_id
                 WHERE  r.allocated_partner_id = ?
                   AND  r.status IN ('in_progress', 'completed')
                 ORDER  BY r.created_at DESC`,
                [partnerId]
            );
            res.json(rows);
        } catch (err) {
            console.error('Partner requests error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/customer-requests', async (req, res) => {
        try {
            const { customerId } = req.query;
            if (!customerId) return res.status(400).json({ message: 'Missing customerId' });
            const [rows] = await pool.execute(
                `SELECT
                   r.id, r.status, r.quantity_requested, r.allocated_at,
                   r.allocation_score, r.category, r.description,
                   COALESCE(i.item_name, r.category) AS item_name,
                   p.name AS partner_name,
                   p.lat  AS partner_lat,
                   p.lng  AS partner_lng,
                   c.name AS customer_name,
                   c.lat  AS customer_lat,
                   c.lng  AS customer_lng
                 FROM   requests r
                 JOIN   users c      ON c.id = r.customer_id
                 LEFT   JOIN users p ON p.id = r.allocated_partner_id
                 LEFT   JOIN items i ON i.id = r.item_id
                 WHERE  r.customer_id = ?
                 ORDER  BY r.created_at DESC`,
                [customerId]
            );
            res.json(rows);
        } catch (err) {
            console.error('Customer requests error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/api/requests', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                `SELECT r.*,
                        c.name AS customer_name,
                        p.name AS partner_name,
                        COALESCE(i.item_name, r.category) AS item_name,
                        r.category
                 FROM   requests r
                 JOIN   users c      ON c.id = r.customer_id
                 LEFT   JOIN users p ON p.id = r.allocated_partner_id
                 LEFT   JOIN items i ON i.id = r.item_id
                 ORDER  BY r.created_at DESC`
            );
            res.json(rows);
        } catch (err) {
            console.error('List requests error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.get('/', (req, res) => {
        res.send('Disaster assistance API running ✅');
    });

    app.listen(PORT, () => {
        console.log(`🚀 API server listening at http://localhost:${PORT}`);
    });
}

startServer().catch(err => {
    console.error('Failed to start server:', err);
});