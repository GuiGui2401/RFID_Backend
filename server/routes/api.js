const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { verifyApiKey } = require('../middleware/auth');

// Apply optional API key verification to all routes
router.use(verifyApiKey);

// POST /api/access - Record an access attempt (from ESP32)
router.post('/access', async (req, res) => {
    try {
        const {
            badge_uid,
            device_id,
            access_type = 'entry',
            access_result,
            denial_reason,
            timestamp
        } = req.body;

        if (!badge_uid || !device_id) {
            return res.status(400).json({
                success: false,
                message: 'badge_uid and device_id required'
            });
        }

        // Get device internal ID
        const [devices] = await pool.query(
            'SELECT id FROM devices WHERE device_id = ?',
            [device_id]
        );

        const deviceInternalId = devices.length > 0 ? devices[0].id : null;

        // Get personnel by badge
        const [personnel] = await pool.query(
            'SELECT id FROM personnel WHERE badge_uid = ?',
            [badge_uid]
        );

        const personnelId = personnel.length > 0 ? personnel[0].id : null;

        // Insert access log
        const [result] = await pool.query(
            `INSERT INTO access_logs
            (personnel_id, device_id, badge_uid, access_type, access_result, denial_reason, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                personnelId,
                deviceInternalId,
                badge_uid,
                access_type,
                access_result || 'granted',
                denial_reason,
                timestamp ? new Date(timestamp) : new Date()
            ]
        );

        // Update device last heartbeat
        if (deviceInternalId) {
            await pool.query(
                'UPDATE devices SET last_heartbeat = NOW(), is_online = TRUE WHERE id = ?',
                [deviceInternalId]
            );
        }

        res.json({
            success: true,
            message: 'Access recorded',
            data: { log_id: result.insertId }
        });

    } catch (error) {
        console.error('Access log error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to record access'
        });
    }
});

// GET /api/personnel/sync - Get personnel list for ESP32 sync
router.get('/personnel/sync', async (req, res) => {
    try {
        const { campus_id, since } = req.query;

        let query = `
            SELECT
                p.id,
                p.employee_id,
                p.first_name,
                p.last_name,
                p.badge_uid,
                p.access_level,
                p.access_start,
                p.access_end,
                p.is_active,
                p.updated_at
            FROM personnel p
            WHERE p.badge_uid IS NOT NULL
        `;

        const params = [];

        if (campus_id) {
            query += ' AND p.campus_id = ?';
            params.push(campus_id);
        }

        if (since) {
            query += ' AND p.updated_at > ?';
            params.push(new Date(since));
        }

        query += ' ORDER BY p.updated_at DESC';

        const [personnel] = await pool.query(query, params);

        // Transform to simplified format for ESP32
        const syncData = personnel.map(p => ({
            uid: p.badge_uid,
            id: p.employee_id || p.id.toString(),
            name: `${p.first_name} ${p.last_name}`,
            level: p.access_level,
            active: p.is_active &&
                    (!p.access_start || new Date(p.access_start) <= new Date()) &&
                    (!p.access_end || new Date(p.access_end) >= new Date())
        }));

        res.json({
            success: true,
            data: syncData,
            count: syncData.length,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        console.error('Sync error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to sync personnel'
        });
    }
});

// POST /api/heartbeat - Device heartbeat
router.post('/heartbeat', async (req, res) => {
    try {
        const { device_id, firmware_version, ip_address } = req.body;

        if (!device_id) {
            return res.status(400).json({
                success: false,
                message: 'device_id required'
            });
        }

        const [result] = await pool.query(
            `UPDATE devices SET
                last_heartbeat = NOW(),
                is_online = TRUE,
                firmware_version = COALESCE(?, firmware_version),
                ip_address = COALESCE(?, ip_address)
            WHERE device_id = ?`,
            [firmware_version, ip_address, device_id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Device not found'
            });
        }

        res.json({
            success: true,
            message: 'Heartbeat recorded',
            server_time: new Date().toISOString()
        });

    } catch (error) {
        console.error('Heartbeat error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to record heartbeat'
        });
    }
});

// POST /api/check-access - Quick access check for ESP32
router.post('/check-access', async (req, res) => {
    try {
        const { badge_uid, device_id } = req.body;

        if (!badge_uid) {
            return res.status(400).json({
                success: false,
                message: 'badge_uid required'
            });
        }

        const [personnel] = await pool.query(
            `SELECT
                p.id, p.employee_id, p.first_name, p.last_name,
                p.access_level, p.access_start, p.access_end, p.is_active
            FROM personnel p
            WHERE p.badge_uid = ?`,
            [badge_uid]
        );

        if (personnel.length === 0) {
            return res.json({
                success: true,
                access: false,
                reason: 'unknown_badge'
            });
        }

        const person = personnel[0];
        const now = new Date();

        // Check if active
        if (!person.is_active) {
            return res.json({
                success: true,
                access: false,
                reason: 'inactive',
                name: `${person.first_name} ${person.last_name}`
            });
        }

        // Check date range
        if (person.access_start && new Date(person.access_start) > now) {
            return res.json({
                success: true,
                access: false,
                reason: 'not_started',
                name: `${person.first_name} ${person.last_name}`
            });
        }

        if (person.access_end && new Date(person.access_end) < now) {
            return res.json({
                success: true,
                access: false,
                reason: 'expired',
                name: `${person.first_name} ${person.last_name}`
            });
        }

        res.json({
            success: true,
            access: true,
            name: `${person.first_name} ${person.last_name}`,
            employee_id: person.employee_id,
            access_level: person.access_level
        });

    } catch (error) {
        console.error('Check access error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to check access'
        });
    }
});

module.exports = router;
