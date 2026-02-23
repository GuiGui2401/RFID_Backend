-- NFC Access Control System Database Schema
-- Run this script to create the database structure

CREATE DATABASE IF NOT EXISTS nfc_access_control;
USE nfc_access_control;

-- Table: users (Administrators for JWT login)
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'operator', 'viewer') DEFAULT 'operator',
    is_active BOOLEAN DEFAULT TRUE,
    last_login DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Table: campus (Sites/Locations)
CREATE TABLE IF NOT EXISTS campus (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    code VARCHAR(20) NOT NULL UNIQUE,
    address VARCHAR(255),
    city VARCHAR(100),
    timezone VARCHAR(50) DEFAULT 'Europe/Paris',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Table: devices (ESP32 readers)
CREATE TABLE IF NOT EXISTS devices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    device_id VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    campus_id INT,
    location VARCHAR(100),
    device_type ENUM('entry', 'exit', 'both') DEFAULT 'both',
    firmware_version VARCHAR(20),
    ip_address VARCHAR(45),
    last_heartbeat DATETIME NULL,
    is_online BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (campus_id) REFERENCES campus(id) ON DELETE SET NULL
);

-- Table: personnel (Employees/Students)
CREATE TABLE IF NOT EXISTS personnel (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id VARCHAR(50) UNIQUE,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NOT NULL,
    email VARCHAR(100),
    phone VARCHAR(20),
    department VARCHAR(100),
    position VARCHAR(100),
    campus_id INT,
    badge_uid VARCHAR(20) UNIQUE,
    photo_url VARCHAR(255),
    access_level ENUM('full', 'restricted', 'temporary', 'none') DEFAULT 'restricted',
    access_start DATE,
    access_end DATE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (campus_id) REFERENCES campus(id) ON DELETE SET NULL,
    INDEX idx_badge_uid (badge_uid),
    INDEX idx_employee_id (employee_id)
);

-- Table: access_logs (Access history)
CREATE TABLE IF NOT EXISTS access_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    personnel_id INT,
    device_id INT,
    badge_uid VARCHAR(20),
    access_type ENUM('entry', 'exit', 'denied', 'unknown') NOT NULL,
    access_result ENUM('granted', 'denied', 'error') NOT NULL,
    denial_reason VARCHAR(100),
    timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    synced BOOLEAN DEFAULT TRUE,
    FOREIGN KEY (personnel_id) REFERENCES personnel(id) ON DELETE SET NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    INDEX idx_timestamp (timestamp),
    INDEX idx_badge_uid (badge_uid),
    INDEX idx_personnel_id (personnel_id)
);

-- Table: badge_enrollments (Pending badge associations)
CREATE TABLE IF NOT EXISTS badge_enrollments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    badge_uid VARCHAR(20) NOT NULL UNIQUE,
    device_id INT,
    scanned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status ENUM('pending', 'associated', 'rejected') DEFAULT 'pending',
    associated_personnel_id INT NULL,
    associated_at DATETIME NULL,
    associated_by INT NULL,
    notes TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    FOREIGN KEY (associated_personnel_id) REFERENCES personnel(id) ON DELETE SET NULL,
    FOREIGN KEY (associated_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_status (status),
    INDEX idx_badge_uid (badge_uid)
);

-- Table: refresh_tokens (For JWT refresh token management)
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    token_hash VARCHAR(255) NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    revoked BOOLEAN DEFAULT FALSE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_token_hash (token_hash),
    INDEX idx_user_id (user_id)
);

-- Insert default admin user (password: admin123 - CHANGE IN PRODUCTION!)
-- Password hash for 'admin123' using bcrypt
INSERT INTO users (username, email, password_hash, role) VALUES
('admin', 'admin@example.com', '$2a$10$C/y/WbQAapZF9rptEaf/Zec5nrOcVBpu3j9X4pvT3OuE72S7Fzble', 'admin')
ON DUPLICATE KEY UPDATE username = username;

-- Insert sample campus
INSERT INTO campus (name, code, address, city) VALUES
('Campus Principal', 'MAIN', '123 Rue de l''Innovation', 'Paris'),
('Campus Secondaire', 'SEC', '456 Avenue de la Tech', 'Lyon')
ON DUPLICATE KEY UPDATE name = name;

-- Insert sample device
INSERT INTO devices (device_id, name, campus_id, location, device_type) VALUES
('ESP32-001', 'Entrée Principale', 1, 'Hall d''entrée', 'entry'),
('ESP32-002', 'Sortie Parking', 1, 'Parking souterrain', 'exit')
ON DUPLICATE KEY UPDATE name = name;
