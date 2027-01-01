-- Remember-me tokens and session-management metadata for shared player sessions.
ALTER TABLE user_sessions
    ADD COLUMN session_id CHAR(48) NULL AFTER key_hash,
    ADD COLUMN user_agent VARCHAR(512) NULL AFTER expires_at,
    ADD COLUMN ip VARCHAR(64) NULL AFTER user_agent,
    ADD COLUMN remember_me TINYINT(1) NOT NULL DEFAULT 0 AFTER ip,
    ADD COLUMN remember_token_hash CHAR(64) NULL AFTER remember_me,
    ADD COLUMN remember_expires_at BIGINT NULL AFTER remember_token_hash,
    ADD COLUMN last_remember_at BIGINT NULL AFTER remember_expires_at;

UPDATE user_sessions SET session_id = LEFT(key_hash, 48) WHERE session_id IS NULL;

ALTER TABLE user_sessions
    MODIFY COLUMN session_id CHAR(48) NOT NULL,
    ADD UNIQUE KEY user_sessions_session_id (session_id),
    ADD KEY user_sessions_remember_token (remember_token_hash),
    ADD KEY user_sessions_remember_expires (remember_expires_at);
