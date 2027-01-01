-- Public native feedback posts, optionally linked to GitHub issues.
CREATE TABLE IF NOT EXISTS feedback_posts (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED NOT NULL,
    title VARCHAR(120) NOT NULL,
    body TEXT NOT NULL,
    category VARCHAR(32) NOT NULL DEFAULT 'general',
    created DATETIME NOT NULL,
    deleted_at DATETIME NULL DEFAULT NULL,
    github_issue_number INT UNSIGNED NULL DEFAULT NULL,
    github_issue_url VARCHAR(255) NULL DEFAULT NULL,
    PRIMARY KEY (id),
    INDEX feedback_posts_created (deleted_at, created),
    INDEX feedback_posts_userid (userid)
);
