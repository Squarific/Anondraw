-- Adds a creation timestamp column to existing protected regions installations.
-- Fresh databases created from data/start/database.sql already include this column.
--
-- Existing regions have no recorded creation date. Add the column without a
-- timestamp default first so those rows stay NULL, then apply the default so all
-- newly created regions get a creation timestamp. The client displays "Unknown"
-- for regions without a recorded creation date.
--
-- Optional production backfill: historical player-server logs contain the
-- /createprotectedregion request URL (room, from, to) and a
-- "[PROTECTED REGION ADDED] <owner> <from> <to>" line with timestamps. They do
-- not include the inserted region id, so any backfill is best-effort manual
-- matching by owner, room and bounding coordinates; leave unmatched or ambiguous
-- rows NULL instead of guessing.

ALTER TABLE regions ADD COLUMN created DATETIME NULL DEFAULT NULL;
ALTER TABLE regions MODIFY COLUMN created DATETIME NULL DEFAULT CURRENT_TIMESTAMP;
