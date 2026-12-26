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
