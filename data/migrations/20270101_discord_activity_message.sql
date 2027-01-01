-- Persist the Discord activity message id and last rendered content so the
-- player server can edit the active announcement in place when room/player
-- details change, including after restarts.

ALTER TABLE discord_activity_state
    ADD COLUMN message_id VARCHAR(64) NULL DEFAULT NULL AFTER last_announced_at,
    ADD COLUMN message_content TEXT NULL AFTER message_id;
