-- One Discord account link per AnonDraw account (and vice versa) for OAuth
-- account linking. Tokens are never stored; only the Discord user id and
-- public profile fields needed to show the linked account.

CREATE TABLE IF NOT EXISTS discord_account_links (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED NOT NULL,
    discord_user_id VARCHAR(64) NOT NULL,
    discord_username VARCHAR(128) NULL DEFAULT NULL,
    discord_avatar VARCHAR(256) NULL DEFAULT NULL,
    linked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_discord_account_user (userid),
    UNIQUE KEY uniq_discord_account_discord (discord_user_id)
);
