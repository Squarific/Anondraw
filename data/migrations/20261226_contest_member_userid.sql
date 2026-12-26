-- Links contest team members to registered user accounts.
-- Legacy entries and external guests keep NULL userId; the team owner remains
-- stored on teams.owner and is also written as a members row for new entries.

ALTER TABLE members ADD COLUMN userId INT UNSIGNED NULL DEFAULT NULL AFTER teamid;
ALTER TABLE members ADD INDEX (userId);
