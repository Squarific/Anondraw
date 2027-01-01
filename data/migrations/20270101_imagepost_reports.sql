-- User reports for public feed/artwork posts reviewed by admins.
CREATE TABLE IF NOT EXISTS imagepost_reports (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    postid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    reason VARCHAR(255) NOT NULL DEFAULT '',
    created DATETIME NOT NULL,
    resolved_at DATETIME NULL DEFAULT NULL,
    resolved_by INT UNSIGNED NULL DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY imagepost_reports_post_user (postid, userid),
    INDEX imagepost_reports_open (resolved_at, created),
    INDEX imagepost_reports_post (postid)
);
