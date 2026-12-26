SET GLOBAL sql_mode=(SELECT REPLACE(@@sql_mode,'ONLY_FULL_GROUP_BY',''));

CREATE TABLE IF NOT EXISTS users (
	id INT UNSIGNED AUTO_INCREMENT,
	email VARCHAR(255) UNIQUE,
	pass VARCHAR(64),
	referral INT UNSIGNED,
	PRIMARY KEY(id),
	INDEX (email, pass)
);

ALTER TABLE users ADD COLUMN last_username VARCHAR(32);
ALTER TABLE users ADD COLUMN bio TEXT;
ALTER TABLE users ADD COLUMN last_online DATETIME;
ALTER TABLE users ADD COLUMN register_datetime DATETIME;
ALTER TABLE users ADD COLUMN headerImage VARCHAR(128);
ALTER TABLE users ADD COLUMN profileImage VARCHAR(128);
ALTER TABLE users ADD COLUMN uuid BINARY(16);

DELIMITER //

CREATE FUNCTION UUID_TO_BIN(_uuid BINARY(36))
    RETURNS BINARY(16)
    LANGUAGE SQL  DETERMINISTIC  CONTAINS SQL  SQL SECURITY INVOKER
RETURN
    UNHEX(CONCAT(
        SUBSTR(_uuid, 15, 4),
        SUBSTR(_uuid, 10, 4),
        SUBSTR(_uuid,  1, 8),
        SUBSTR(_uuid, 20, 4),
        SUBSTR(_uuid, 25) ));
//
CREATE FUNCTION BIN_TO_UUID(_bin BINARY(16))
    RETURNS BINARY(36)
    LANGUAGE SQL  DETERMINISTIC  CONTAINS SQL  SQL SECURITY INVOKER
RETURN
    LCASE(CONCAT_WS('-',
        HEX(SUBSTR(_bin,  5, 4)),
        HEX(SUBSTR(_bin,  3, 2)),
        HEX(SUBSTR(_bin,  1, 2)),
        HEX(SUBSTR(_bin,  9, 2)),
        HEX(SUBSTR(_bin, 11))
             ));

//
DELIMITER ;
    
CREATE TRIGGER before_insert_anondrawusers BEFORE INSERT ON users FOR EACH ROW SET new.uuid = UUID_TO_BIN(uuid());

CREATE TABLE IF NOT EXISTS teams (
	id INT UNSIGNED AUTO_INCREMENT,
	submittime DATETIME,
	image VARCHAR(128),
	owner INT UNSIGNED,
	PRIMARY KEY(id),
	INDEX(image),
	INDEX(submittime, image)
);

CREATE TABLE IF NOT EXISTS members (
	teamid INT UNSIGNED,
	name VARCHAR(32),
	social VARCHAR(128),
	INDEX(teamid)
);

CREATE TABLE IF NOT EXISTS votes (
	userid INT UNSIGNED,
	votetime DATETIME,
	weight INT,
	image VARCHAR(128),
	INDEX(userid, image),
	INDEX(image),
	UNIQUE KEY onevote (userid, image)
);

CREATE TABLE IF NOT EXISTS forgotkeys (
	email VARCHAR(255),
	ip VARCHAR(48),
	code VARCHAR(16) UNIQUE,
	created DATETIME,
	active BIT,
	INDEX(code, created, active)
);

CREATE TABLE IF NOT EXISTS friendlist (
    from_id INT NOT NULL,
    to_id INT NOT NULL,
    friendtime DATETIME,
    PRIMARY KEY(from_id, to_id),
    INDEX(to_id, from_id)
);

CREATE TABLE IF NOT EXISTS premium (
    userid INT UNSIGNED,
    startdate DATETIME,
    level INT,
    INDEX(userid)
);

CREATE TABLE IF NOT EXISTS permissions (
    roomid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    level INT UNSIGNED,
    PRIMARY KEY(roomid, userid)
);

CREATE TABLE IF NOT EXISTS reputations (
    id INT UNSIGNED AUTO_INCREMENT,
    from_id INT UNSIGNED,
    to_id INT UNSIGNED,
	source INT UNSIGNED DEFAULT 0,
	weight DECIMAL(5, 2) DEFAULT 1,
    PRIMARY KEY (id),
    INDEX(to_id, from_id),
    INDEX(from_id, to_id)
);

CREATE TABLE IF NOT EXISTS clickableareas (
	id INT UNSIGNED AUTO_INCREMENT,
	owner INT UNSIGNED,
	x BIGINT,
	y BIGINT,
	width INT,
	height INT,
	url VARCHAR(255),
	room VARCHAR(255),
	name VARCHAR(255),
	PRIMARY KEY(id),
	INDEX(room),
	INDEX(owner, room)
);

CREATE TABLE IF NOT EXISTS imageposts (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED,
    image VARCHAR(128),
    story TEXT,
    posttype VARCHAR(16) NOT NULL DEFAULT 'story',
    created DATETIME,
    edited_at DATETIME NULL DEFAULT NULL,
    deleted_at DATETIME NULL DEFAULT NULL,
    PRIMARY KEY (id),
    INDEX (image),
    INDEX (userid, created),
    INDEX (created)
);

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

CREATE TABLE IF NOT EXISTS ipbans (
    ip VARCHAR(48),
    banned_by INT UNSIGNED,
    startdate DATETIME,
    enddate DATETIME,
    reason TEXT,
    INDEX (ip, enddate)
);

CREATE TABLE IF NOT EXISTS regions (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    PRIMARY KEY (id),
    owner INT UNSIGNED,
    minRepAllowed INT UNSIGNED,
	name VARCHAR(255),
    minX BIGINT,
    minY BIGINT,
    maxX BIGINT,
    maxY BIGINT,
    room VARCHAR(255),
    created DATETIME DEFAULT CURRENT_TIMESTAMP,
    modified DATETIME DEFAULT CURRENT_TIMESTAMP,
    modified_by INT UNSIGNED,
    INDEX (room),
    INDEX (owner, maxX, minX, maxY, minY, room)
);

CREATE TABLE IF NOT EXISTS regions_permissions (
    regionId INT UNSIGNED NOT NULL,
    userId INT UNSIGNED NOT NULL,
    PRIMARY KEY(regionId, userId)
);

CREATE TABLE IF NOT EXISTS region_history (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    regionId INT UNSIGNED NOT NULL,
    room VARCHAR(255) NOT NULL,
    regionOwner INT UNSIGNED NOT NULL,
    action VARCHAR(32) NOT NULL,
    actorId INT UNSIGNED NOT NULL,
    targetUserId INT UNSIGNED NULL DEFAULT NULL,
    oldValue TEXT NULL,
    newValue TEXT NULL,
    createdAt DATETIME NOT NULL,
    PRIMARY KEY (id),
    INDEX (regionId, createdAt),
    INDEX (room, createdAt),
    INDEX (regionOwner, createdAt)
);

CREATE TABLE IF NOT EXISTS favorites (
    owner INT UNSIGNED NOT NULL,
    x BIGINT NOT NULL,
    y BIGINT NOT NULL,
    room VARCHAR(255) NOT NULL,
    name VARCHAR(255),
    isPublic TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY(room, owner, x, y),
    INDEX(room, isPublic, name, x, y)
);

ALTER TABLE ipbans ADD INDEX banned_by (banned_by);

CREATE TABLE IF NOT EXISTS accountbans (
    userid INT UNSIGNED,
    banned_by INT UNSIGNED,
    startdate DATETIME,
    enddate DATETIME,
    reason TEXT,
    INDEX (userid, enddate)
);

CREATE TABLE IF NOT EXISTS messages (
	id BIGINT AUTO_INCREMENT,
	fromId INT,
	toId INT,
	message TEXT,
	send DATETIME,
	isRead BIT NOT NULL DEFAULT 0,
	PRIMARY KEY(id),
	INDEX(fromId, toId, send, id),
	INDEX(toId, fromId, send, id),
	INDEX(send)
);

CREATE TABLE IF NOT EXISTS usermods (
	title VARCHAR(255) UNIQUE,
	description TEXT,
	code TEXT,
	version VARCHAR(128),
	made_by INT,
	date DATETIME,
	INDEX(title, made_by)
);
