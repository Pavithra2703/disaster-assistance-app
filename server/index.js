// server/index.js
require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const mysql   = require('mysql2/promise');
const bcrypt  = require('bcrypt');
const cron    = require('node-cron');

const PORT = 3000;

const DB_CONFIG = {
    host:     'localhost',
    user:     process.env.DB_USER,
    password: process.env.DB_PW,
    database: process.env.DB_NAME,
};

const ALLOCATION_CONFIG = {
    maxCandidateRadiusKm: 150,
    maxTravelTimeSec:     7200,
    weights:              { travelTime: 0.50, stock: 0.35, distance: 0.15 },
    osrmBaseUrl:          process.env.OSRM_URL || 'http://router.project-osrm.org',
    pendingExpiryHours:   3,
};

// ─────────────────────────────────────────────────────────────────────────────
// LOCK MECHANISM
// ─────────────────────────────────────────────────────────────────────────────
const locks = new Set();
function acquireLock(key) { if (locks.has(key)) return false; locks.add(key); return true; }
function releaseLock(key) { locks.delete(key); }
async function withLock(key, fn) {
    if (!acquireLock(key)) { console.warn(`[Lock] Skipping locked: ${key}`); return null; }
    try { return await fn(); } finally { releaseLock(key); }
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
function haversineDistance(lat1, lng1, lat2, lng2) {
    const toRad = d => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function getTravelTimeSec(fromLat, fromLng, toLat, toLng) {
    try {
        const url = `${ALLOCATION_CONFIG.osrmBaseUrl}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=false&steps=false`;
        const res = await fetch(url);
        const json = await res.json();
        return json.routes?.[0]?.duration ?? null;
    } catch { return null; }
}

function computeScore({ travelTimeSec, stockAvailable, requestedQty, distanceKm }) {
    const { maxTravelTimeSec, maxCandidateRadiusKm, weights } = ALLOCATION_CONFIG;
    return weights.travelTime * (1 - Math.min(travelTimeSec / maxTravelTimeSec, 1))
         + weights.stock      * Math.min(stockAvailable / Math.max(requestedQty, 1), 1)
         + weights.distance   * (1 - Math.min(distanceKm / maxCandidateRadiusKm, 1));
}

const push = {
    notifyNGO:  async (id, p) => console.log(`[Push→Partner#${id}]`, p.message),
    notifyUser: async (id, p) => console.log(`[Push→Customer req#${id}]`, p.message),
};

// ─────────────────────────────────────────────────────────────────────────────
// STOCK CHECK
// itemName — exact medicine name (e.g. "Ibuprofen")
// Falls back to category-only if no exact match
// Returns { available: bool, exactMatch: bool }
// ─────────────────────────────────────────────────────────────────────────────
async function checkStock(pool, category, itemName) {
    if (itemName) {
        const [[r]] = await pool.execute(
            `SELECT COUNT(*) AS cnt FROM items i
             JOIN users u ON u.id = i.partner_id
             WHERE u.role = 'partner'
               AND i.category = ?
               AND i.item_name LIKE ?
               AND i.quantity > 0`,
            [category, `%${itemName}%`]
        );
        if (r.cnt > 0) return { available: true, exactMatch: true };
    }
    // Category fallback
    const [[r]] = await pool.execute(
        `SELECT COUNT(*) AS cnt FROM items i
         JOIN users u ON u.id = i.partner_id
         WHERE u.role = 'partner' AND i.category = ? AND i.quantity > 0`,
        [category]
    );
    return { available: r.cnt > 0, exactMatch: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// ALLOCATION ENGINE
// ─────────────────────────────────────────────────────────────────────────────
async function buildRankedCandidates(pool, request) {
    let partners = [];

    // Step 1 — try exact item name match first
    if (request.itemName) {
        const [rows] = await pool.execute(
            `SELECT u.id, u.name, u.phone, u.lat, u.lng, SUM(i.quantity) AS stock_qty
             FROM users u JOIN items i ON i.partner_id = u.id
             WHERE u.role = 'partner'
               AND i.category  = ?
               AND i.item_name LIKE ?
               AND i.quantity  > 0
             GROUP BY u.id, u.name, u.phone, u.lat, u.lng`,
            [request.category, `%${request.itemName}%`]
        );
        partners = rows;
        console.log(`[Allocator] Exact match "${request.itemName}": ${partners.length} candidates`);
    }

    // Step 2 — category fallback ONLY if no exact match found
    if (!partners.length) {
        if (request.itemName) {
            console.log(`[Allocator] No exact match for "${request.itemName}" — NOT falling back to category to avoid wrong allocation`);
            // Return empty — this will go to pending, not wrong allocation
            return [];
        }
        // No itemName specified — category search is fine
        const [rows] = await pool.execute(
            `SELECT u.id, u.name, u.phone, u.lat, u.lng, SUM(i.quantity) AS stock_qty
             FROM users u JOIN items i ON i.partner_id = u.id
             WHERE u.role = 'partner' AND i.category = ? AND i.quantity > 0
             GROUP BY u.id, u.name, u.phone, u.lat, u.lng`,
            [request.category]
        );
        partners = rows;
    }

    if (!partners.length) return [];

    const scored = await Promise.all(partners.map(async p => {
        const distKm = haversineDistance(Number(p.lat), Number(p.lng), request.customerLat, request.customerLng);
        if (distKm > ALLOCATION_CONFIG.maxCandidateRadiusKm) return null;
        const t = await getTravelTimeSec(Number(p.lat), Number(p.lng), request.customerLat, request.customerLng);
        const score = computeScore({
            travelTimeSec:  t ?? (distKm / 40) * 3600,
            stockAvailable: p.stock_qty,
            requestedQty:   request.quantityRequested,
            distanceKm:     distKm,
        });
        return { partner: p, score, distKm };
    }));

    return scored.filter(Boolean).sort((a, b) => b.score - a.score);
}

// ── Deduct stock from a specific partner ──────────────────────────────────────
async function deductStock(pool, partnerId, category, itemName, qty) {
    if (itemName) {
        await pool.execute(
            `UPDATE items SET quantity = GREATEST(0, quantity - ?)
             WHERE partner_id = ? AND category = ? AND item_name LIKE ?
             ORDER BY quantity DESC LIMIT 1`,
            [qty, partnerId, category, `%${itemName}%`]
        );
        const [del1] = await pool.execute(
            `DELETE FROM items
             WHERE partner_id = ? AND category = ? AND item_name LIKE ? AND quantity = 0`,
            [partnerId, category, `%${itemName}%`]
        );
        if (del1.affectedRows) console.log(`[Stock] Deleted ${del1.affectedRows} depleted row(s) for "${itemName}"`);
    } else {
        await pool.execute(
            `UPDATE items SET quantity = GREATEST(0, quantity - ?)
             WHERE partner_id = ? AND category = ?
             ORDER BY quantity DESC LIMIT 1`,
            [qty, partnerId, category]
        );
        const [del2] = await pool.execute(
            `DELETE FROM items WHERE partner_id = ? AND category = ? AND quantity = 0`,
            [partnerId, category]
        );
        if (del2.affectedRows) console.log(`[Stock] Deleted ${del2.affectedRows} depleted row(s) for category "${category}"`);
    }
}

// ── Insert/update a pending_requests row ─────────────────────────────────────
// quantityRemaining = ONLY the unfulfilled amount (e.g. 1 if 5 of 6 were allocated)
// Does NOT touch the requests table — caller handles that
async function moveToPending(pool, request, quantityRemaining) {
    const qty = Number(quantityRemaining);
    if (qty <= 0) return;   // nothing to queue

    // Check if a waiting pending row already exists for same customer+item
    const [[existing]] = await pool.execute(
        `SELECT id, quantity_remaining FROM pending_requests
         WHERE customer_id = ? AND category = ? AND item_name = ? AND status = 'waiting'`,
        [request.customerId, request.category, request.itemName ?? request.category]
    );

    if (existing) {
        await pool.execute(
            `UPDATE pending_requests
             SET quantity_remaining = quantity_remaining + ?,
                 quantity           = quantity           + ?
             WHERE id = ?`,
            [qty, qty, existing.id]
        );
        console.log(`[Pending] Updated existing pending #${existing.id} +${qty} → total remaining=${existing.quantity_remaining + qty}`);
    } else {
        await pool.execute(
            `INSERT INTO pending_requests
               (customer_id, category, item_name, quantity, quantity_remaining, description, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`,
            [
                request.customerId,
                request.category,
                request.itemName ?? request.category,
                qty,   // quantity        = exactly what is still needed
                qty,   // quantity_remaining = same at creation
                request.description ?? null,
                ALLOCATION_CONFIG.pendingExpiryHours,
            ]
        );
        console.log(`[Pending] Inserted pending: ${qty} of "${request.itemName || request.category}" for customer #${request.customerId}`);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// SPLIT ALLOCATION ENGINE
//
// Flow:
//  1. Get all candidates ranked by score (best first)
//  2. Walk through candidates greedily — take as much as each has up to `remaining`
//  3. For each partner assigned: create sub-request, deduct stock, notify NGO
//  4. If after all candidates `remaining > 0` → queue remainder in pending_requests
//
// Example — need 6, NGO-A(score 0.9) has 5, NGO-B(score 0.7) has 3:
//   → assign 5 from NGO-A  (remaining=1)
//   → assign 1 from NGO-B  (remaining=0)
//   → fully fulfilled, no pending row created
//
// Example — need 6, only NGO-A has 5:
//   → assign 5 from NGO-A  (remaining=1)
//   → no more candidates
//   → pending_requests row inserted with quantity=1, quantity_remaining=1
// ─────────────────────────────────────────────────────────────────────────────
async function allocateRequest(pool, request) {
    return withLock(`req_${request.id}`, async () => {
        const label = `"${request.itemName || request.category}"`;
        console.log(`[Allocator] #${request.id} ${label} needs ${request.quantityRequested}`);

        // ── Get ranked candidates ──────────────────────────────────────────
        const candidates = await buildRankedCandidates(pool, request);

        if (!candidates.length) {
            console.warn(`[Allocator] No candidates for #${request.id} — full pending`);
            await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [request.id]);
            await moveToPending(pool, request, request.quantityRequested);
            return;
        }

        // ── Fetch REAL per-item stock for each candidate ───────────────────
        const candidatesWithRealStock = await Promise.all(
            candidates.map(async ({ partner, score, distKm }) => {
                let realStock;
                if (request.itemName) {
                    const [[r]] = await pool.execute(
                        `SELECT COALESCE(SUM(quantity), 0) AS qty
                         FROM items
                         WHERE partner_id = ? AND category = ? AND item_name LIKE ? AND quantity > 0`,
                        [partner.id, request.category, `%${request.itemName}%`]
                    );
                    realStock = Number(r.qty);
                } else {
                    const [[r]] = await pool.execute(
                        `SELECT COALESCE(SUM(quantity), 0) AS qty
                         FROM items
                         WHERE partner_id = ? AND category = ? AND quantity > 0`,
                        [partner.id, request.category]
                    );
                    realStock = Number(r.qty);
                }
                return { partner, score, distKm, realStock };
            })
        );

        const needed = Number(request.quantityRequested);

        // ── KEY FIX: Try to find ONE partner that can fully satisfy the request ──
        // Pick the best-scored partner who has enough stock alone.
        // Only split across multiple NGOs if NO single NGO can fulfil it.
        const bestSingle = candidatesWithRealStock.find(c => c.realStock >= needed);

        if (bestSingle) {
            // ── Single NGO fulfils entirely — simple assign, no split ─────
            console.log(`[Allocator] Single NGO #${bestSingle.partner.id} "${bestSingle.partner.name}" can fully fulfil ${needed} of ${label}`);

            await pool.execute(
                `UPDATE requests SET status = 'in_progress', allocated_partner_id = ?,
                 allocated_at = NOW(), allocation_score = ?, attempt_count = 1
                 WHERE id = ?`,
                [bestSingle.partner.id, bestSingle.score, request.id]
            );

            try {
                await pool.execute(
                    `INSERT INTO allocation_attempts (request_id, partner_id, score, rank_position, status)
                     VALUES (?, ?, ?, 1, 'notified')`,
                    [request.id, bestSingle.partner.id, bestSingle.score]
                );
            } catch (e) {
                console.warn('[Allocator] allocation_attempts insert warning:', e.message);
            }

            await deductStock(pool, bestSingle.partner.id, request.category, request.itemName, needed);

            await push.notifyNGO(bestSingle.partner.id, {
                type:      'NEW_REQUEST',
                requestId: request.id,
                message:   `Deliver ${needed} ${request.itemName || request.category} to customer.`,
            });
            await push.notifyUser(request.id, {
                type:    'REQUEST_ASSIGNED',
                message: `Your request of ${needed} ${request.itemName || request.category} has been assigned to ${bestSingle.partner.name}. Help is on the way!`,
            });

            console.log(`[Allocator] Request #${request.id} → Partner #${bestSingle.partner.id} (score ${bestSingle.score.toFixed(3)})`);
            return;
        }

        // ── No single NGO can fulfil it — check if multiple can together ──
        const totalAvailable = candidatesWithRealStock.reduce((s, c) => s + c.realStock, 0);
        console.log(`[Allocator] No single NGO can fulfil ${needed}. Total across all: ${totalAvailable}`);

        if (totalAvailable === 0) {
            console.warn(`[Allocator] All candidates have 0 stock — full pending`);
            await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [request.id]);
            await moveToPending(pool, request, needed);
            return;
        }

        // ── Split across multiple NGOs (only when truly necessary) ────────
        await pool.execute(`UPDATE requests SET status = 'split' WHERE id = ?`, [request.id]);

        try {
            await pool.query(
                `INSERT INTO allocation_attempts (request_id, partner_id, score, rank_position, status) VALUES ?`,
                [candidatesWithRealStock.map((c, i) => [request.id, c.partner.id, c.score, i + 1, 'notified'])]
            );
        } catch (e) {
            console.warn('[Allocator] allocation_attempts insert warning:', e.message);
        }

        let remaining = needed;
        let subCount  = 0;

        for (const { partner, score, realStock } of candidatesWithRealStock) {
            if (remaining <= 0) break;
            if (realStock  <= 0) continue;

            const assignQty = Math.min(remaining, realStock);
            remaining -= assignQty;
            subCount++;

            const [subResult] = await pool.execute(
                `INSERT INTO requests (customer_id, quantity_requested, category, description, status)
                 VALUES (?, ?, ?, ?, 'pending')`,
                [request.customerId, assignQty, request.category, request.itemName ?? request.description ?? null]
            );
            const subId = subResult.insertId;

            await pool.execute(
                `UPDATE requests SET status = 'in_progress', allocated_partner_id = ?,
                 allocated_at = NOW(), allocation_score = ?, attempt_count = 1
                 WHERE id = ?`,
                [partner.id, score, subId]
            );

            try {
                await pool.execute(
                    `INSERT INTO allocation_attempts (request_id, partner_id, score, rank_position, status)
                     VALUES (?, ?, ?, 1, 'notified')`,
                    [subId, partner.id, score]
                );
            } catch (e) {
                console.warn('[Allocator] sub allocation_attempts insert warning:', e.message);
            }

            await deductStock(pool, partner.id, request.category, request.itemName, assignQty);

            await push.notifyNGO(partner.id, {
                type:      'NEW_REQUEST',
                requestId: subId,
                message:   `Deliver ${assignQty} ${request.itemName || request.category} to customer.`,
            });

            console.log(`[Allocator] Sub #${subId}: ${assignQty} of ${label} → Partner #${partner.id} "${partner.name}" (score ${score.toFixed(3)}) | still needed: ${remaining}`);
        }

        const fulfilled = needed - remaining;

        if (remaining > 0) {
            console.log(`[Allocator] Partial: ${fulfilled}/${needed} fulfilled. Queuing ${remaining} in pending_requests.`);
            await moveToPending(pool, request, remaining);
            await push.notifyUser(request.id, {
                type:    'REQUEST_PARTIAL',
                message: `${fulfilled} ${request.itemName || request.category} allocated across ${subCount} partner(s). The remaining ${remaining} will be sent when stock arrives.`,
            });
        } else {
            console.log(`[Allocator] #${request.id} fully fulfilled: ${needed} units across ${subCount} partner(s)`);
            await push.notifyUser(request.id, {
                type:    'REQUEST_ASSIGNED',
                message: `Your full request of ${needed} ${request.itemName || request.category} has been allocated across ${subCount} partner(s). Help is on the way!`,
            });
        }
    });
}
// ─────────────────────────────────────────────────────────────────────────────
// PENDING MATCH — triggered when NGO posts a new item
// - FIFO: oldest pending request served first
// - Partial allocation: if stock < quantity_remaining, fulfill what's available
//   and keep the remainder in pending_requests
// ─────────────────────────────────────────────────────────────────────────────
async function matchPendingRequests(pool, category, itemName, partnerId) {
    return withLock('pending_match', async () => {
        console.log(`[Pending] Scanning for category=${category} item="${itemName}"`);

        // FIFO — oldest created_at first
        const [pending] = await pool.execute(
            `SELECT pr.*, u.lat AS customer_lat, u.lng AS customer_lng
             FROM pending_requests pr
             JOIN users u ON u.id = pr.customer_id
             WHERE pr.status    = 'waiting'
               AND pr.category  = ?
               AND pr.item_name LIKE ?
               AND pr.expires_at > NOW()
             ORDER BY pr.created_at ASC`,
            [category, `%${itemName}%`]
        );

        if (!pending.length) {
            console.log(`[Pending] No pending match for "${itemName}"`);
            return;
        }

        console.log(`[Pending] ${pending.length} pending request(s) for "${itemName}" — processing FIFO`);

        for (const pr of pending) {
            // Get current available stock for this exact item from this partner
            const [[stockRow]] = await pool.execute(
                `SELECT SUM(quantity) AS available FROM items
                 WHERE partner_id = ? AND category = ? AND item_name LIKE ? AND quantity > 0`,
                [partnerId, pr.category, `%${pr.item_name}%`]
            );

            const available = Number(stockRow?.available ?? 0);
            if (available <= 0) {
                console.log(`[Pending] No stock left for "${pr.item_name}" — stopping`);
                break;  // No point checking further, stock is gone
            }

            const needed    = pr.quantity_remaining;
            const canFulfil = Math.min(available, needed);
            const remaining = needed - canFulfil;

            console.log(`[Pending] #${pr.id} needs ${needed}, available ${available} → fulfilling ${canFulfil}, remaining ${remaining}`);

            // Create a new request for what we CAN fulfil now
            const [result] = await pool.execute(
                `INSERT INTO requests (customer_id, quantity_requested, category, description, status)
                 VALUES (?, ?, ?, ?, 'pending')`,
                [pr.customer_id, canFulfil, pr.category, pr.item_name]
            );
            const newId = result.insertId;

            if (remaining > 0) {
                // Partial — update quantity_remaining, keep row in pending
                await pool.execute(
                    `UPDATE pending_requests SET quantity_remaining = ? WHERE id = ?`,
                    [remaining, pr.id]
                );
                console.log(`[Pending] #${pr.id} partially matched → request #${newId} (${canFulfil} units). ${remaining} still pending.`);
                await push.notifyUser(newId, {
                    type:    'PENDING_PARTIAL',
                    message: `We found ${canFulfil} unit(s) of ${pr.item_name}. The remaining ${remaining} will be fulfilled when more stock arrives.`,
                });
            } else {
                // Fully fulfilled — delete pending row
                await pool.execute(
                    `DELETE FROM pending_requests WHERE id = ?`,
                    [pr.id]
                );
                console.log(`[Pending] #${pr.id} fully matched → request #${newId} — deleted from pending_requests`);
                await push.notifyUser(newId, {
                    type:    'PENDING_MATCHED',
                    message: `An NGO just posted ${pr.item_name}! Allocating now…`,
                });
            }

            // Allocate the new request
            await allocateRequest(pool, {
                id:                newId,
                customerId:        pr.customer_id,
                category:          pr.category,
                itemName:          pr.item_name,
                quantityRequested: canFulfil,
                customerLat:       Number(pr.customer_lat),
                customerLng:       Number(pr.customer_lng),
                description:       pr.description ?? null,
            });
        }
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// CRON — expire pending every 15 min, summary every hour
// ─────────────────────────────────────────────────────────────────────────────
function startCronJobs(pool) {
    cron.schedule('*/15 * * * *', async () => {
        try {
            const [r] = await pool.execute(
                `UPDATE pending_requests SET status = 'expired'
                 WHERE status = 'waiting' AND expires_at <= NOW()`
            );
            if (r.affectedRows) console.log(`[Cron] Expired ${r.affectedRows} pending request(s)`);
        } catch (err) { console.error('[Cron] Expiry error:', err); }
    });

    cron.schedule('0 * * * *', async () => {
        try {
            const [[s]] = await pool.execute(
                `SELECT
                   SUM(status='waiting') AS waiting,
                   SUM(status='expired') AS expired
                 FROM pending_requests
                 WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`
            );
            console.log(`[Cron] 24h pending summary: waiting=${s.waiting} expired=${s.expired} (matched rows are deleted)`);
        } catch (err) { console.error('[Cron] Summary error:', err); }
    });

    console.log('✅ Cron jobs started (expire every 15min, summary every 1hr)');
}

// ─────────────────────────────────────────────────────────────────────────────
// CANCELLATION — works on sub-requests created by split allocation
// ─────────────────────────────────────────────────────────────────────────────
async function handlePartnerCancellation(pool, requestId, partnerId) {
    console.log(`[Allocator] Partner #${partnerId} cancelled #${requestId}`);

    await pool.execute(
        `UPDATE allocation_attempts SET status = 'rejected', responded_at = NOW()
         WHERE request_id = ? AND partner_id = ? AND status = 'notified'`,
        [requestId, partnerId]
    );

    const [[reqData]] = await pool.execute(
        `SELECT r.quantity_requested, r.category, r.description,
                r.customer_id AS customerId, c.lat AS customerLat, c.lng AS customerLng
         FROM requests r JOIN users c ON c.id = r.customer_id WHERE r.id = ?`,
        [requestId]
    );

    if (!reqData) return;

    // Restore stock to the exact item
    if (reqData.description) {
        await pool.execute(
            `UPDATE items SET quantity = quantity + ?
             WHERE partner_id = ? AND category = ? AND item_name LIKE ?
             ORDER BY id ASC LIMIT 1`,
            [reqData.quantity_requested, partnerId, reqData.category, `%${reqData.description}%`]
        );
    } else {
        await pool.execute(
            `UPDATE items SET quantity = quantity + ?
             WHERE partner_id = ? AND category = ? ORDER BY id ASC LIMIT 1`,
            [reqData.quantity_requested, partnerId, reqData.category]
        );
    }

    // Try to re-allocate this sub-request to next best partner
    console.log(`[Allocator] Re-allocating cancelled sub-request #${requestId}`);
    await pool.execute(`UPDATE requests SET status = 'pending' WHERE id = ?`, [requestId]);

    await allocateRequest(pool, {
        id:                requestId,
        customerId:        reqData.customerId,
        category:          reqData.category,
        itemName:          reqData.description,
        quantityRequested: reqData.quantity_requested,
        customerLat:       Number(reqData.customerLat),
        customerLng:       Number(reqData.customerLng),
        description:       reqData.description,
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER
// ─────────────────────────────────────────────────────────────────────────────
async function startServer() {
    const app  = express();
    const pool = mysql.createPool(DB_CONFIG);

    app.use(cors());
    app.use(express.json());
    startCronJobs(pool);

    // ── USERS ──
    app.get('/api/users/:id', async (req, res) => {
        try {
            const [rows] = await pool.execute('SELECT id, name, lat, lng FROM users WHERE id = ?', [req.params.id]);
            if (!rows.length) return res.status(404).json({ message: 'User not found' });
            res.json(rows[0]);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    // ── AUTH ──
    app.post('/api/signup', async (req, res) => {
        try {
            const { name, role, phone, email, password, address_text, lat, lng } = req.body;
            if (!name || !role || !phone || !email || !password)
                return res.status(400).json({ message: 'Missing required fields' });
            const [ex] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
            if (ex.length) return res.status(409).json({ message: 'Email already registered' });
            const hash = await bcrypt.hash(password, 10);
            const [r] = await pool.execute(
                `INSERT INTO users (name, role, phone, email, password_hash, address_text, lat, lng)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [name, role, phone, email, hash, address_text ?? null, lat ?? null, lng ?? null]
            );
            res.status(201).json({ message: 'User created', userId: r.insertId });
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.post('/api/login', async (req, res) => {
        try {
            const { email, password } = req.body;
            if (!email || !password) return res.status(400).json({ message: 'Missing email or password' });
            const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
            const user = rows[0];
            if (!user || !await bcrypt.compare(password, user.password_hash))
                return res.status(401).json({ message: 'Invalid credentials' });
            res.json({ message: 'Login successful', userId: user.id, name: user.name, role: user.role });
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    // ── NEAREST NGO ──
    app.get('/api/ngos/nearest', async (req, res) => {
        try {
            const { category, customerId } = req.query;
            if (!category || !customerId) return res.status(400).json({ error: 'Missing params' });
            const [cr] = await pool.execute('SELECT lat, lng FROM users WHERE id = ?', [customerId]);
            const c = cr[0];
            if (!c?.lat || !c?.lng) return res.json({ ngo: null, message: 'Customer location not set' });
            const [ngos] = await pool.execute(
                `SELECT u.id, u.name, u.address_text AS address, u.lat, u.lng,
                        (6371 * acos(cos(radians(?)) * cos(radians(u.lat)) *
                        cos(radians(u.lng) - radians(?)) + sin(radians(?)) * sin(radians(u.lat)))) AS distance
                 FROM users u
                 WHERE u.role = 'partner' AND u.lat IS NOT NULL AND u.lng IS NOT NULL
                   AND EXISTS (SELECT 1 FROM items i WHERE i.partner_id = u.id AND i.category = ?)
                 HAVING distance < 20 ORDER BY distance LIMIT 1`,
                [c.lat, c.lng, c.lat, category]
            );
            res.json(ngos.length ? { ngo: ngos[0] } : { ngo: null, message: 'No nearby NGOs found' });
        } catch { res.status(500).json({ error: 'Server error' }); }
    });

    // ── REQUIREMENTS ──
    app.post('/api/requirements', async (req, res) => {
        try {
            const { customerId, category, item_name, quantity, details } = req.body;
            if (!customerId || !category || !item_name || !quantity)
                return res.status(400).json({ message: 'Missing required fields' });
            const [r] = await pool.execute(
                `INSERT INTO requirements (customer_id, category, item_name, quantity, details) VALUES (?, ?, ?, ?, ?)`,
                [customerId, category, item_name, quantity, details || null]
            );
            res.status(201).json({ message: 'Requirement created', requirementId: r.insertId });
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

   /* app.get('/api/requirements', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                `SELECT r.*, u.name AS customer_name, u.lat AS customer_lat, u.lng AS customer_lng
                 FROM requirements r JOIN users u ON r.customer_id = u.id ORDER BY r.created_at DESC`
            );
            res.json(rows);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });*/
    app.get('/api/requirements', async (req, res) => {
    try {
        const [rows] = await pool.execute(
            `SELECT 
                pr.id,
                pr.category,
                pr.item_name,
                pr.quantity,
                pr.quantity_remaining,
                pr.description,
                pr.status,
                pr.created_at,
                pr.expires_at,
                u.name AS customer_name,
                u.lat  AS customer_lat,
                u.lng  AS customer_lng
             FROM pending_requests pr
             JOIN users u ON u.id = pr.customer_id
             WHERE pr.status = 'waiting'
               AND pr.expires_at > NOW()
             ORDER BY pr.created_at ASC`
        );
        res.json(rows);
    } catch (err) {
        console.error('Requirements error:', err);
        res.status(500).json({ message: 'Server error' });
    }
});
    // ── ITEMS — upsert: if same NGO already has same item, add to quantity ──
    app.post('/api/items', async (req, res) => {
        try {
            const { partnerId, category, item_name, quantity, details } = req.body;
            if (!partnerId || !category || !item_name || !quantity)
                return res.status(400).json({ message: 'Missing required fields' });

            // Check if this partner already has this exact item in this category
            const [[existing]] = await pool.execute(
                `SELECT id, quantity FROM items
                 WHERE partner_id = ? AND category = ? AND item_name = ?`,
                [partnerId, category, item_name]
            );

            let itemId;
            if (existing) {
                // Same NGO, same item — just add to existing quantity
                await pool.execute(
                    `UPDATE items SET quantity = quantity + ?, details = COALESCE(?, details)
                     WHERE id = ?`,
                    [quantity, details || null, existing.id]
                );
                itemId = existing.id;
                console.log(`[Items] Updated existing item #${itemId} "${item_name}" +${quantity} (total: ${existing.quantity + Number(quantity)})`);
                res.status(200).json({
                    message:  'Item quantity updated',
                    itemId,
                    newQuantity: existing.quantity + Number(quantity),
                });
            } else {
                // New item — insert fresh row
                const [r] = await pool.execute(
                    `INSERT INTO items (partner_id, category, item_name, quantity, details) VALUES (?, ?, ?, ?, ?)`,
                    [partnerId, category, item_name, quantity, details || null]
                );
                itemId = r.insertId;
                console.log(`[Items] New item #${itemId} "${item_name}" qty=${quantity}`);
                res.status(201).json({ message: 'Item created', itemId });
            }

            // Background: match any pending requests for this exact item
            matchPendingRequests(pool, category, item_name, partnerId)
                .catch(err => console.error('[Pending] matchPendingRequests error:', err));
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/api/items', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                `SELECT i.*, u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
                 FROM items i JOIN users u ON i.partner_id = u.id ORDER BY i.created_at DESC`
            );
            res.json(rows);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/api/ngo-items', async (req, res) => {
        try {
            const { customerId, category } = req.query;
            if (!customerId) return res.status(400).json({ message: 'Missing customerId' });
            const [cr] = await pool.execute('SELECT lat, lng FROM users WHERE id = ? AND role = ?', [customerId, 'customer']);
            const c = cr[0];
            if (!c || c.lat == null) return res.status(400).json({ message: 'Customer has no coordinates' });
            const [rows] = await pool.execute(
                `SELECT i.id, i.partner_id, i.category, i.item_name, i.quantity, i.details,
                        u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
                 FROM items i JOIN users u ON i.partner_id = u.id
                 WHERE u.role = 'partner' ${category ? 'AND i.category = ?' : ''}`,
                category ? [category] : []
            );
            const enriched = rows
                .filter(r => r.partner_lat != null && r.partner_lng != null)
                .map(r => ({
                    ...r,
                    partnerLat:  Number(r.partner_lat),
                    partnerLng:  Number(r.partner_lng),
                    distanceKm:  Number(haversineDistance(Number(c.lat), Number(c.lng), Number(r.partner_lat), Number(r.partner_lng)).toFixed(2)),
                }))
                .sort((a, b) => a.distanceKm - b.distanceKm);
            res.json(enriched);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    // ── REQUESTS ──
    // Key fix: receives `description` as the exact medicine name from chatbot
    // Each medicine creates its OWN request — deduplication via item_name check
    app.post('/api/requests', async (req, res) => {
        try {
            const { customerId, category, itemId, quantityRequested, description } = req.body;
            if (!customerId || !quantityRequested || (!category && !itemId))
                return res.status(400).json({ message: 'Missing required fields.' });

            const [[customer]] = await pool.execute('SELECT lat, lng FROM users WHERE id = ?', [customerId]);
            if (!customer?.lat || !customer?.lng)
                return res.status(400).json({ message: 'Customer location not set. Update your profile.' });

            let resolvedCategory = category;
            let resolvedItemId   = itemId ?? null;

            if (itemId && !category) {
                const [[ir]] = await pool.execute('SELECT category FROM items WHERE id = ?', [itemId]);
                if (!ir) return res.status(404).json({ message: 'Item not found.' });
                resolvedCategory = ir.category;
            }

            if (itemId) {
                const [[sr]] = await pool.execute('SELECT quantity FROM items WHERE id = ?', [itemId]);
                if (!sr || Number(sr.quantity) < Number(quantityRequested))
                    return res.status(400).json({ message: 'Not enough quantity available.' });
            }

            // ── KEY FIX: Check stock for exact item, not just category ──
            const itemName = description ?? null;  // "Ibuprofen", "Bandage" etc.
            const { available, exactMatch } = await checkStock(pool, resolvedCategory, itemName);

            const [result] = await pool.execute(
                `INSERT INTO requests (customer_id, item_id, quantity_requested, category, description, status)
                 VALUES (?, ?, ?, ?, ?, 'pending')`,
                [customerId, resolvedItemId, quantityRequested, resolvedCategory, itemName]
            );
            const requestId = result.insertId;

            if (!available) {
                // No stock for this specific item — queue in pending
                await pool.execute(`UPDATE requests SET status = 'failed' WHERE id = ?`, [requestId]);
                await pool.execute(
                    `INSERT INTO pending_requests
                       (customer_id, category, item_name, quantity, quantity_remaining, description, expires_at)
                     VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`,
                    [
                        customerId,
                        resolvedCategory,
                        itemName ?? resolvedCategory,
                        quantityRequested,
                        quantityRequested,   // quantity_remaining starts equal to quantity
                        itemName,
                        ALLOCATION_CONFIG.pendingExpiryHours,
                    ]
                );
                console.log(`[Request #${requestId}] "${itemName}" not available — queued in pending_requests`);
                return res.status(202).json({
                    message:   `"${itemName || resolvedCategory}" is not currently available. Your request is queued and will be fulfilled automatically when an NGO posts this item (within ${ALLOCATION_CONFIG.pendingExpiryHours} hours).`,
                    requestId,
                    status:    'pending_queue',
                    itemName,
                    expiresIn: `${ALLOCATION_CONFIG.pendingExpiryHours} hours`,
                });
            }

            // Stock available — allocate
            res.status(201).json({
                message:   'Request received. Finding the best partner now.',
                requestId,
                status:    'pending',
            });

            allocateRequest(pool, {
                id:                requestId,
                customerId,
                category:          resolvedCategory,
                itemName,                             // pass exact name to allocator
                quantityRequested: Number(quantityRequested),
                customerLat:       Number(customer.lat),
                customerLng:       Number(customer.lng),
                description:       itemName,
            }).catch(err => console.error(`[Route] Allocation error #${requestId}:`, err));

        } catch (err) {
            console.error('Create request error:', err);
            res.status(500).json({ message: 'Server error' });
        }
    });

    app.patch('/api/requests/:id/respond', async (req, res) => {
        try {
            const requestId = Number(req.params.id);
            const { partnerId, response } = req.body;
            if (!partnerId || response !== 'cancelled')
                return res.status(400).json({ message: "response must be 'cancelled'." });
            const [[req2]] = await pool.execute('SELECT id, allocated_partner_id, status FROM requests WHERE id = ?', [requestId]);
            if (!req2) return res.status(404).json({ message: 'Request not found.' });
            if (req2.allocated_partner_id !== Number(partnerId))
                return res.status(403).json({ message: 'Not assigned to you.' });
            if (req2.status !== 'in_progress')
                return res.status(409).json({ message: `Already ${req2.status}.` });
            res.json({ message: 'Cancellation recorded. Reassigning.' });
            await handlePartnerCancellation(pool, requestId, Number(partnerId));
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.patch('/api/requests/:id/complete', async (req, res) => {
        try {
            const requestId = Number(req.params.id);
            const { userId } = req.body;
            if (!userId) return res.status(400).json({ message: 'Missing userId' });
            const [[r]] = await pool.execute(
                'SELECT id, customer_id, allocated_partner_id, status FROM requests WHERE id = ?', [requestId]
            );
            if (!r) return res.status(404).json({ message: 'Request not found.' });
            if (r.customer_id !== Number(userId) && r.allocated_partner_id !== Number(userId))
                return res.status(403).json({ message: 'Not authorised.' });
            if (r.status !== 'in_progress')
                return res.status(409).json({ message: `Already ${r.status}.` });
            await pool.execute(`UPDATE requests SET status = 'completed' WHERE id = ?`, [requestId]);
            res.json({ message: 'Request marked as completed.' });
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/api/requests/:id/status', async (req, res) => {
        try {
            const requestId = Number(req.params.id);

            // Get the parent request
            const [[request]] = await pool.execute(
                `SELECT r.id, r.status, r.allocation_score, r.attempt_count,
                        r.allocated_at, r.quantity_requested, r.category, r.description,
                        p.id AS partner_id, p.name AS partner_name, p.phone AS partner_phone,
                        p.lat AS partner_lat, p.lng AS partner_lng,
                        COALESCE((SELECT SUM(i.quantity) FROM items i
                                  WHERE i.partner_id = p.id AND i.category = r.category), 0) AS partner_stock
                 FROM requests r LEFT JOIN users p ON p.id = r.allocated_partner_id
                 WHERE r.id = ?`,
                [requestId]
            );
            if (!request) return res.status(404).json({ message: 'Request not found.' });

            // If this is a split request, also return all sub-requests with their NGO details
            if (request.status === 'split') {
                const [subRequests] = await pool.execute(
                    `SELECT r.id, r.status, r.quantity_requested, r.allocated_at,
                            r.category, r.description, r.allocation_score,
                            p.id   AS partner_id,   p.name  AS partner_name,
                            p.phone AS partner_phone,
                            p.lat  AS partner_lat,  p.lng   AS partner_lng
                     FROM requests r
                     LEFT JOIN users p ON p.id = r.allocated_partner_id
                     WHERE r.customer_id = (SELECT customer_id FROM requests WHERE id = ?)
                       AND r.category    = ?
                       AND r.description = ?
                       AND r.status IN ('in_progress', 'completed', 'pending')
                       AND r.id != ?
                     ORDER BY r.allocated_at ASC`,
                    [requestId, request.category, request.description, requestId]
                );
                return res.json({ ...request, sub_requests: subRequests });
            }

            res.json({ ...request, sub_requests: [] });
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    // Customer's pending queue
    app.get('/api/pending-requests', async (req, res) => {
        try {
            const { customerId } = req.query;
            if (!customerId) return res.status(400).json({ message: 'Missing customerId' });
            const [rows] = await pool.execute(
                `SELECT id, category, item_name, quantity, quantity_remaining,
                        description, status, created_at, expires_at
                 FROM pending_requests
                 WHERE customer_id = ? AND status = 'waiting'
                 ORDER BY created_at DESC`,
                [customerId]
            );
            res.json(rows);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/api/partner-requests', async (req, res) => {
        try {
            const { partnerId } = req.query;
            if (!partnerId) return res.status(400).json({ message: 'Missing partnerId' });
            const [rows] = await pool.execute(
                `SELECT r.id, r.status, r.quantity_requested, r.allocated_at,
                        r.allocation_score, r.category, r.description,
                        COALESCE(i.item_name, r.category) AS item_name,
                        COALESCE(i.quantity, 0) AS item_quantity,
                        c.name AS customer_name, c.lat AS customer_lat, c.lng AS customer_lng,
                        p.name AS partner_name, p.lat AS partner_lat, p.lng AS partner_lng
                 FROM requests r
                 JOIN users c  ON c.id = r.customer_id
                 JOIN users p  ON p.id = r.allocated_partner_id
                 LEFT JOIN items i ON i.id = r.item_id
                 WHERE r.allocated_partner_id = ? AND r.status IN ('in_progress', 'completed')
                 ORDER BY r.created_at DESC`,
                [partnerId]
            );
            res.json(rows);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/api/customer-requests', async (req, res) => {
        try {
            const { customerId } = req.query;
            if (!customerId) return res.status(400).json({ message: 'Missing customerId' });
            const [rows] = await pool.execute(
                `SELECT r.id, r.status, r.quantity_requested, r.allocated_at,
                        r.allocation_score, r.category, r.description,
                        COALESCE(i.item_name, r.category) AS item_name,
                        p.name AS partner_name, p.lat AS partner_lat, p.lng AS partner_lng,
                        c.name AS customer_name, c.lat AS customer_lat, c.lng AS customer_lng
                 FROM requests r
                 JOIN users c ON c.id = r.customer_id
                 LEFT JOIN users p ON p.id = r.allocated_partner_id
                 LEFT JOIN items i ON i.id = r.item_id
                 WHERE r.customer_id = ?
                 ORDER BY r.created_at DESC`,
                [customerId]
            );
            res.json(rows);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/api/requests', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                `SELECT r.*, c.name AS customer_name, p.name AS partner_name,
                        COALESCE(i.item_name, r.category) AS item_name, r.category
                 FROM requests r
                 JOIN users c ON c.id = r.customer_id
                 LEFT JOIN users p ON p.id = r.allocated_partner_id
                 LEFT JOIN items i ON i.id = r.item_id
                 ORDER BY r.created_at DESC`
            );
            res.json(rows);
        } catch { res.status(500).json({ message: 'Server error' }); }
    });

    app.get('/', (req, res) => res.send('Disaster assistance API running ✅'));
    app.listen(PORT, '0.0.0.0', () => console.log(`🚀 API server at http://0.0.0.0:${PORT}`));
}

startServer().catch(err => { console.error('Failed to start server:', err); });