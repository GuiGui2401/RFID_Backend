const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { verifyToken } = require('../middleware/auth');

// Apply JWT verification to all routes
router.use(verifyToken);

// GET /api/logs - Get access logs (with pagination and filters)
router.get('/', async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const offset = (page - 1) * limit;

        // Filters
        const { campus_id, device_id, personnel_id, access_result, date_from, date_to, badge_uid } = req.query;

        let query = `
            SELECT
                al.id,
                al.badge_uid,
                al.access_type,
                al.access_result,
                al.denial_reason,
                al.timestamp,
                p.id as personnel_id,
                p.first_name,
                p.last_name,
                p.employee_id,
                d.id as device_id,
                d.name as device_name,
                d.location as device_location,
                c.name as campus_name
            FROM access_logs al
            LEFT JOIN personnel p ON al.personnel_id = p.id
            LEFT JOIN devices d ON al.device_id = d.id
            LEFT JOIN campus c ON d.campus_id = c.id
            WHERE 1=1
        `;

        let countQuery = `
            SELECT COUNT(*) as total
            FROM access_logs al
            LEFT JOIN devices d ON al.device_id = d.id
            WHERE 1=1
        `;

        const params = [];
        const countParams = [];

        if (campus_id) {
            query += ' AND d.campus_id = ?';
            countQuery += ' AND d.campus_id = ?';
            params.push(campus_id);
            countParams.push(campus_id);
        }

        if (device_id) {
            query += ' AND al.device_id = ?';
            countQuery += ' AND al.device_id = ?';
            params.push(device_id);
            countParams.push(device_id);
        }

        if (personnel_id) {
            query += ' AND al.personnel_id = ?';
            countQuery += ' AND al.personnel_id = ?';
            params.push(personnel_id);
            countParams.push(personnel_id);
        }

        if (badge_uid) {
            query += ' AND al.badge_uid = ?';
            countQuery += ' AND al.badge_uid = ?';
            params.push(badge_uid);
            countParams.push(badge_uid);
        }

        if (access_result) {
            query += ' AND al.access_result = ?';
            countQuery += ' AND al.access_result = ?';
            params.push(access_result);
            countParams.push(access_result);
        }

        if (date_from) {
            query += ' AND al.timestamp >= ?';
            countQuery += ' AND al.timestamp >= ?';
            params.push(date_from);
            countParams.push(date_from);
        }

        if (date_to) {
            query += ' AND al.timestamp <= ?';
            countQuery += ' AND al.timestamp <= ?';
            params.push(date_to);
            countParams.push(date_to);
        }

        query += ' ORDER BY al.timestamp DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const [logs] = await pool.query(query, params);
        const [countResult] = await pool.query(countQuery, countParams);
        const total = countResult[0].total;

        res.json({
            success: true,
            data: logs,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.error('Get logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get access logs'
        });
    }
});

// GET /api/logs/recent - Get recent access logs (for dashboard)
router.get('/recent', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;

        const [logs] = await pool.query(
            `SELECT
                al.id,
                al.badge_uid,
                al.access_type,
                al.access_result,
                al.timestamp,
                COALESCE(CONCAT(p.first_name, ' ', p.last_name), 'Unknown') as person_name,
                d.name as device_name
            FROM access_logs al
            LEFT JOIN personnel p ON al.personnel_id = p.id
            LEFT JOIN devices d ON al.device_id = d.id
            ORDER BY al.timestamp DESC
            LIMIT ?`,
            [limit]
        );

        res.json({
            success: true,
            data: logs
        });

    } catch (error) {
        console.error('Get recent logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get recent logs'
        });
    }
});

// GET /api/dashboard/stats - Dashboard statistics
router.get('/stats', async (req, res) => {
    try {
        // Test database connection first
        try {
            await pool.query('SELECT 1');
        } catch (dbError) {
            console.error('Database connection error:', dbError.message);
            return res.status(503).json({
                success: false,
                message: 'Base de données non disponible. Vérifiez que MySQL est démarré.'
            });
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        // Total personnel
        const [personnelCount] = await pool.query(
            'SELECT COUNT(*) as count FROM personnel WHERE is_active = TRUE'
        );

        // Total devices
        const [devicesCount] = await pool.query(
            'SELECT COUNT(*) as count FROM devices WHERE is_active = TRUE'
        );

        // Online devices
        const [onlineDevices] = await pool.query(
            'SELECT COUNT(*) as count FROM devices WHERE is_online = TRUE AND is_active = TRUE'
        );

        // Access today
        const [accessToday] = await pool.query(
            'SELECT COUNT(*) as count FROM access_logs WHERE DATE(timestamp) = CURDATE()'
        );

        // Denied access today
        const [deniedToday] = await pool.query(
            "SELECT COUNT(*) as count FROM access_logs WHERE DATE(timestamp) = CURDATE() AND access_result = 'denied'"
        );

        // Pending badges
        const [pendingBadges] = await pool.query(
            "SELECT COUNT(*) as count FROM badge_enrollments WHERE status = 'pending'"
        );

        // Access by hour (last 24 hours)
        const [hourlyAccess] = await pool.query(
            `SELECT
                HOUR(timestamp) as hour,
                COUNT(*) as count
            FROM access_logs
            WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
            GROUP BY HOUR(timestamp)
            ORDER BY hour`
        );

        // Access by day (last 7 days)
        const [dailyAccess] = await pool.query(
            `SELECT
                DATE(timestamp) as date,
                COUNT(*) as total,
                SUM(CASE WHEN access_result = 'granted' THEN 1 ELSE 0 END) as granted,
                SUM(CASE WHEN access_result = 'denied' THEN 1 ELSE 0 END) as denied
            FROM access_logs
            WHERE timestamp >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
            GROUP BY DATE(timestamp)
            ORDER BY date`
        );

        res.json({
            success: true,
            data: {
                summary: {
                    total_personnel: personnelCount[0].count,
                    total_devices: devicesCount[0].count,
                    online_devices: onlineDevices[0].count,
                    access_today: accessToday[0].count,
                    denied_today: deniedToday[0].count,
                    pending_badges: pendingBadges[0].count
                },
                hourly_access: hourlyAccess,
                daily_access: dailyAccess
            }
        });

    } catch (error) {
        console.error('Dashboard stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get dashboard stats'
        });
    }
});

module.exports = router;
