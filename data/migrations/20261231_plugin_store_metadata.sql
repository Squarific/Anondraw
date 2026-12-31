-- Add browse/install metadata for fine-grained mods and modpacks.
ALTER TABLE `plugins`
    ADD COLUMN `kind` VARCHAR(16) NOT NULL DEFAULT 'mod' AFTER `description`,
    ADD COLUMN `category` VARCHAR(64) NOT NULL DEFAULT 'general' AFTER `kind`,
    ADD COLUMN `tags` VARCHAR(512) NOT NULL DEFAULT '' AFTER `category`,
    ADD COLUMN `dependencies` TEXT NULL AFTER `tags`;
