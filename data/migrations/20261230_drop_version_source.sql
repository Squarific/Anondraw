-- Brightfox stores plugin version source in
-- routes/versions/pluginsources/<pluginUuid>v<major>.<minor>.<patch>.js and no
-- longer writes or reads a versions.source database column.
--
-- Fresh databases created from data/start/siteplugins.sql already omit the
-- column. Existing installations should run this file once before deploying
-- Brightfox versions that use the file-based source storage.

ALTER TABLE versions DROP COLUMN source;
