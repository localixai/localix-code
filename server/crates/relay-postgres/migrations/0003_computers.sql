SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The account's computers (docs/RELAY.md, "Computers"): a row per machine that outlives its link,
-- written from its hello when the link opens and given its `seen` when the link ends, both as
-- epoch seconds of the relay's wall clock. `admission` is how the machine admits its clients,
-- `platform` what it runs on (null when it did not say), `remote` whether its remote access is
-- on as it last said, and `grant_id` the grant (`gid`) of the token its link opened with, by
-- which a bearer with no proof is known as the machine. Past the account's most rows, the rows
-- that were away longest are deleted in the transaction that writes a new one; nothing sweeps.
CREATE TABLE relay.computers (
  account text NOT NULL,
  device text NOT NULL,
  name text NOT NULL,
  hostname text NOT NULL,
  version text NOT NULL,
  platform text,
  admission text NOT NULL,
  remote boolean NOT NULL,
  seen bigint NOT NULL,
  grant_id text,
  CONSTRAINT computers_pkey PRIMARY KEY (account, device),
  CONSTRAINT computers_device_check CHECK (device ~ '^[0-9a-f]{32}$'),
  CONSTRAINT computers_name_check CHECK (char_length(name) BETWEEN 1 AND 255),
  CONSTRAINT computers_hostname_check CHECK (char_length(hostname) BETWEEN 1 AND 255),
  CONSTRAINT computers_version_check CHECK (char_length(version) BETWEEN 1 AND 64),
  CONSTRAINT computers_platform_check CHECK (platform IN ('macos', 'linux', 'windows', 'android')),
  CONSTRAINT computers_admission_check CHECK (admission IN ('log', 'account')),
  CONSTRAINT computers_seen_check CHECK (seen >= 0)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE relay.computers TO code_app;
