-- Persistent state for optional Discord contest and weekly digest announcements.
CREATE TABLE IF NOT EXISTS discord_event_state (
    state_key VARCHAR(128) NOT NULL,
    state_value TEXT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (state_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
