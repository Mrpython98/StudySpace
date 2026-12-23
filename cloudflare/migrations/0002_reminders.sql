CREATE TABLE IF NOT EXISTS reminder_claims (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim TEXT NOT NULL,
  PRIMARY KEY (user_id, claim)
);
