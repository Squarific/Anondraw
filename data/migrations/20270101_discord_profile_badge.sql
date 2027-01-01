-- Opt-in public "Discord linked" profile badge for linked accounts.
ALTER TABLE discord_account_links
    ADD COLUMN show_profile_badge TINYINT(1) NOT NULL DEFAULT 0 AFTER discord_avatar;
