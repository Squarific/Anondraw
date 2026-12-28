-- Adds pending friend requests for existing installations.
-- Fresh databases created from data/start/database.sql already include this
-- table. Existing friendlist rows remain accepted friendships.
--
-- Requests are directed rows keyed by (from_id, to_id). Accepting a request
-- creates the two directed friendlist rows in a transaction and removes both
-- request directions. Crossing pending requests are auto-accepted by the
-- player server.

CREATE TABLE IF NOT EXISTS friend_requests (
    from_id INT UNSIGNED NOT NULL,
    to_id INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY(from_id, to_id),
    INDEX(to_id, created)
);
