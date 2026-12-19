-- The name an account is shown by, and whether it has a sign-in of its own
-- (shared/family.ts), for a
-- database made before them. schema.sql already has these for a new one.
--
-- Run each with --command, then read the columns back:
--   SELECT name FROM pragma_table_info('users');
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN has_sign_in INTEGER NOT NULL DEFAULT 1;
