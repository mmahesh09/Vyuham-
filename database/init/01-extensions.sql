-- Extensions the schema plans on (docs/plans/database.md). pgvector ships in the compose image
-- (pgvector/pgvector:pg16) and on Neon. No migration needs it yet, so dbctl only warns where it's missing.
CREATE EXTENSION IF NOT EXISTS vector;
