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

  // ===== NEW: GET /api/users/:id (for customer location) =====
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

  // ===== ALL YOUR EXISTING ENDPOINTS (unchanged) =====
  // ===== SIGNUP =====
  app.post('/api/signup', async (req, res) => {
    try {
      const {
        name,
        role,
        phone,
        email,
        password,
        address_text,
        lat,
        lng,
      } = req.body;

      console.log('Signup payload:', req.body);

      if (!name || !role || !phone || !email || !password) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const [existing] = await pool.execute(
        'SELECT id FROM users WHERE email = ?',
        [email]
      );
      if (existing.length > 0) {
        console.log('Signup failed: email already registered', email);
        return res.status(409).json({ message: 'Email already registered' });
      }

      const password_hash = await bcrypt.hash(password, 10);

      const [result] = await pool.execute(
        `INSERT INTO users
           (name, role, phone, email, password_hash, address_text, lat, lng)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          name,
          role,
          phone,
          email,
          password_hash,
          address_text ?? null,
          lat ?? null,
          lng ?? null,
        ]
      );

      console.log('User created with id', result.insertId);

      return res.status(201).json({
        message: 'User created',
        userId: result.insertId,
      });
    } catch (err) {
      console.error('Signup error:', err);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  // ===== LOGIN =====
  app.post('/api/login', async (req, res) => {
    try {
      const { email, password } = req.body;

      console.log('Login attempt:', req.body);

      if (!email || !password) {
        return res.status(400).json({ message: 'Missing email or password' });
      }

      const [rows] = await pool.execute(
        'SELECT * FROM users WHERE email = ?',
        [email]
      );
      const user = rows[0];

      if (!user) {
        console.log('Login failed: no user found for', email);
        return res.status(401).json({ message: 'Invalid credentials' });
      }

      const ok = await bcrypt.compare(password, user.password_hash);
      if (!ok) {
        console.log('Login failed: wrong password for', email);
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

  // ===== REQUIREMENTS (CUSTOMER) =====
  // POST /api/requirements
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

      return res.status(201).json({
        message: 'Requirement created',
        requirementId: result.insertId,
      });
    } catch (err) {
      console.error('Create requirement error:', err);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  // Optional: list requirements for partners, could be extended with distance later
  app.get('/api/requirements', async (req, res) => {
    try {
      const [rows] = await pool.execute(
        `SELECT r.*, u.name AS customer_name, u.lat AS customer_lat, u.lng AS customer_lng
         FROM requirements r
         JOIN users u ON r.customer_id = u.id
         ORDER BY r.created_at DESC`
      );
      return res.json(rows);
    } catch (err) {
      console.error('List requirements error:', err);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  // ===== ITEMS (PARTNER / NGO) =====
  // POST /api/items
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

      return res.status(201).json({
        message: 'Item created',
        itemId: result.insertId,
      });
    } catch (err) {
      console.error('Create item error:', err);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  // GET /api/items  (for general listing, e.g. ItemsListScreen)
  app.get('/api/items', async (req, res) => {
    try {
      const [rows] = await pool.execute(
        `SELECT i.*, u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
         FROM items i
         JOIN users u ON i.partner_id = u.id
         ORDER BY i.created_at DESC`
      );
      return res.json(rows);
    } catch (err) {
      console.error('List items error:', err);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  // ===== NGO items near a customer (distance‑sorted) =====
  // GET /api/ngo-items?customerId=..&category=Fruits
  app.get('/api/ngo-items', async (req, res) => {
    try {
      const { customerId, category } = req.query;

      if (!customerId) {
        return res.status(400).json({ message: 'Missing customerId' });
      }

      const [custRows] = await pool.execute(
        'SELECT lat, lng FROM users WHERE id = ? AND role = ?',
        [customerId, 'customer']
      );
      const customer = custRows[0];
      if (!customer || customer.lat == null || customer.lng == null) {
        return res.status(400).json({ message: 'Customer has no coordinates' });
      }

      const [itemsRows] = await pool.execute(
        `SELECT i.id, i.partner_id, i.category, i.item_name, i.quantity, i.details,
                u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
         FROM items i
         JOIN users u ON i.partner_id = u.id
         WHERE u.role = 'partner' ${category ? 'AND i.category = ?' : ''}`,
        category ? [category] : []
      );

      const enriched = itemsRows
        .filter(r => r.partner_lat != null && r.partner_lng != null)
        .map(row => {
          const distanceKm = haversineDistance(
            Number(customer.lat),
            Number(customer.lng),
            Number(row.partner_lat),
            Number(row.partner_lng)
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
  // ===== REQUESTS (customer ↔ partner) =====

// POST /api/requests  – customer sends request to partner for an item
app.post('/api/requests', async (req, res) => {
  try {
    const { customerId, partnerId, itemId, quantityRequested } = req.body;

    if (!customerId || !partnerId || !itemId || !quantityRequested) {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    // Check item and current quantity
    const [items] = await pool.execute(
      'SELECT quantity FROM items WHERE id = ?',
      [itemId]
    );
    const item = items[0];
    if (!item) {
      return res.status(404).json({ message: 'Item not found' });
    }
    if (Number(item.quantity) < Number(quantityRequested)) {
      return res.status(400).json({ message: 'Not enough quantity available' });
    }

    const [result] = await pool.execute(
      `INSERT INTO requests (customer_id, partner_id, item_id, quantity_requested, status)
       VALUES (?, ?, ?, ?, 'pending')`,
      [customerId, partnerId, itemId, quantityRequested]
    );

    // This is where you would push a notification in a real system
    return res.status(201).json({
      message: 'Request created',
      requestId: result.insertId,
    });
  } catch (err) {
    console.error('Create request error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/customer-requests?customerId=3
app.get('/api/customer-requests', async (req, res) => {
  try {
    const { customerId } = req.query;
    if (!customerId) {
      return res.status(400).json({ message: 'Missing customerId' });
    }

    const [rows] = await pool.execute(
      `SELECT r.*, 
              p.name AS partner_name,
              p.lat AS partner_lat, p.lng AS partner_lng,
              c.lat AS customer_lat, c.lng AS customer_lng,
              i.item_name, i.category
       FROM requests r
       JOIN users p ON r.partner_id = p.id
       JOIN users c ON r.customer_id = c.id
       JOIN items i ON r.item_id = i.id
       WHERE r.customer_id = ?
       ORDER BY r.created_at DESC`,
      [customerId]
    );
    return res.json(rows);
  } catch (err) {
    console.error('List customer requests error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/partner-requests?partnerId=4 – partner sees pending requests
app.get('/api/partner-requests', async (req, res) => {
  try {
    const { partnerId } = req.query;
    if (!partnerId) {
      return res.status(400).json({ message: 'Missing partnerId' });
    }

    const [rows] = await pool.execute(
      `SELECT r.id, r.customer_id, r.partner_id, r.item_id,
              r.quantity_requested, r.status,
              c.name AS customer_name, c.lat AS customer_lat, c.lng AS customer_lng,
              i.item_name, i.category, i.quantity AS item_quantity,
              u.name AS partner_name, u.lat AS partner_lat, u.lng AS partner_lng
       FROM requests r
       JOIN users c ON r.customer_id = c.id
       JOIN items i ON r.item_id = i.id
       JOIN users u ON r.partner_id = u.id
       WHERE r.partner_id = ?
       ORDER BY r.created_at DESC`,
      [partnerId]
    );

    return res.json(rows);
  } catch (err) {
    console.error('List partner requests error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/requests/:id/decision  – partner approves/rejects
// ===== REQUEST DECISION (approve / reject) =====
app.post('/api/requests/:id/decision', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const requestId = req.params.id;
    const { decision } = req.body; // 'approved' | 'rejected'

    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ message: 'Invalid decision' });
    }

    await conn.beginTransaction();

    // Lock request row
    const [reqRows] = await conn.execute(
      'SELECT * FROM requests WHERE id = ? FOR UPDATE',
      [requestId]
    );
    const request = reqRows[0];

    if (!request) {
      await conn.rollback();
      return res.status(404).json({ message: 'Request not found' });
    }
    if (request.status !== 'pending') {
      await conn.rollback();
      return res.status(400).json({ message: 'Request already processed' });
    }

    // If approving, update quantity
    if (decision === 'approved') {
      const [itemRows] = await conn.execute(
        'SELECT quantity FROM items WHERE id = ? FOR UPDATE',
        [request.item_id]
      );
      const item = itemRows[0];
      if (!item) {
        await conn.rollback();
        return res.status(404).json({ message: 'Item not found' });
      }

      const currentQty = Number(item.quantity);
      const reqQty = Number(request.quantity_requested);

      if (currentQty < reqQty) {
        await conn.rollback();
        return res.status(400).json({ message: 'Not enough quantity available' });
      }

      const newQty = currentQty - reqQty;

      await conn.execute(
        'UPDATE items SET quantity = ? WHERE id = ?',
        [newQty, request.item_id]
      );
    }

    await conn.execute(
      'UPDATE requests SET status = ? WHERE id = ?',
      [decision, requestId]
    );

    await conn.commit();

    return res.json({ message: 'Decision saved', status: decision });
  } catch (err) {
    await conn.rollback();
    console.error('Decision error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    conn.release();
  }
});
// ===== ADD THIS: GET /api/users/:id (customer location) =====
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



  // ===== ROOT CHECK =====
  app.get('/', (req, res) => {
    res.send('Disaster assistance API running');
  });

  app.listen(PORT, () => {
    console.log(`API server listening at http://localhost:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
