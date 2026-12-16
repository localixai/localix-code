SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The session service's flows and sessions (docs/SESSION.md, "What the service keeps") in Localix
-- Code's database, in a schema of its own, apart from the relay's. A flow and a session are found
-- by the SHA-256 of their cookie and never by the cookie; a session's refresh token is sealed
-- (AES-256-GCM, its id as associated data) and never kept readable. Times are epoch seconds the
-- service's clock gives. The schema itself and the table of applied migrations
-- (`session._sqlx_migrations`) are made by the runner before this file.
CREATE TABLE session.flows (
  digest bytea NOT NULL,
  state text NOT NULL,
  nonce text NOT NULL,
  verifier text NOT NULL,
  back text NOT NULL,
  quiet boolean NOT NULL,
  began bigint NOT NULL,
  CONSTRAINT flows_pkey PRIMARY KEY (digest),
  CONSTRAINT flows_digest_check CHECK (octet_length(digest) = 32),
  CONSTRAINT flows_back_check CHECK (octet_length(back) BETWEEN 1 AND 2048)
);

CREATE INDEX flows_began_idx ON session.flows (began);

CREATE TABLE session.sessions (
  id text NOT NULL,
  digest bytea NOT NULL,
  issuer text NOT NULL,
  sub text NOT NULL,
  sid text NOT NULL,
  sealed bytea NOT NULL,
  name text,
  email text,
  login text,
  picture text,
  began bigint NOT NULL,
  used bigint NOT NULL,
  profiled bigint NOT NULL,
  CONSTRAINT sessions_pkey PRIMARY KEY (id),
  CONSTRAINT sessions_digest_key UNIQUE (digest),
  CONSTRAINT sessions_digest_check CHECK (octet_length(digest) = 32),
  CONSTRAINT sessions_id_check CHECK (id ~ '^[0-9a-f]{32}$')
);

CREATE INDEX sessions_sid_idx ON session.sessions (issuer, sid);
CREATE INDEX sessions_sub_idx ON session.sessions (issuer, sub);
CREATE INDEX sessions_used_idx ON session.sessions (used);
CREATE INDEX sessions_began_idx ON session.sessions (began);

-- The runtime role (`code_session`, made with the database, AGENTS.md "Migrations") reads and
-- writes these rows and nothing else, reads which migrations were applied (the check at start), and
-- connects by a grant of its own, not through PUBLIC.
GRANT USAGE ON SCHEMA session TO code_session;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE session.flows TO code_session;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE session.sessions TO code_session;
GRANT SELECT ON session._sqlx_migrations TO code_session;
DO $$
BEGIN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO code_session', current_database());
END
$$;
