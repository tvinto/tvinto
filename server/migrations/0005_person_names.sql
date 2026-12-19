-- The name an account is shown by, and whether it has a sign-in of its own
-- (shared/family.ts).
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN has_sign_in INTEGER NOT NULL DEFAULT 1;
