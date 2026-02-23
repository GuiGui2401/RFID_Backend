const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { verifyToken } = require('../middleware/auth');

// Apply JWT verification to all routes
router.use(verifyToken);

// GET /api/devices - List all devices
router.get('/', async (req, res) => {
    try {
        const { campus_id, is_active, is_online } = req.query;

        let query = `
            SELECT
                d.*,
                c.name as campus_name,
                c.code as campus_code
            FROM devices d
            LEFT JOIN campus c ON d.campus_id = c.id
            WHERE 1=1
        `;
        const params = [];

        if (campus_id) {
            query += ' AND d.campus_id = ?';
            params.push(campus_id);
        }

        if (is_active !== undefined) {
            query += ' AND d.is_active = ?';
            params.push(is_active === 'true');
        }

        if (is_online !== undefined) {
            query += ' AND d.is_online = ?';
            params.push(is_online === 'true');
        }

        query += ' ORDER BY d.name';

        const [devices] = await pool.query(query, params);

        res.json({
            success: true,
            data: devices,
            count: devices.length
        });

    } catch (error) {
        console.error('List devices error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to list devices'
        });
    }
});

// GET /api/devices/:id - Get single device
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const [devices] = await pool.query(
            `SELECT d.*, c.name as campus_name
            FROM devices d
            LEFT JOIN campus c ON d.campus_id = c.id
            WHERE d.id = ?`,
            [id]
        );

        if (devices.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Device not found'
            });
        }

        // Get recent logs for this device
        const [recentLogs] = await pool.query(
            `SELECT
                al.timestamp,
                al.access_type,
                al.access_result,
                CONCAT(p.first_name, ' ', p.last_name) as person_name
            FROM access_logs al
            LEFT JOIN personnel p ON al.personnel_id = p.id
            WHERE al.device_id = ?
            ORDER BY al.timestamp DESC
            LIMIT 10`,
            [id]
        );

        res.json({
            success: true,
            data: {
                ...devices[0],
                recent_logs: recentLogs
            }
        });

    } catch (error) {
        console.error('Get device error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get device'
        });
    }
});

// POST /api/devices - Create device
router.post('/', async (req, res) => {
    try {
        const {
            device_id,
            name,
            campus_id,
            location,
            device_type,
            firmware_version,
            ip_address
        } = req.body;

        if (!device_id || !name) {
            return res.status(400).json({
                success: false,
                message: 'device_id and name required'
            });
        }

        const [result] = await pool.query(
            `INSERT INTO devices
            (device_id, name, campus_id, location, device_type, firmware_version, ip_address)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                device_id,
                name,
                campus_id || null,
                location,
                device_type || 'both',
                firmware_version,
                ip_address
            ]
        );

        const [newDevice] = await pool.query(
            'SELECT * FROM devices WHERE id = ?',
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: 'Device created',
            data: newDevice[0]
        });

    } catch (error) {
        console.error('Create device error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Device ID already exists'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to create device'
        });
    }
});

// PUT /api/devices/:id - Update device
router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        const allowedFields = [
            'device_id', 'name', 'campus_id', 'location',
            'device_type', 'firmware_version', 'ip_address', 'is_active'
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
            `UPDATE devices SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = ?`,
            updateValues
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Device not found'
            });
        }

        const [updated] = await pool.query(
            'SELECT * FROM devices WHERE id = ?',
            [id]
        );

        res.json({
            success: true,
            message: 'Device updated',
            data: updated[0]
        });

    } catch (error) {
        console.error('Update device error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Device ID already exists'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to update device'
        });
    }
});

// DELETE /api/devices/:id - Delete device
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await pool.query(
            'DELETE FROM devices WHERE id = ?',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Device not found'
            });
        }

        res.json({
            success: true,
            message: 'Device deleted'
        });

    } catch (error) {
        console.error('Delete device error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete device'
        });
    }
});

module.exports = router;
