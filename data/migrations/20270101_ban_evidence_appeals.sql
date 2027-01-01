-- Ban evidence, appeal tokens and ban appeal queue.
-- Adds stable ids to both historical ban tables so evidence/appeals can
-- reference individual ban records.

ALTER TABLE ipbans
    ADD COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST,
    ADD COLUMN evidence TEXT NULL DEFAULT NULL,
    ADD COLUMN room VARCHAR(255) NULL DEFAULT NULL,
    ADD COLUMN target_name VARCHAR(64) NULL DEFAULT NULL,
    ADD COLUMN target_userid INT UNSIGNED NULL DEFAULT NULL,
    ADD COLUMN appeal_token VARCHAR(64) NULL DEFAULT NULL,
    ADD COLUMN lifted_at DATETIME NULL DEFAULT NULL,
    ADD COLUMN lifted_by INT UNSIGNED NULL DEFAULT NULL,
    ADD UNIQUE KEY uniq_ipbans_appeal_token (appeal_token);

ALTER TABLE accountbans
    ADD COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST,
    ADD COLUMN evidence TEXT NULL DEFAULT NULL,
    ADD COLUMN room VARCHAR(255) NULL DEFAULT NULL,
    ADD COLUMN target_name VARCHAR(64) NULL DEFAULT NULL,
    ADD COLUMN appeal_token VARCHAR(64) NULL DEFAULT NULL,
    ADD COLUMN lifted_at DATETIME NULL DEFAULT NULL,
    ADD COLUMN lifted_by INT UNSIGNED NULL DEFAULT NULL,
    ADD UNIQUE KEY uniq_accountbans_appeal_token (appeal_token);

-- Let people appeal existing bans too. Tokens are opaque; new bans get a
-- 48-character token from crypto.randomBytes in the player server.
UPDATE ipbans SET appeal_token = REPLACE(UUID(), '-', '') WHERE appeal_token IS NULL;
UPDATE accountbans SET appeal_token = REPLACE(UUID(), '-', '') WHERE appeal_token IS NULL;

CREATE TABLE IF NOT EXISTS ban_appeals (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    ban_type VARCHAR(16) NOT NULL,
    ban_id INT UNSIGNED NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'open',
    created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME NULL DEFAULT NULL,
    resolved_by INT UNSIGNED NULL DEFAULT NULL,
    resolution TEXT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_ban_appeal (ban_type, ban_id),
    INDEX ban_appeals_status (status, created)
);
