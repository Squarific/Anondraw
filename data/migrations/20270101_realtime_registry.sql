-- Persistent realtime server registry and room-ownership leases for the load balancer.
CREATE TABLE IF NOT EXISTS realtime_servers (
    server_id VARCHAR(64) NOT NULL,
    url VARCHAR(255) NOT NULL,
    lease_token VARCHAR(64) NOT NULL,
    lease_epoch BIGINT NOT NULL,
    lease_expires_at BIGINT NOT NULL,
    last_heartbeat_at BIGINT NOT NULL,
    registered_at BIGINT NOT NULL,
    rooms_json MEDIUMTEXT NOT NULL,
    activity_json MEDIUMTEXT NOT NULL,
    load_value INT NOT NULL DEFAULT 0,
    overloaded TINYINT(1) NOT NULL DEFAULT 0,
    draining TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (server_id),
    UNIQUE KEY realtime_servers_url (url),
    KEY realtime_servers_lease_expires (lease_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
