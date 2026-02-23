const jwt = require('jsonwebtoken');
const logger = require('../config/logger');

// Middleware to verify JWT token
const verifyToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    logger.debug('Auth check', {
        path: req.path,
        hasAuthHeader: !!authHeader,
        hasToken: !!token
    });

    if (!token) {
        logger.warn('No token provided', { path: req.path });
        return res.status(401).json({
            success: false,
            message: 'Access token required',
            code: 'NO_TOKEN'
        });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        logger.debug('Token valid', { userId: decoded.id, username: decoded.username });
        next();
    } catch (error) {
        logger.error('Token verification failed', {
            error: error.message,
            errorName: error.name,
            path: req.path
        });

        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: 'Token expired',
                code: 'TOKEN_EXPIRED'
            });
        }
        return res.status(401).json({
            success: false,
            message: 'Invalid token: ' + error.message,
            code: 'INVALID_TOKEN'
        });
    }
};

// Middleware to check user role
const requireRole = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required'
            });
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: 'Insufficient permissions'
            });
        }

        next();
    };
};

// Optional: Verify ESP32 API key for device endpoints
const verifyApiKey = (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    const expectedKey = process.env.ESP32_API_KEY;

    // If no API key is configured, allow all requests
    if (!expectedKey) {
        return next();
    }

    if (!apiKey || apiKey !== expectedKey) {
        return res.status(401).json({
            success: false,
            message: 'Invalid API key'
        });
    }

    next();
};

module.exports = { verifyToken, requireRole, verifyApiKey };
