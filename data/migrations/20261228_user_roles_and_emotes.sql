-- Introduces persisted user roles and premium custom emotes for existing
-- installations. Fresh databases created from data/start/database.sql already
-- include these changes.
--
-- Existing hardcoded administrator accounts are mapped to the admin role.
-- The user_emotes table holds one custom emote per premium account; editing an
-- approved emote resets its status to pending for re-review.

ALTER TABLE users
    ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'user';

UPDATE users SET role = 'admin' WHERE id IN (1, 27, 2659);

CREATE TABLE IF NOT EXISTS user_emotes (
    userid INT UNSIGNED NOT NULL,
    name VARCHAR(24) NOT NULL,
    image_id CHAR(48) NOT NULL,
    media_type VARCHAR(16) NOT NULL DEFAULT 'image/png',
    file_size INT UNSIGNED NOT NULL,
    width SMALLINT UNSIGNED NOT NULL,
    height SMALLINT UNSIGNED NOT NULL,
    frame_count SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    loop_count INT UNSIGNED NULL,
    duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    rejection_reason VARCHAR(255) NULL,
    created DATETIME NOT NULL,
    updated DATETIME NOT NULL,
    reviewed_at DATETIME NULL,
    reviewed_by INT UNSIGNED NULL,
    PRIMARY KEY(userid),
    UNIQUE KEY(name),
    INDEX(status, name),
    INDEX(reviewed_by)
);
