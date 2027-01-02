ALTER TABLE users
    ADD COLUMN profile_website VARCHAR(255) NOT NULL DEFAULT '',
    ADD COLUMN profile_github VARCHAR(255) NOT NULL DEFAULT '',
    ADD COLUMN profile_x VARCHAR(255) NOT NULL DEFAULT '',
    ADD COLUMN profile_discord VARCHAR(255) NOT NULL DEFAULT '';

ALTER TABLE imagepost_comments
    ADD COLUMN parentid INT UNSIGNED NULL DEFAULT NULL,
    ADD INDEX imagepost_comments_parent (postid, parentid, created);

CREATE TABLE IF NOT EXISTS imagepost_comment_likes (
    commentid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY (commentid, userid),
    INDEX imagepost_comment_likes_user (userid)
);

CREATE TABLE IF NOT EXISTS social_notifications (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED NOT NULL,
    actorid INT UNSIGNED NULL DEFAULT NULL,
    type VARCHAR(32) NOT NULL,
    postid INT UNSIGNED NULL DEFAULT NULL,
    commentid INT UNSIGNED NULL DEFAULT NULL,
    preview VARCHAR(255) NOT NULL DEFAULT '',
    created DATETIME NOT NULL,
    isRead BIT NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    INDEX social_notifications_user (userid, isRead, created),
    INDEX social_notifications_actor (actorid, created),
    INDEX social_notifications_post (postid),
    INDEX social_notifications_comment (commentid)
);

CREATE TABLE IF NOT EXISTS user_blocks (
    blockerid INT UNSIGNED NOT NULL,
    blockedid INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY (blockerid, blockedid),
    INDEX user_blocks_blocked (blockedid, blockerid)
);

CREATE TABLE IF NOT EXISTS user_mutes (
    blockerid INT UNSIGNED NOT NULL,
    blockedid INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY (blockerid, blockedid),
    INDEX user_mutes_blocked (blockedid, blockerid)
);

CREATE TABLE IF NOT EXISTS user_privacy (
    userid INT UNSIGNED NOT NULL,
    allow_messages VARCHAR(16) NOT NULL DEFAULT 'everyone',
    allow_comments VARCHAR(16) NOT NULL DEFAULT 'everyone',
    show_online TINYINT(1) NOT NULL DEFAULT 1,
    updated DATETIME NOT NULL,
    PRIMARY KEY (userid)
);

CREATE TABLE IF NOT EXISTS user_reports (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED NOT NULL,
    targetid INT UNSIGNED NOT NULL,
    reason VARCHAR(255) NOT NULL DEFAULT '',
    created DATETIME NOT NULL,
    resolved_at DATETIME NULL DEFAULT NULL,
    resolved_by INT UNSIGNED NULL DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY user_reports_pair (userid, targetid),
    INDEX user_reports_open (resolved_at, created),
    INDEX user_reports_target (targetid)
);
