-- Per-post search/moderation flags for indexable public artwork pages.
-- Deleted posts continue to use deleted_at; these flags let moderators hide
-- NSFW or spam posts from search and sitemaps without deleting them.
ALTER TABLE imageposts
    ADD COLUMN nsfw TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN search_indexable TINYINT(1) NOT NULL DEFAULT 1;
