const fs = require('fs');
const path = require('path');

const logDir = path.join(__dirname, '..', 'logs');
const logFile = path.join(logDir, 'app.log');

// Create logs directory if it doesn't exist
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
}

function formatDate() {
    return new Date().toISOString();
}

function writeLog(level, message, data = null) {
    const logEntry = {
        timestamp: formatDate(),
        level,
        message,
        data
    };

    const logLine = JSON.stringify(logEntry) + '\n';

    // Write to file
    fs.appendFileSync(logFile, logLine);

    // Also console log
    console.log(`[${logEntry.timestamp}] [${level}] ${message}`, data || '');
}

const logger = {
    info: (message, data) => writeLog('INFO', message, data),
    warn: (message, data) => writeLog('WARN', message, data),
    error: (message, data) => writeLog('ERROR', message, data),
    debug: (message, data) => writeLog('DEBUG', message, data)
};

module.exports = logger;
