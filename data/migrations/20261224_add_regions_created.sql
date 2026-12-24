-- Adds a creation timestamp column to existing protected regions installations.
-- Fresh databases created from data/start/database.sql already include this column.
--
-- Existing regions have no recorded creation date. Add the column without a
-- timestamp default first so those rows stay NULL, then apply the default so all
-- newly created regions get a creation timestamp. The client displays "Unknown"
-- for regions without a recorded creation date.

ALTER TABLE regions ADD COLUMN created DATETIME NULL DEFAULT NULL;
ALTER TABLE regions MODIFY COLUMN created DATETIME NULL DEFAULT CURRENT_TIMESTAMP;
