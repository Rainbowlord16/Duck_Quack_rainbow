-- Prevent a Creator admin session from being replayed across frontend origins.
ALTER TABLE admin_sessions ADD COLUMN origin TEXT NOT NULL DEFAULT 'https://rainbowlord16.github.io';
