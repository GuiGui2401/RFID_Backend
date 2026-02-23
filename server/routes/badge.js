const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { verifyToken, verifyApiKey } = require('../middleware/auth');

// POST /api/badge/enroll - Enroll a new badge (from ESP32)
router.post('/enroll', verifyApiKey, async (req, res) => {
    try {
        const { badge_uid, device_id, notes } = req.body;

        if (!badge_uid) {
            return res.status(400).json({
                success: false,
                message: 'badge_uid required'
            });
        }

        // Check if badge already exists in personnel
        const [existingPersonnel] = await pool.query(
            'SELECT id, first_name, last_name FROM personnel WHERE badge_uid = ?',
            [badge_uid]
        );

        if (existingPersonnel.length > 0) {
            const person = existingPersonnel[0];
            return res.json({
                success: true,
                status: 'already_assigned',
                message: `Badge already assigned to ${person.first_name} ${person.last_name}`,
                personnel_id: person.id
            });
        }

        // Check if badge is already pending enrollment
        const [existingEnrollment] = await pool.query(
            'SELECT id, status FROM badge_enrollments WHERE badge_uid = ?',
            [badge_uid]
        );

        if (existingEnrollment.length > 0) {
            const enrollment = existingEnrollment[0];
            if (enrollment.status === 'pending') {
                return res.json({
                    success: true,
                    status: 'pending',
                    message: 'Badge already pending enrollment',
                    enrollment_id: enrollment.id
                });
            }
        }

        // Get device internal ID
        const [devices] = await pool.query(
            'SELECT id FROM devices WHERE device_id = ?',
            [device_id]
        );

        const deviceInternalId = devices.length > 0 ? devices[0].id : null;

        // Create new enrollment request
        const [result] = await pool.query(
            `INSERT INTO badge_enrollments (badge_uid, device_id, notes, status)
            VALUES (?, ?, ?, 'pending')
            ON DUPLICATE KEY UPDATE
                scanned_at = NOW(),
                device_id = VALUES(device_id),
                status = CASE WHEN status = 'rejected' THEN 'pending' ELSE status END`,
            [badge_uid, deviceInternalId, notes]
        );

        res.json({
            success: true,
            status: 'enrolled',
            message: 'Badge enrolled for association',
            enrollment_id: result.insertId || existingEnrollment[0]?.id
        });

    } catch (error) {
        console.error('Badge enroll error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to enroll badge'
        });
    }
});

// GET /api/badges/pending - Get pending badges (Admin)
router.get('/pending', verifyToken, async (req, res) => {
    try {
        const [enrollments] = await pool.query(
            `SELECT
                be.id,
                be.badge_uid,
                be.scanned_at,
                be.notes,
                d.name as device_name,
                d.location as device_location
            FROM badge_enrollments be
            LEFT JOIN devices d ON be.device_id = d.id
            WHERE be.status = 'pending'
            ORDER BY be.scanned_at DESC`
        );

        res.json({
            success: true,
            data: enrollments,
            count: enrollments.length
        });

    } catch (error) {
        console.error('Get pending badges error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get pending badges'
        });
    }
});

// POST /api/badges/associate - Associate badge with personnel (Admin)
router.post('/associate', verifyToken, async (req, res) => {
    try {
        const { enrollment_id, personnel_id, badge_uid } = req.body;

        if (!personnel_id || (!enrollment_id && !badge_uid)) {
            return res.status(400).json({
                success: false,
                message: 'personnel_id and (enrollment_id or badge_uid) required'
            });
        }

        // Get the badge UID from enrollment if not provided directly
        let targetBadgeUid = badge_uid;

        if (enrollment_id) {
            const [enrollments] = await pool.query(
                'SELECT badge_uid FROM badge_enrollments WHERE id = ? AND status = ?',
                [enrollment_id, 'pending']
            );

            if (enrollments.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Enrollment not found or already processed'
                });
            }

            targetBadgeUid = enrollments[0].badge_uid;
        }

        // Update personnel with badge
        const [updateResult] = await pool.query(
            'UPDATE personnel SET badge_uid = ?, updated_at = NOW() WHERE id = ?',
            [targetBadgeUid, personnel_id]
        );

        if (updateResult.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Personnel not found'
            });
        }

        // Update enrollment status
        if (enrollment_id) {
            await pool.query(
                `UPDATE badge_enrollments SET
                    status = 'associated',
                    associated_personnel_id = ?,
                    associated_at = NOW(),
                    associated_by = ?
                WHERE id = ?`,
                [personnel_id, req.user.id, enrollment_id]
            );
        }

        // Get updated personnel info
        const [personnel] = await pool.query(
            'SELECT id, first_name, last_name, badge_uid FROM personnel WHERE id = ?',
            [personnel_id]
        );

        res.json({
            success: true,
            message: 'Badge associated successfully',
            data: personnel[0]
        });

    } catch (error) {
        console.error('Associate badge error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Badge already assigned to another person'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Failed to associate badge'
        });
    }
});

// DELETE /api/badges/reject/:id - Reject a pending badge (Admin)
router.delete('/reject/:id', verifyToken, async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await pool.query(
            "UPDATE badge_enrollments SET status = 'rejected' WHERE id = ? AND status = 'pending'",
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Enrollment not found or already processed'
            });
        }

        res.json({
            success: true,
            message: 'Badge rejected'
        });

    } catch (error) {
        console.error('Reject badge error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to reject badge'
        });
    }
});

// DELETE /api/badges/unassign/:personnelId - Remove badge from personnel (Admin)
router.delete('/unassign/:personnelId', verifyToken, async (req, res) => {
    try {
        const { personnelId } = req.params;

        const [result] = await pool.query(
            'UPDATE personnel SET badge_uid = NULL, updated_at = NOW() WHERE id = ?',
            [personnelId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Personnel not found'
            });
        }

        res.json({
            success: true,
            message: 'Badge unassigned successfully'
        });

    } catch (error) {
        console.error('Unassign badge error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to unassign badge'
        });
    }
});

module.exports = router;
