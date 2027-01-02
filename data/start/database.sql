SET GLOBAL sql_mode=(SELECT REPLACE(@@sql_mode,'ONLY_FULL_GROUP_BY',''));

CREATE TABLE IF NOT EXISTS users (
	id INT UNSIGNED AUTO_INCREMENT,
	email VARCHAR(255) UNIQUE,
	pass VARCHAR(255),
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
ALTER TABLE users ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN capacityBypass TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN profile_website VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN profile_github VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN profile_x VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN profile_discord VARCHAR(255) NOT NULL DEFAULT '';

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
	userId INT UNSIGNED NULL DEFAULT NULL,
	name VARCHAR(32),
	social VARCHAR(128),
	INDEX(teamid),
	INDEX(userId)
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
	code VARCHAR(128) UNIQUE,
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

CREATE TABLE IF NOT EXISTS friend_requests (
    from_id INT UNSIGNED NOT NULL,
    to_id INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY(from_id, to_id),
    INDEX(to_id, created)
);

CREATE TABLE IF NOT EXISTS premium (
    userid INT UNSIGNED,
    startdate DATETIME,
    level INT,
    INDEX(userid)
);

CREATE TABLE IF NOT EXISTS user_emotes (
    userid INT UNSIGNED NOT NULL,
    name VARCHAR(24) NOT NULL,
    image_id CHAR(48) NOT NULL,
    media_type VARCHAR(16) NOT NULL DEFAULT 'image/png',
    file_size INT UNSIGNED NOT NULL,
    width SMALLINT UNSIGNED NOT NULL,
    height SMALLINT UNSIGNED NOT NULL,
    frame_count SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    loop_count INT UNSIGNED NULL,
    duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    rejection_reason VARCHAR(255) NULL,
    created DATETIME NOT NULL,
    updated DATETIME NOT NULL,
    reviewed_at DATETIME NULL,
    reviewed_by INT UNSIGNED NULL,
    PRIMARY KEY(userid),
    UNIQUE KEY(name),
    INDEX(status, name),
    INDEX(reviewed_by)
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
    nsfw TINYINT(1) NOT NULL DEFAULT 0,
    search_indexable TINYINT(1) NOT NULL DEFAULT 1,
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
    parentid INT UNSIGNED NULL DEFAULT NULL,
    story TEXT NOT NULL,
    created DATETIME NOT NULL,
    edited_at DATETIME NULL DEFAULT NULL,
    deleted_at DATETIME NULL DEFAULT NULL,
    PRIMARY KEY (id),
    INDEX (postid, created),
    INDEX (userid),
    INDEX imagepost_comments_parent (postid, parentid, created)
);

CREATE TABLE IF NOT EXISTS imagepost_comment_likes (
    commentid INT UNSIGNED NOT NULL,
    userid INT UNSIGNED NOT NULL,
    created DATETIME NOT NULL,
    PRIMARY KEY (commentid, userid),
    INDEX imagepost_comment_likes_user (userid)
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

CREATE TABLE IF NOT EXISTS ipbans (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    ip VARCHAR(48),
    banned_by INT UNSIGNED,
    startdate DATETIME,
    enddate DATETIME,
    reason TEXT,
    evidence TEXT NULL DEFAULT NULL,
    room VARCHAR(255) NULL DEFAULT NULL,
    target_name VARCHAR(64) NULL DEFAULT NULL,
    target_userid INT UNSIGNED NULL DEFAULT NULL,
    appeal_token VARCHAR(64) NULL DEFAULT NULL,
    lifted_at DATETIME NULL DEFAULT NULL,
    lifted_by INT UNSIGNED NULL DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_ipbans_appeal_token (appeal_token),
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
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED,
    banned_by INT UNSIGNED,
    startdate DATETIME,
    enddate DATETIME,
    reason TEXT,
    evidence TEXT NULL DEFAULT NULL,
    room VARCHAR(255) NULL DEFAULT NULL,
    target_name VARCHAR(64) NULL DEFAULT NULL,
    appeal_token VARCHAR(64) NULL DEFAULT NULL,
    lifted_at DATETIME NULL DEFAULT NULL,
    lifted_by INT UNSIGNED NULL DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_accountbans_appeal_token (appeal_token),
    INDEX (userid, enddate)
);

CREATE TABLE IF NOT EXISTS ban_appeals (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    ban_type VARCHAR(16) NOT NULL,
    ban_id INT UNSIGNED NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'open',
    created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME NULL DEFAULT NULL,
    resolved_by INT UNSIGNED NULL DEFAULT NULL,
    resolution TEXT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_ban_appeal (ban_type, ban_id),
    INDEX ban_appeals_status (status, created)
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

-- Shared private-message socket presence across player-server instances.
CREATE TABLE IF NOT EXISTS message_presence (
    connection_id VARCHAR(128) NOT NULL,
    user_id INT NOT NULL,
    instance_id VARCHAR(64) NOT NULL,
    connected_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL,
    PRIMARY KEY (connection_id),
    KEY message_presence_user (user_id),
    KEY message_presence_instance (instance_id),
    KEY message_presence_last_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS room_chat_messages (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    room VARCHAR(255) NOT NULL,
    type VARCHAR(16) NOT NULL DEFAULT 'chat',
    username VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    userid INT UNSIGNED NULL,
    socketid VARCHAR(64) NULL,
    created BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    INDEX (room, created, id),
    INDEX (created)
);

CREATE TABLE IF NOT EXISTS discord_activity_state (
    id TINYINT UNSIGNED NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 0,
    pending TINYINT(1) NOT NULL DEFAULT 0,
    last_announced_at BIGINT UNSIGNED NULL DEFAULT NULL,
    message_id VARCHAR(64) NULL DEFAULT NULL,
    message_content TEXT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS discord_event_state (
    state_key VARCHAR(128) NOT NULL,
    state_value TEXT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (state_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS discord_account_links (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    userid INT UNSIGNED NOT NULL,
    discord_user_id VARCHAR(64) NOT NULL,
    discord_username VARCHAR(128) NULL DEFAULT NULL,
    discord_avatar VARCHAR(256) NULL DEFAULT NULL,
    show_profile_badge TINYINT(1) NOT NULL DEFAULT 0,
    linked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_discord_account_user (userid),
    UNIQUE KEY uniq_discord_account_discord (discord_user_id)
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


-- Contest automation tables and seeds (kept in sync with data/migrations/20261226_contest_automation.sql)
-- Automates the monthly collaborative contest lifecycle.
--
-- Fresh databases created from data/start/database.sql already include these
-- tables and seed data. Existing installations run this file once before
-- deploying the contest automation code.
--
-- Schedule (UTC):
-- - submissions: day 1 00:00:00 through day 21 23:59:59
-- - voting: day 22 00:00:00 through day 27 23:59:59
-- - results finalize at day 28 00:00:00; votes and entries remain stored

CREATE TABLE IF NOT EXISTS contest_themes (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    theme VARCHAR(255) NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    last_used_at DATETIME NULL DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY contest_theme_name (theme),
    INDEX (active, last_used_at, id)
);

CREATE TABLE IF NOT EXISTS contests (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    year SMALLINT UNSIGNED NOT NULL,
    month TINYINT UNSIGNED NOT NULL,
    themeId INT UNSIGNED NULL DEFAULT NULL,
    theme VARCHAR(255) NOT NULL,
    entry_start DATETIME NOT NULL,
    entry_end DATETIME NOT NULL,
    voting_start DATETIME NOT NULL,
    voting_end DATETIME NOT NULL,
    finalized_at DATETIME NULL DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY contest_month (year, month),
    INDEX (themeId),
    INDEX (finalized_at)
);

CREATE TABLE IF NOT EXISTS contest_results (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    contestId INT UNSIGNED NOT NULL,
    teamId INT UNSIGNED NOT NULL,
    image VARCHAR(128) NOT NULL,
    `rank` INT UNSIGNED NOT NULL,
    score INT NOT NULL DEFAULT 0,
    voteCount INT UNSIGNED NOT NULL DEFAULT 0,
    finalized_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY contest_team (contestId, teamId),
    INDEX (contestId, `rank`)
);

-- Initial theme for automatic rotation. Additional themes can be inserted into
-- contest_themes; user-submitted theme voting is a later follow-up.
INSERT INTO contest_themes (theme, active)
SELECT 'medieval', 1 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM contest_themes WHERE theme = 'medieval');

-- Backfill archived contests from existing teams rows so old entries remain
-- accessible through the contest pages.
INSERT IGNORE INTO contests (year, month, theme, entry_start, entry_end, voting_start, voting_end)
SELECT
    m.year,
    m.month,
    'Archived contest',
    STR_TO_DATE(CONCAT(m.year, '-', LPAD(m.month, 2, '0'), '-01 00:00:00'), '%Y-%m-%d %H:%i:%s'),
    STR_TO_DATE(CONCAT(m.year, '-', LPAD(m.month, 2, '0'), '-21 23:59:59'), '%Y-%m-%d %H:%i:%s'),
    STR_TO_DATE(CONCAT(m.year, '-', LPAD(m.month, 2, '0'), '-22 00:00:00'), '%Y-%m-%d %H:%i:%s'),
    STR_TO_DATE(CONCAT(m.year, '-', LPAD(m.month, 2, '0'), '-27 23:59:59'), '%Y-%m-%d %H:%i:%s')
FROM (
    SELECT DISTINCT YEAR(submittime) AS year, MONTH(submittime) AS month
    FROM teams
    WHERE submittime IS NOT NULL
) AS m;

-- Preserve the former hardcoded March/April 2018 winners in the database.
-- Existing production teams with real votes are left for runtime finalization.
INSERT IGNORE INTO contests (year, month, theme, entry_start, entry_end, voting_start, voting_end, finalized_at)
VALUES
    (2018, 3, 'Archived contest', '2018-03-01 00:00:00', '2018-03-21 23:59:59', '2018-03-22 00:00:00', '2018-03-27 23:59:59', '2018-03-28 00:00:00'),
    (2018, 4, 'Archived contest', '2018-04-01 00:00:00', '2018-04-21 23:59:59', '2018-04-22 00:00:00', '2018-04-27 23:59:59', '2018-04-28 00:00:00');

INSERT INTO teams (submittime, image, owner)
SELECT x.submittime, x.image, NULL
FROM (
    SELECT '2018-03-15 00:00:00' AS submittime, 'v1z17x6cfhnykjetnqv82jrisnmrls1xu80g1249wtpaqqlj' AS image
    UNION ALL SELECT '2018-03-15 00:00:00', 'lvq0l3qll00ybpfucdx9hr5ad8f4vi4lcovqt2pz841e4orx'
    UNION ALL SELECT '2018-03-15 00:00:00', 'xa449ptolxpem5d82zng57vnx6gwvot37s6vl8nq951eypt2'
    UNION ALL SELECT '2018-04-15 00:00:00', 'mt55j92aru800znj85q2ap926s1yduoov9k3qn8pe8i18yi8'
    UNION ALL SELECT '2018-04-15 00:00:00', 'jrnknfcy8bayk0sz73ssf33mecvhcl3pf35t6leiiezvmgwl'
    UNION ALL SELECT '2018-04-15 00:00:00', 'xticuerlpzy6c5df2h6qzgrpsxp3ecmthk0d0b0hii2bn7xb'
) AS x
WHERE NOT EXISTS (SELECT 1 FROM teams t WHERE t.image = x.image);

INSERT INTO members (teamid, name, social)
SELECT t.id, x.name, x.social
FROM (
    SELECT 'v1z17x6cfhnykjetnqv82jrisnmrls1xu80g1249wtpaqqlj' AS image, 'Coferosa' AS name, CAST(NULL AS CHAR(128)) AS social
    UNION ALL SELECT 'v1z17x6cfhnykjetnqv82jrisnmrls1xu80g1249wtpaqqlj', 'Cherry Bear', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'v1z17x6cfhnykjetnqv82jrisnmrls1xu80g1249wtpaqqlj', 'cat meow', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'lvq0l3qll00ybpfucdx9hr5ad8f4vi4lcovqt2pz841e4orx', 'electric int', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'lvq0l3qll00ybpfucdx9hr5ad8f4vi4lcovqt2pz841e4orx', 'killjoy', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'xa449ptolxpem5d82zng57vnx6gwvot37s6vl8nq951eypt2', 'Shred', 'https://www.instagram.com/sirshredder/'
    UNION ALL SELECT 'mt55j92aru800znj85q2ap926s1yduoov9k3qn8pe8i18yi8', 'PauPau', 'http://www.anondraw.com/profile/25956'
    UNION ALL SELECT 'mt55j92aru800znj85q2ap926s1yduoov9k3qn8pe8i18yi8', 'Zurg', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'jrnknfcy8bayk0sz73ssf33mecvhcl3pf35t6leiiezvmgwl', 'marmar', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'jrnknfcy8bayk0sz73ssf33mecvhcl3pf35t6leiiezvmgwl', 'JT Hornsby', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'jrnknfcy8bayk0sz73ssf33mecvhcl3pf35t6leiiezvmgwl', 'Terri', CAST(NULL AS CHAR(128))
    UNION ALL SELECT 'xticuerlpzy6c5df2h6qzgrpsxp3ecmthk0d0b0hii2bn7xb', 'IceWallow__Come', 'https://www.instagram.com/sirshredder/'
) AS x
JOIN teams t ON t.image = x.image
WHERE NOT EXISTS (
    SELECT 1 FROM members m WHERE m.teamid = t.id AND m.name = x.name
);

INSERT IGNORE INTO contest_results (contestId, teamId, image, `rank`, score, voteCount, finalized_at)
SELECT c.id, t.id, t.image, x.`rank`, 0, 0, c.finalized_at
FROM (
    SELECT 2018 AS year, 3 AS month, 1 AS `rank`, 'v1z17x6cfhnykjetnqv82jrisnmrls1xu80g1249wtpaqqlj' AS image
    UNION ALL SELECT 2018, 3, 2, 'lvq0l3qll00ybpfucdx9hr5ad8f4vi4lcovqt2pz841e4orx'
    UNION ALL SELECT 2018, 3, 3, 'xa449ptolxpem5d82zng57vnx6gwvot37s6vl8nq951eypt2'
    UNION ALL SELECT 2018, 4, 1, 'mt55j92aru800znj85q2ap926s1yduoov9k3qn8pe8i18yi8'
    UNION ALL SELECT 2018, 4, 2, 'jrnknfcy8bayk0sz73ssf33mecvhcl3pf35t6leiiezvmgwl'
    UNION ALL SELECT 2018, 4, 3, 'xticuerlpzy6c5df2h6qzgrpsxp3ecmthk0d0b0hii2bn7xb'
) AS x
JOIN contests c ON c.year = x.year AND c.month = x.month
JOIN teams t ON t.image = x.image
WHERE NOT EXISTS (
    SELECT 1 FROM votes v
    JOIN teams vt ON vt.image = v.image
    WHERE vt.submittime >= c.entry_start AND vt.submittime <= c.entry_end
);

UPDATE contests c
SET c.finalized_at = COALESCE(c.finalized_at, STR_TO_DATE(CONCAT(c.year, '-', LPAD(c.month, 2, '0'), '-28 00:00:00'), '%Y-%m-%d %H:%i:%s'))
WHERE c.year = 2018 AND c.month IN (3, 4)
  AND EXISTS (SELECT 1 FROM contest_results r WHERE r.contestId = c.id);

-- Privacy-friendly first-party analytics aggregates (no cookies, accounts or IPs).
CREATE TABLE IF NOT EXISTS analytics_daily (
    stat_date DATE NOT NULL,
    metric VARCHAR(32) NOT NULL,
    dimension VARCHAR(191) NOT NULL,
    count BIGINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (stat_date, metric, dimension),
    INDEX analytics_daily_metric_date (metric, stat_date)
);

-- Public native feedback posts, optionally linked to GitHub issues.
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

-- Runtime-editable admin settings and privileged-action audit trail.
CREATE TABLE IF NOT EXISTS admin_settings (
    setting_key VARCHAR(64) NOT NULL,
    setting_value VARCHAR(255) NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by INT NULL DEFAULT NULL,
    PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    actor_id INT NOT NULL,
    action VARCHAR(64) NOT NULL,
    target_type VARCHAR(64) NOT NULL,
    target_id VARCHAR(128) NULL DEFAULT NULL,
    old_value TEXT NULL,
    new_value TEXT NULL,
    reason VARCHAR(500) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX admin_audit_created (created_at),
    INDEX admin_audit_actor (actor_id),
    INDEX admin_audit_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Persistent realtime server registry and room-ownership leases for the load balancer.
CREATE TABLE IF NOT EXISTS realtime_servers (
    server_id VARCHAR(64) NOT NULL,
    url VARCHAR(255) NOT NULL,
    lease_token VARCHAR(64) NOT NULL,
    lease_epoch BIGINT NOT NULL,
    lease_expires_at BIGINT NOT NULL,
    last_heartbeat_at BIGINT NOT NULL,
    registered_at BIGINT NOT NULL,
    rooms_json MEDIUMTEXT NOT NULL,
    activity_json MEDIUMTEXT NOT NULL,
    load_value INT NOT NULL DEFAULT 0,
    overloaded TINYINT(1) NOT NULL DEFAULT 0,
    draining TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (server_id),
    UNIQUE KEY realtime_servers_url (url),
    KEY realtime_servers_lease_expires (lease_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Shared player-server login sessions backed by MySQL with hashed keys and TTL.
CREATE TABLE IF NOT EXISTS user_sessions (
    key_hash CHAR(64) NOT NULL,
    session_id CHAR(48) NOT NULL,
    user_id INT NOT NULL,
    email VARCHAR(255) NOT NULL,
    created_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    user_agent VARCHAR(512) NULL DEFAULT NULL,
    ip VARCHAR(64) NULL DEFAULT NULL,
    remember_me TINYINT(1) NOT NULL DEFAULT 0,
    remember_token_hash CHAR(64) NULL DEFAULT NULL,
    remember_expires_at BIGINT NULL DEFAULT NULL,
    last_remember_at BIGINT NULL DEFAULT NULL,
    PRIMARY KEY (key_hash),
    UNIQUE KEY user_sessions_session_id (session_id),
    KEY user_sessions_user_id (user_id),
    KEY user_sessions_email (email),
    KEY user_sessions_expires_at (expires_at),
    KEY user_sessions_remember_token (remember_token_hash),
    KEY user_sessions_remember_expires (remember_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One-time migration markers for the session store (for example the legacy
-- .sessions.json import so logged-out sessions are never resurrected).
CREATE TABLE IF NOT EXISTS user_sessions_meta (
    meta_key VARCHAR(64) NOT NULL,
    meta_value VARCHAR(255) NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (meta_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
