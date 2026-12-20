SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- A session's refresh lease, fenced by (lease_owner, lease_until, lease_epoch) so a refresh whose
-- lease ran out writes nothing; the session's grant digest, so sign-out and back-channel logout
-- close only the WebSockets of that session's grant; and the back-channel's seen `jti`s, which
-- outlive a restart. All timestamps are epoch seconds from the application clock; no database
-- clock is used.
ALTER TABLE session.sessions
  ADD COLUMN lease_owner text,
  ADD COLUMN lease_until bigint,
  ADD COLUMN lease_epoch bigint NOT NULL DEFAULT 0,
  ADD COLUMN grant_digest bytea;

ALTER TABLE session.sessions
  ADD CONSTRAINT sessions_grant_digest_check
    CHECK (grant_digest IS NULL OR octet_length(grant_digest) = 32) NOT VALID;

CREATE TABLE session.logout_jtis (
  issuer text NOT NULL,
  jti text NOT NULL,
  seen_until bigint NOT NULL,
  CONSTRAINT logout_jtis_pkey PRIMARY KEY (issuer, jti)
);

CREATE INDEX logout_jtis_seen_until_idx ON session.logout_jtis (seen_until);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE session.logout_jtis TO code_session;
