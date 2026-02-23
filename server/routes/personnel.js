const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { verifyToken } = require('../middleware/auth');

// Apply JWT verification to all routes
router.use(verifyToken);

// GET /api/personnel - List all personnel (with pagination)
router.get('/', async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const offset = (page - 1) * limit;
        const search = req.query.search || '';
        const campus_id = req.query.campus_id;
        const is_active = req.query.is_active;

        let query = `
            SELECT
                p.*,
                c.name as campus_name
            FROM personnel p
            LEFT JOIN campus c ON p.campus_id = c.id
            WHERE 1=1
        `;
        let countQuery = 'SELECT COUNT(*) as total FROM personnel p WHERE 1=1';
        const params = [];
        const countParams = [];

        if (search) {
            const searchCondition = ` AND (p.first_name LIKE ? OR p.last_name LIKE ? OR p.email LIKE ? OR p.employee_id LIKE ? OR p.badge_uid LIKE ?)`;
            query += searchCondition;
            countQuery += searchCondition;
            const searchParam = `%${search}%`;
            params.push(searchParam, searchParam, searchParam, searchParam, searchParam);
            countParams.push(searchParam, searchParam, searchParam, searchParam, searchParam);
        }

        if (campus_id) {
            query += ' AND p.campus_id = ?';
            countQuery += ' AND p.campus_id = ?';
            params.push(campus_id);
            countParams.push(campus_id);
        }

        if (is_active !== undefined) {
            query += ' AND p.is_active = ?';
            countQuery += ' AND p.is_active = ?';
            params.push(is_active === 'true');
            countParams.push(is_active === 'true');
        }

        query += ' ORDER BY p.last_name, p.first_name LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const [personnel] = await pool.query(query, params);
        const [countResult] = await pool.query(countQuery, countParams);
        const total = countResult[0].total;

        res.json({
            success: true,
            data: personnel,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.error('List personnel error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to list personnel'
        });
    }
});

// GET /api/personnel/:id - Get single personnel
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const [personnel] = await pool.query(
            `SELECT p.*, c.name as campus_name
            FROM personnel p
            LEFT JOIN campus c ON p.campus_id = c.id
            WHERE p.id = ?`,
            [id]
        );

        if (personnel.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Personnel not found'
            });
        }

        res.json({
            success: true,
            data: personnel[0]
        });

    } catch (error) {
        console.error('Get personnel error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get personnel'
        });
    }
});

// POST /api/personnel - Create personnel
router.post('/', async (req, res) => {
    try {
        const {
            employee_id,
            first_name,
            last_name,
            email,
            phone,
            department,
            position,
            campus_id,
            badge_uid,
            photo_url,
            access_level,
            access_start,
            access_end,
            is_active
        } = req.body;

        if (!first_name || !last_name) {
            return res.status(400).json({
                success: false,
                message: 'first_name and last_name required'
            });
        }

        const [result] = await pool.query(
            `INSERT INTO personnel
            (employee_id, first_name, last_name, email, phone, department, position,
            campus_id, badge_uid, photo_url, access_level, access_start, access_end, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                employee_id,
                first_name,
                last_name,
                email,
                phone,
                department,
                position,
                campus_id || null,
                badge_uid,
                photo_url,
                access_level || 'restricted',
                access_start || null,
                access_end || null,
                is_active !== false
            ]
        );

        const [newPersonnel] = await pool.query(
            'SELECT * FROM personnel WHERE id = ?',
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: 'Personnel created',
            data: newPersonnel[0]
        });

    } catch (error) {
        console.error('Create personnel error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Employee ID or badge already exists'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to create personnel'
        });
    }
});

// PUT /api/personnel/:id - Update personnel
router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        // Build dynamic update query
        const allowedFields = [
            'employee_id', 'first_name', 'last_name', 'email', 'phone',
            'department', 'position', 'campus_id', 'badge_uid', 'photo_url',
            'access_level', 'access_start', 'access_end', 'is_active'
        ];

        const updateFields = [];
        const updateValues = [];

        for (const field of allowedFields) {
            if (updates[field] !== undefined) {
                updateFields.push(`${field} = ?`);
                updateValues.push(updates[field] === '' ? null : updates[field]);
            }
        }

        if (updateFields.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No valid fields to update'
            });
        }

        updateValues.push(id);

        const [result] = await pool.query(
            `UPDATE personnel SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = ?`,
            updateValues
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Personnel not found'
            });
        }

        const [updated] = await pool.query(
            'SELECT * FROM personnel WHERE id = ?',
            [id]
        );

        res.json({
            success: true,
            message: 'Personnel updated',
            data: updated[0]
        });

    } catch (error) {
        console.error('Update personnel error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Employee ID or badge already exists'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to update personnel'
        });
    }
});

// DELETE /api/personnel/:id - Delete personnel
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await pool.query(
            'DELETE FROM personnel WHERE id = ?',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Personnel not found'
            });
        }

        res.json({
            success: true,
            message: 'Personnel deleted'
        });

    } catch (error) {
        console.error('Delete personnel error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete personnel'
        });
    }
});

module.exports = router;
