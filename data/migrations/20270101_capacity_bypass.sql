-- Server-controlled capacity bypass flag for special accounts.
-- Fresh databases created from data/start/database.sql include this column.
-- Existing premium members are handled through the premium.level lookup and
-- do not need this flag.

ALTER TABLE users
    ADD COLUMN capacityBypass TINYINT(1) NOT NULL DEFAULT 0;

-- Account id 1 is the long-standing primary operator account.
UPDATE users SET capacityBypass = 1 WHERE id = 1;
