-- Adds the public/private flag for favorite locations.
-- Fresh databases created from data/start/database.sql already include this column.
-- Existing favorites remain private unless their owner marks them public.

ALTER TABLE favorites ADD COLUMN isPublic TINYINT(1) NOT NULL DEFAULT 0;
