-- Adds the natural primary keys, uniqueness guarantees and query indexes
-- identified by the database schema audit.
--
-- Fresh databases created from data/start/database.sql already have the final
-- layout. Existing installations run this file once before deploying servers
-- that rely on the constraints.
--
-- Duplicate rows predate the constraints. The migration collapses them before
-- adding each key:
-- - friendlist: keep one row per (from_id, to_id), using the earliest friendtime
-- - permissions: keep one row per (roomid, userid), using the highest level
-- - regions_permissions: keep one row per (regionId, userId)
-- - favorites: keep one row per (room, owner, x, y), preferring a public entry
--
-- Rows with NULL values in key columns are invalid for every code path that
-- writes these tables and are removed while rebuilding them.

-- friendlist: one directed row per friendship direction.
CREATE TEMPORARY TABLE friendlist_dedup (
    from_id INT NOT NULL,
    to_id INT NOT NULL,
    friendtime DATETIME,
    PRIMARY KEY (from_id, to_id)
);

INSERT INTO friendlist_dedup (from_id, to_id, friendtime)
SELECT from_id, to_id, MIN(friendtime)
FROM friendlist
WHERE from_id IS NOT NULL AND to_id IS NOT NULL
GROUP BY from_id, to_id;

DELETE FROM friendlist;
INSERT INTO friendlist (from_id, to_id, friendtime)
SELECT from_id, to_id, friendtime FROM friendlist_dedup;
DROP TEMPORARY TABLE friendlist_dedup;

ALTER TABLE friendlist
    DROP INDEX from_id,
    ADD PRIMARY KEY (from_id, to_id);

-- permissions: one permission level per room/user pair.
CREATE TEMPORARY TABLE permissions_dedup (
    roomid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    level INT UNSIGNED,
    PRIMARY KEY (roomid, userid)
);

INSERT INTO permissions_dedup (roomid, userid, level)
SELECT roomid, userid, MAX(level)
FROM permissions
WHERE roomid IS NOT NULL AND userid IS NOT NULL
GROUP BY roomid, userid;

DELETE FROM permissions;
INSERT INTO permissions (roomid, userid, level)
SELECT roomid, userid, level FROM permissions_dedup;
DROP TEMPORARY TABLE permissions_dedup;

ALTER TABLE permissions
    DROP INDEX roomid,
    ADD PRIMARY KEY (roomid, userid);

-- regions_permissions: one row per region/user pair.
CREATE TEMPORARY TABLE regions_permissions_dedup (
    regionId INT UNSIGNED NOT NULL,
    userId INT UNSIGNED NOT NULL,
    PRIMARY KEY (regionId, userId)
);

INSERT INTO regions_permissions_dedup (regionId, userId)
SELECT DISTINCT regionId, userId
FROM regions_permissions
WHERE regionId IS NOT NULL AND userId IS NOT NULL;

DELETE FROM regions_permissions;
INSERT INTO regions_permissions (regionId, userId)
SELECT regionId, userId FROM regions_permissions_dedup;
DROP TEMPORARY TABLE regions_permissions_dedup;

ALTER TABLE regions_permissions
    DROP INDEX regionId,
    ADD PRIMARY KEY (regionId, userId);

-- favorites: one favorite per room/owner/coordinate, plus an index covering
-- the public favorite listing query.
CREATE TEMPORARY TABLE favorites_dedup (
    owner INT UNSIGNED NOT NULL,
    x BIGINT NOT NULL,
    y BIGINT NOT NULL,
    room VARCHAR(255) NOT NULL,
    name VARCHAR(255),
    isPublic TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (room, owner, x, y)
);

INSERT IGNORE INTO favorites_dedup (owner, x, y, room, name, isPublic)
SELECT owner, x, y, room, name, isPublic
FROM favorites
WHERE owner IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL AND room IS NOT NULL
ORDER BY isPublic DESC, (name IS NULL OR name = '') ASC, name ASC;

DELETE FROM favorites;
INSERT INTO favorites (owner, x, y, room, name, isPublic)
SELECT owner, x, y, room, name, isPublic FROM favorites_dedup;
DROP TEMPORARY TABLE favorites_dedup;

ALTER TABLE favorites
    DROP INDEX room,
    ADD PRIMARY KEY (room, owner, x, y),
    ADD INDEX (room, isPublic, name, x, y);

-- messages: make the auto-increment identifier the actual primary key, give
-- isRead a default and index the conversation and pagination lookups.
UPDATE messages SET isRead = 0 WHERE isRead IS NULL;

ALTER TABLE messages
    DROP INDEX id,
    DROP INDEX fromId,
    DROP INDEX toId,
    MODIFY COLUMN isRead BIT NOT NULL DEFAULT 0,
    ADD PRIMARY KEY (id),
    ADD INDEX (fromId, toId, send, id),
    ADD INDEX (toId, fromId, send, id);

-- Supporting indexes for foreign-key-style lookups done without constraints.
ALTER TABLE members ADD INDEX (teamid);
ALTER TABLE premium ADD INDEX (userid);
