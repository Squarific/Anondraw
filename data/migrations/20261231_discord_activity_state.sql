-- Persist the optional Discord activity notifier state so dead -> active
-- transitions, pending announcements and cooldown timestamps survive
-- player-server restarts. There is only ever one row (id = 1).

CREATE TABLE IF NOT EXISTS discord_activity_state (
    id TINYINT UNSIGNED NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 0,
    pending TINYINT(1) NOT NULL DEFAULT 0,
    last_announced_at BIGINT UNSIGNED NULL DEFAULT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id)
);
