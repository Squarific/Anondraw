-- Persist room chat history for existing installations.
-- Fresh databases created from data/start/database.sql already include this
-- table. The real-time server keeps a bounded in-memory cache and writes new
-- room chat/emote broadcasts through the player server.

CREATE TABLE IF NOT EXISTS room_chat_messages (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    room VARCHAR(255) NOT NULL,
    type VARCHAR(16) NOT NULL DEFAULT 'chat',
    username VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    userid INT UNSIGNED NULL,
    socketid VARCHAR(64) NULL,
    created BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    INDEX (room, created, id),
    INDEX (created)
);
