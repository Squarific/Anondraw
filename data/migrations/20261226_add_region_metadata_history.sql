-- Adds modification metadata and a full change history for protected regions.
-- Fresh databases created from data/start/database.sql already include these
-- columns and the region_history table.
--
-- Existing regions treat their creation timestamp/owner as the initial
-- modification. Regions that predate the creation-date migration keep NULL
-- values and the client displays them as Unknown.

ALTER TABLE regions
    ADD COLUMN modified DATETIME NULL DEFAULT NULL AFTER created,
    ADD COLUMN modified_by INT UNSIGNED NULL DEFAULT NULL AFTER modified;

UPDATE regions SET modified = created, modified_by = owner WHERE modified IS NULL;

CREATE TABLE IF NOT EXISTS region_history (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    regionId INT UNSIGNED NOT NULL,
    room VARCHAR(255) NOT NULL,
    regionOwner INT UNSIGNED NOT NULL,
    action VARCHAR(32) NOT NULL,
    actorId INT UNSIGNED NOT NULL,
    targetUserId INT UNSIGNED NULL DEFAULT NULL,
    oldValue TEXT NULL,
    newValue TEXT NULL,
    createdAt DATETIME NOT NULL,
    PRIMARY KEY (id),
    INDEX (regionId, createdAt),
    INDEX (room, createdAt),
    INDEX (regionOwner, createdAt)
);
