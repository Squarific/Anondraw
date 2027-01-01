-- Shared private-message socket presence across player-server instances.
CREATE TABLE IF NOT EXISTS message_presence (
    connection_id VARCHAR(128) NOT NULL,
    user_id INT NOT NULL,
    instance_id VARCHAR(64) NOT NULL,
    connected_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL,
    PRIMARY KEY (connection_id),
    KEY message_presence_user (user_id),
    KEY message_presence_instance (instance_id),
    KEY message_presence_last_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
