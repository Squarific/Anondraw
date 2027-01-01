-- Shared player-server login sessions backed by MySQL with hashed keys and TTL.
CREATE TABLE IF NOT EXISTS user_sessions (
    key_hash CHAR(64) NOT NULL,
    user_id INT NOT NULL,
    email VARCHAR(255) NOT NULL,
    created_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    PRIMARY KEY (key_hash),
    KEY user_sessions_user_id (user_id),
    KEY user_sessions_email (email),
    KEY user_sessions_expires_at (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One-time migration markers for the session store (for example the legacy
-- .sessions.json import so logged-out sessions are never resurrected).
CREATE TABLE IF NOT EXISTS user_sessions_meta (
    meta_key VARCHAR(64) NOT NULL,
    meta_value VARCHAR(255) NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (meta_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
