-- Store a managed image filename for plugin-store mods and modpacks.
-- Fresh installations get the same column from data/start/siteplugins.sql.
ALTER TABLE `plugins`
    ADD COLUMN `image` VARCHAR(255) NULL AFTER `dependencies`;
