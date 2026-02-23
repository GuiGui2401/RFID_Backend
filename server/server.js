require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const { testConnection } = require('./config/database');

// Import routes
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const personnelRoutes = require('./routes/personnel');
const accessRoutes = require('./routes/access');
const devicesRoutes = require('./routes/devices');
const campusRoutes = require('./routes/campus');
const badgeRoutes = require('./routes/badge');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Serve static files from public folder
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/personnel', personnelRoutes);
app.use('/api/logs', accessRoutes);
app.use('/api/dashboard', accessRoutes);  // Dashboard stats endpoint
app.use('/api/devices', devicesRoutes);
app.use('/api/campus', campusRoutes);
app.use('/api/badges', badgeRoutes);
app.use('/api/badge', badgeRoutes);  // Alias for ESP32 compatibility
app.use('/api', apiRoutes);  // ESP32 public routes

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'NFC Access Control Server is running',
        timestamp: new Date().toISOString(),
        version: '1.0.0'
    });
});

// Serve dashboard for authenticated routes
app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

// Catch-all route - serve index.html for SPA
app.get('*', (req, res) => {
    // Don't catch API routes
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({
            success: false,
            message: 'API endpoint not found'
        });
    }
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Server error:', err);
    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
});

// Start server
async function startServer() {
    // Test database connection
    const dbConnected = await testConnection();

    if (!dbConnected) {
        console.warn('⚠ Starting server without database connection');
        console.warn('  Make sure MySQL is running and credentials are correct in .env');
    }

    app.listen(PORT, () => {
        console.log('');
        console.log('╔══════════════════════════════════════════════════╗');
        console.log('║     NFC Access Control Server                    ║');
        console.log('╠══════════════════════════════════════════════════╣');
        console.log(`║  Server running on http://localhost:${PORT}         ║`);
        console.log('║                                                  ║');
        console.log('║  Endpoints:                                      ║');
        console.log('║  • Admin UI:     http://localhost:' + PORT + '           ║');
        console.log('║  • API Health:   /api/health                     ║');
        console.log('║  • ESP32 Access: POST /api/access                ║');
        console.log('║  • ESP32 Sync:   GET /api/personnel/sync         ║');
        console.log('╚══════════════════════════════════════════════════╝');
        console.log('');
    });
}

startServer();
