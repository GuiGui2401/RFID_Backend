const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { verifyToken } = require('../middleware/auth');

// Apply JWT verification to all routes
router.use(verifyToken);

// GET /api/campus - List all campus
router.get('/', async (req, res) => {
    try {
        const { is_active } = req.query;

        let query = 'SELECT * FROM campus WHERE 1=1';
        const params = [];

        if (is_active !== undefined) {
            query += ' AND is_active = ?';
            params.push(is_active === 'true');
        }

        query += ' ORDER BY name';

        const [campuses] = await pool.query(query, params);

        // Get stats for each campus
        for (const campus of campuses) {
            const [personnelCount] = await pool.query(
                'SELECT COUNT(*) as count FROM personnel WHERE campus_id = ? AND is_active = TRUE',
                [campus.id]
            );
            const [deviceCount] = await pool.query(
                'SELECT COUNT(*) as count FROM devices WHERE campus_id = ? AND is_active = TRUE',
                [campus.id]
            );
            campus.personnel_count = personnelCount[0].count;
            campus.device_count = deviceCount[0].count;
        }

        res.json({
            success: true,
            data: campuses,
            count: campuses.length
        });

    } catch (error) {
        console.error('List campus error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to list campus'
        });
    }
});

// GET /api/campus/:id - Get single campus
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const [campuses] = await pool.query(
            'SELECT * FROM campus WHERE id = ?',
            [id]
        );

        if (campuses.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Campus not found'
            });
        }

        const campus = campuses[0];

        // Get related data
        const [devices] = await pool.query(
            'SELECT id, device_id, name, location, is_online FROM devices WHERE campus_id = ?',
            [id]
        );

        const [personnelCount] = await pool.query(
            'SELECT COUNT(*) as count FROM personnel WHERE campus_id = ?',
            [id]
        );

        res.json({
            success: true,
            data: {
                ...campus,
                devices,
                personnel_count: personnelCount[0].count
            }
        });

    } catch (error) {
        console.error('Get campus error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get campus'
        });
    }
});

// POST /api/campus - Create campus
router.post('/', async (req, res) => {
    try {
        const { name, code, address, city, timezone, is_active } = req.body;

        if (!name || !code) {
            return res.status(400).json({
                success: false,
                message: 'name and code required'
            });
        }

        const [result] = await pool.query(
            `INSERT INTO campus (name, code, address, city, timezone, is_active)
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                name,
                code.toUpperCase(),
                address,
                city,
                timezone || 'Europe/Paris',
                is_active !== false
            ]
        );

        const [newCampus] = await pool.query(
            'SELECT * FROM campus WHERE id = ?',
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: 'Campus created',
            data: newCampus[0]
        });

    } catch (error) {
        console.error('Create campus error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Campus code already exists'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to create campus'
        });
    }
});

// PUT /api/campus/:id - Update campus
router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        const allowedFields = ['name', 'code', 'address', 'city', 'timezone', 'is_active'];

        const updateFields = [];
        const updateValues = [];

        for (const field of allowedFields) {
            if (updates[field] !== undefined) {
                if (field === 'code') {
                    updateFields.push(`${field} = ?`);
                    updateValues.push(updates[field].toUpperCase());
                } else {
                    updateFields.push(`${field} = ?`);
                    updateValues.push(updates[field] === '' ? null : updates[field]);
                }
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
            `UPDATE campus SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = ?`,
            updateValues
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Campus not found'
            });
        }

        const [updated] = await pool.query(
            'SELECT * FROM campus WHERE id = ?',
            [id]
        );

        res.json({
            success: true,
            message: 'Campus updated',
            data: updated[0]
        });

    } catch (error) {
        console.error('Update campus error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Campus code already exists'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to update campus'
        });
    }
});

// DELETE /api/campus/:id - Delete campus
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // Check for related data
        const [devices] = await pool.query(
            'SELECT COUNT(*) as count FROM devices WHERE campus_id = ?',
            [id]
        );
        const [personnel] = await pool.query(
            'SELECT COUNT(*) as count FROM personnel WHERE campus_id = ?',
            [id]
        );

        if (devices[0].count > 0 || personnel[0].count > 0) {
            return res.status(409).json({
                success: false,
                message: 'Cannot delete campus with associated devices or personnel. Please reassign them first.'
            });
        }

        const [result] = await pool.query(
            'DELETE FROM campus WHERE id = ?',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Campus not found'
            });
        }

        res.json({
            success: true,
            message: 'Campus deleted'
        });

    } catch (error) {
        console.error('Delete campus error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete campus'
        });
    }
});

module.exports = router;
