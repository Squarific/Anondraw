-- Adds feed post identifiers, post types, edit/delete tracking, edit history,
-- likes and comments for existing installations.
-- Fresh databases created from data/start/database.sql already include these
-- columns and tables.
--
-- Deletes are soft deletes: rows stay in the database for moderation, but are
-- hidden from all normal feed and comment queries (including from their author).
-- Every edited post/comment keeps the replaced text in a revisions table.

ALTER TABLE imageposts
    ADD COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST,
    ADD COLUMN posttype VARCHAR(16) NOT NULL DEFAULT 'story',
    ADD COLUMN edited_at DATETIME NULL DEFAULT NULL,
    ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL;

-- Existing profile/header uploads were stored as imageposts before feed types
-- existed. Keep the rows for moderation, but mark them so feeds exclude them.
UPDATE imageposts SET posttype = 'profile' WHERE story = 'New profile picture.';
UPDATE imageposts SET posttype = 'header' WHERE story = 'New header image.';

CREATE TABLE IF NOT EXISTS imagepost_revisions (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    postid INT UNSIGNED NOT NULL,
    story TEXT,
    edited_by INT UNSIGNED,
    archived_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    INDEX (postid, id)
);

CREATE TABLE IF NOT EXISTS imagepost_likes (
    postid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY (postid, userid),
    INDEX (userid)
);

CREATE TABLE IF NOT EXISTS imagepost_comments (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    postid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    story TEXT NOT NULL,
    created DATETIME NOT NULL,
    edited_at DATETIME NULL DEFAULT NULL,
    deleted_at DATETIME NULL DEFAULT NULL,
    PRIMARY KEY (id),
    INDEX (postid, created),
    INDEX (userid)
);

CREATE TABLE IF NOT EXISTS imagepost_comment_revisions (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    commentid INT UNSIGNED NOT NULL,
    story TEXT,
    edited_by INT UNSIGNED,
    archived_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    INDEX (commentid, id)
);

ALTER TABLE friendlist
    ADD INDEX (from_id, to_id),
    ADD INDEX (to_id, from_id);
