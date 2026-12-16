SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The enrollments the relay keeps (docs/RELAY.md, "Enrollment"): each request by its id, unique
-- across accounts, with the account, the new device, the `req` as the relay passes it, its stage,
-- the device that accepted and its `acc`, the new device's `rev`, its deadlines and when it may be
-- forgotten as epoch seconds of the relay's wall clock, the trusted devices that declined it, how
-- it ended, and the revision every write compares. Beside them, each account's bounds: the new
-- requests of the window and their devices, the refusals of the window, the end of a block.
CREATE TABLE relay.enrollments (
  rid bytea NOT NULL,
  account text NOT NULL,
  requester text NOT NULL,
  request text NOT NULL,
  stage text NOT NULL,
  accepter text,
  accepted text,
  revealed text,
  expires bigint NOT NULL,
  reveal_by bigint,
  declined text[] NOT NULL,
  ending text,
  done_seq bigint,
  kept_until bigint NOT NULL,
  revision bigint NOT NULL,
  CONSTRAINT enrollments_pkey PRIMARY KEY (rid),
  CONSTRAINT enrollments_rid_check CHECK (octet_length(rid) = 16),
  CONSTRAINT enrollments_requester_check CHECK (requester ~ '^[0-9a-f]{32}$'),
  CONSTRAINT enrollments_stage_check CHECK (stage IN ('waiting', 'accepted', 'revealed')),
  CONSTRAINT enrollments_request_check CHECK (octet_length(request) BETWEEN 1 AND 4096),
  CONSTRAINT enrollments_revision_check CHECK (revision >= 1)
);

CREATE INDEX enrollments_account_idx ON relay.enrollments (account);

CREATE TABLE relay.enroll_bounds (
  account text NOT NULL,
  asked_at bigint[] NOT NULL,
  asked_by text[] NOT NULL,
  refused_at bigint[] NOT NULL,
  blocked_until bigint,
  revision bigint NOT NULL,
  CONSTRAINT enroll_bounds_pkey PRIMARY KEY (account),
  CONSTRAINT enroll_bounds_asked_check CHECK (cardinality(asked_at) = cardinality(asked_by)),
  CONSTRAINT enroll_bounds_revision_check CHECK (revision >= 1)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE relay.enrollments TO code_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE relay.enroll_bounds TO code_app;
