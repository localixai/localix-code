SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE session.sessions
  VALIDATE CONSTRAINT sessions_grant_digest_check;
