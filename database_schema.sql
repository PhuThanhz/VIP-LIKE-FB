-- =============================================================================
-- VIPLIKE RADIANT v2.0 - DATABASE SCHEMA CHO MYSQL WORKBENCH
-- Create the Database and tables storing Vias, Fanpages, History, Queue & Users
-- =============================================================================

CREATE DATABASE IF NOT EXISTS `autopost_saas` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `autopost_saas`;

-- 1. USERS TABLE (LOGIN SYSTEM / ADMIN ACCOUNTS)
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(64) NOT NULL UNIQUE,
  `email` VARCHAR(128) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(128) NULL,
  `role` ENUM('ADMIN', 'USER') DEFAULT 'ADMIN',
  `status` ENUM('ACTIVE', 'BANNED') DEFAULT 'ACTIVE',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Create the default Admin account (password: admin123)
INSERT INTO `users` (`id`, `username`, `email`, `password_hash`, `full_name`, `role`)
VALUES (1, 'admin', 'admin@viplike.local', '$2a$10$wE99qF/0m0c3jO2V3vL7u.GZt.m6qF/0m0c3jO2V3vL7u.GZt.m6q', 'VIPLIKE Administrator', 'ADMIN')
ON DUPLICATE KEY UPDATE `username` = `username`;

-- 2. SOCIAL_ACCOUNTS TABLE (STORES VIAS & COOKIES & PROXIES)
CREATE TABLE IF NOT EXISTS `social_accounts` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT DEFAULT 1,
  `platform` VARCHAR(64) DEFAULT 'FACEBOOK_PROFILE',
  `platform_account_id` VARCHAR(128) NOT NULL,
  `access_token` TEXT NOT NULL,
  `page_name` VARCHAR(255) NOT NULL,
  `account_type` VARCHAR(64) DEFAULT 'PERSONAL_PROFILE_COOKIE',
  `proxy_url` VARCHAR(255) NULL,
  `token_status` VARCHAR(32) DEFAULT 'OK',
  `token_checked_at` TIMESTAMP NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_user_platform` (`user_id`, `platform`),
  INDEX `idx_platform_account_id` (`platform_account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. BUFF_MONITORS TABLE (POST HUNTER - AUTO-MONITOR FOR NEW POSTS)
CREATE TABLE IF NOT EXISTS `buff_monitors` (
  `id` VARCHAR(64) PRIMARY KEY,
  `user_id` INT DEFAULT 1,
  `target_type` ENUM('PAGE', 'GROUP', 'PROFILE') DEFAULT 'PAGE',
  `target_name` VARCHAR(255) NOT NULL,
  `target_url` TEXT NOT NULL,
  `target_likes` VARCHAR(32) DEFAULT 'ALL',
  `reaction_type` VARCHAR(32) DEFAULT 'RANDOM_POSITIVE',
  `delay_minutes` INT DEFAULT 0,
  `scan_interval_minutes` INT DEFAULT 10,
  `via_mode` VARCHAR(32) DEFAULT 'ALL_VIAS',
  `enable_comment` BOOLEAN DEFAULT FALSE,
  `comment_list` JSON NULL,
  `is_active` BOOLEAN DEFAULT TRUE,
  `last_scanned_at` TIMESTAMP NULL,
  `total_posts_found` INT DEFAULT 0,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. BUFF_QUEUE TABLE (AUTO QUEUE FOR THE BUFFER WORKER)
CREATE TABLE IF NOT EXISTS `buff_queue` (
  `id` VARCHAR(64) PRIMARY KEY,
  `target_url` TEXT NOT NULL,
  `target_likes` INT DEFAULT 30,
  `reaction_type` VARCHAR(32) DEFAULT 'RANDOM_POSITIVE',
  `delay_minutes` INT DEFAULT 0,
  `enable_comment` BOOLEAN DEFAULT FALSE,
  `comment_list` JSON NULL,
  `status` ENUM('WAITING', 'RUNNING', 'COMPLETED', 'FAILED', 'PAUSED') DEFAULT 'WAITING',
  `progress_likes` INT DEFAULT 0,
  `progress_comments` INT DEFAULT 0,
  `schedule_time` TIMESTAMP NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `completed_at` TIMESTAMP NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. BUFF_HISTORY TABLE (DEDUPE REGISTRY & ENGAGEMENT HISTORY)
CREATE TABLE IF NOT EXISTS `buff_history` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT DEFAULT 1,
  `target_url` TEXT NOT NULL,
  `page_id` VARCHAR(128) NOT NULL,
  `page_name` VARCHAR(255) NOT NULL,
  `interaction_type` VARCHAR(32) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_history_url_page` (`target_url`(191), `page_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5b. BUFF_LOGS TABLE (PER-RUN HISTORY - SHOWN ON THE LOGS & HISTORY PAGE)
-- The backend also creates this table on startup (db.js > ensureBuffLogsTable)
CREATE TABLE IF NOT EXISTS `buff_logs` (
  `id` VARCHAR(64) PRIMARY KEY,
  `user_id` INT DEFAULT 1,
  `run_type` VARCHAR(16) NOT NULL,
  `target_url` TEXT NOT NULL,
  `reaction_type` VARCHAR(32),
  `engagement_mode` VARCHAR(32),
  `account_name` VARCHAR(255),
  `total_pages` INT DEFAULT 0,
  `success_count` INT DEFAULT 0,
  `already_liked_count` INT DEFAULT 0,
  `failed_count` INT DEFAULT 0,
  `comment_count` INT DEFAULT 0,
  `customer_tag` VARCHAR(64) NULL,
  `details` LONGTEXT,
  `created_at` DATETIME(3) NOT NULL,
  INDEX `idx_buff_logs_created` (`created_at`),
  INDEX `idx_buff_logs_customer` (`customer_tag`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. SOFTWARE_LICENSES TABLE (TOOL RENTAL & MACHINE LICENSE LOCK SYSTEM)
CREATE TABLE IF NOT EXISTS `software_licenses` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `license_key` VARCHAR(64) NOT NULL UNIQUE,
  `customer_name` VARCHAR(128) NOT NULL,
  `customer_contact` VARCHAR(128) NULL,
  `hardware_hwid` VARCHAR(128) NULL,
  `package_type` ENUM('TRIAL_3DAYS', '1_MONTH', '3_MONTHS', '6_MONTHS', '1_YEAR', 'LIFETIME') DEFAULT '1_MONTH',
  `max_vias` INT DEFAULT 50,
  `status` ENUM('ACTIVE', 'EXPIRED', 'LOCKED', 'PENDING') DEFAULT 'ACTIVE',
  `activated_at` TIMESTAMP NULL,
  `expires_at` TIMESTAMP NOT NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_license_key` (`license_key`),
  INDEX `idx_hardware_hwid` (`hardware_hwid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Create 1 sample license key for trying it out or demoing to customers:
INSERT INTO `software_licenses` (`id`, `license_key`, `customer_name`, `customer_contact`, `package_type`, `max_vias`, `status`, `expires_at`, `notes`)
VALUES (1, 'VIP-PRO-2026-TRIAL-8888', 'VIPLIKE Rental Partner (Sample license)', '0988888888', '1_MONTH', 100, 'ACTIVE', DATE_ADD(NOW(), INTERVAL 30 DAY), 'Sample 30-day rental plan for a client machine')
ON DUPLICATE KEY UPDATE `license_key` = `license_key`;

SELECT 'Database autopost_saas & License Rental tables created successfully!' AS result;

