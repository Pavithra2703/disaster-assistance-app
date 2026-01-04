// server/index.js
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');

const PORT = 3000;

const DB_CONFIG = {
    host: 'localhost',
    user: 'root',            
    password: 'Pavithra12#', 
    database: 'disaster',    
};

// Haversine distance in km between two lat/lng points
function haversineDistance(lat1, lng1, lat2, lng2) {
    const toRad = d => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

async function startServer() {
    const app = express();

    app.use(cors());
    app.use(express.json());

    const pool = mysql.createPool(DB_CONFIG);

    // ===== 1. USERS =====
    app.get('/api/users/:id', async (req, res) => {
        try {
            const [rows] = await pool.execute(
                'SELECT id, name, lat, lng FROM users WHERE id = ?',
                [req.params.id]
            );
            if (rows.length === 0) {
                return res.status(404).json({ message: 'User not found' });
            }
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
            if (existing.length > 0) {
                return res.status(409).json({ message: 'Email already registered' });
            }

            const password_hash = await bcrypt.hash(password, 10);

            const [result] = await pool.execute(
                `INSERT INTO users (name, role, phone, email, password_hash, address_text, lat, lng)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [name, role, phone, email, password_hash, address_text ?? null, lat ?? null, lng ?? null]
            );

            console.log('User created with id', result.insertId);
            return res.status(201).json({ message: 'User created', userId: result.insertId });
        } catch (err) {
            console.error('Signup error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    app.post('/api/login', async (req, res) => {
        try {
            const { email, password } = req.body;

            if (!email || !password) {
                return res.status(400).json({ message: 'Missing email or password' });
            }

            const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
            const user = rows[0];

            if (!user || !await bcrypt.compare(password, user.password_hash)) {
                return res.status(401).json({ message: 'Invalid credentials' });
            }

            console.log('Login successful for user', user.id);
            return res.json({
                message: 'Login successful',
                userId: user.id,
                name: user.name,
                role: user.role,
            });
        } catch (err) {
            console.error('Login error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    // ===== 3. NEAREST NGO - FIXED ✅ =====
    app.get('/api/ngos/nearest', async (req, res) => {
        try {
            const { category, customerId } = req.query;
            console.log('Nearest NGO request:', { category, customerId });

            if (!category || !customerId) {
                return res.status(400).json({ error: 'Missing category or customerId' });
            }

            // Get customer location
            const [custRows] = await pool.execute('SELECT lat, lng FROM users WHERE id = ?', [customerId]);
            const customer = custRows[0];
            if (!customer?.lat || !customer?.lng) {
                return res.json({ ngo: null, message: 'Customer location not set' });
            }

            // Find nearest partner with matching category items
            const [ngos] = await pool.execute(
                `SELECT u.id, u.name, u.address_text as address, u.lat, u.lng,
                        (6371 * acos(cos(radians(?)) * cos(radians(u.lat)) * 
                        cos(radians(u.lng) - radians(?)) + sin(radians(?)) * 
                        sin(radians(u.lat)))) AS distance
                 FROM users u 
                 WHERE u.role = 'partner' 
                 AND u.lat IS NOT NULL AND u.lng IS NOT NULL
                 AND EXISTS (
                     SELECT 1 FROM items i 
                     WHERE i.partner_id = u.id AND i.category = ?
                 )
                 HAVING distance < 20 
                 ORDER BY distance 
                 LIMIT 1`,
                [customer.lat, customer.lng, customer.lat, category]
            );

            if (ngos.length > 0) {
                console.log('Nearest NGO found:', ngos[0]);
                res.json({ ngo: ngos[0] });
            } else {
                console.log('No nearby NGOs found for', category);
                res.json({ ngo: null, message: 'No nearby NGOs found' });
            }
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

            console.log('Requirement created with id', result.insertId);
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

            console.log('Item created with id', result.insertId);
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

            if (!customerId) {
                return res.status(400).json({ message: 'Missing customerId' });
            }

            const [custRows] = await pool.execute('SELECT lat, lng FROM users WHERE id = ? AND role = ?', [customerId, 'customer']);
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
                .map(row => {
                    const distanceKm = haversineDistance(
                        Number(customer.lat), Number(customer.lng),
                        Number(row.partner_lat), Number(row.partner_lng)
                    );
                    return {
                        id: row.id,
                        partnerId: row.partner_id,
                        partnerName: row.partner_name,
                        category: row.category,
                        item_name: row.item_name,
                        quantity: row.quantity,
                        details: row.details,
                        partnerLat: Number(row.partner_lat),
                        partnerLng: Number(row.partner_lng),
                        distanceKm: Number(distanceKm.toFixed(2)),
                    };
                })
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
            const { customerId, partnerId, itemId, quantityRequested } = req.body;

            if (!customerId || !partnerId || !itemId || !quantityRequested) {
                return res.status(400).json({ message: 'Missing required fields' });
            }

            const [items] = await pool.execute('SELECT quantity FROM items WHERE id = ?', [itemId]);
            const item = items[0];
            if (!item || Number(item.quantity) < Number(quantityRequested)) {
                return res.status(400).json({ message: 'Not enough quantity available' });
            }

            const [result] = await pool.execute(
                `INSERT INTO requests (customer_id, partner_id, item_id, quantity_requested, status)
                 VALUES (?, ?, ?, ?, 'pending')`,
                [customerId, partnerId, itemId, quantityRequested]
            );

            return res.status(201).json({ message: 'Request created', requestId: result.insertId });
        } catch (err) {
            console.error('Create request error:', err);
            return res.status(500).json({ message: 'Server error' });
        }
    });

    // ... (keep all your other request endpoints as they are)

    // ===== ROOT CHECK =====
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
