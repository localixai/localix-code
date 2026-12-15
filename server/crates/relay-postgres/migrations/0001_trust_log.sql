SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The relay's trust logs (docs/RELAY.md, "Trust log") in Localix Code's database: each account's
-- entries in order, as the device that signed one wrote it, with the SHA-256 of its bytes, so the
-- next entry's `prev` is compared without reading the entry. An entry is written at `seq` only
-- when the log ends at `seq - 1` with the hash it names, in one statement; the primary key holds
-- one entry per place, so of two writers racing for a place one is written. The relay checks every
-- entry by the log's rules before it writes; nothing here judges one.
CREATE SCHEMA relay;

CREATE TABLE relay.trust_entries (
  account text NOT NULL,
  seq bigint NOT NULL,
  entry bytea NOT NULL,
  hash bytea NOT NULL,
  CONSTRAINT trust_entries_pkey PRIMARY KEY (account, seq),
  CONSTRAINT trust_entries_seq_check CHECK (seq BETWEEN 1 AND 4096),
  CONSTRAINT trust_entries_entry_check CHECK (octet_length(entry) BETWEEN 1 AND 1024),
  CONSTRAINT trust_entries_hash_check CHECK (octet_length(hash) = 32)
);

-- The runtime role (`code_app`, made with the database, AGENTS.md "Migrations") reads and writes
-- the rows and nothing else, reads which migrations were applied (the check at start), and
-- connects by a grant of its own, not through PUBLIC: an operator may make the database with
-- CONNECT taken from PUBLIC. The owner keeps CONNECT as the database's owner.
GRANT USAGE ON SCHEMA relay TO code_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE relay.trust_entries TO code_app;
GRANT SELECT ON public._sqlx_migrations TO code_app;
DO $$
BEGIN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO code_app', current_database());
END
$$;
