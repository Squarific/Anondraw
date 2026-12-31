-- Per-account upvotes for verified plugin-store mods and modpacks.
-- Fresh installations get the same table from data/start/siteplugins.sql.
CREATE TABLE IF NOT EXISTS `plugin_upvotes` (
    pluginuuid binary(16) NOT NULL,
    useruuid binary(16) NOT NULL,
    created datetime DEFAULT CURRENT_TIMESTAMP NOT NULL,
    PRIMARY KEY(pluginuuid, useruuid),
    INDEX(useruuid),
    INDEX(created)
);
