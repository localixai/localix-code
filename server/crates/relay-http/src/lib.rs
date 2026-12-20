//! The relay's interface (docs/RELAY.md): `GET /v1/machines`, `GET`/`POST /v1/log`, the account's
//! computers (`GET /v1/computers`, `DELETE /v1/computers/<device>`, `PUT`/`DELETE
//! /v1/machines/self`) and a page's
//! `POST /v1/ticket` over plain HTTP, a page's origin let through only when served, and the
//! WebSocket endpoints `GET /v1/link`, `/v1/stream/spare`, `/v1/stream/<id>`,
//! `/v1/connect/<device>` and a page's `/v1/enroll`,
//! each admitted (subprotocol, bearer token, then the device's proof) and served by a task of its
//! own that lives as long as its socket. Every wait is a deadline the rules name, armed as one
//! timer (`timeout_at`); nothing runs on a period (LS-EVT-1). The metrics are served apart.

mod admit;
mod bearer;
mod computers;
mod enroll;
mod enroll_tell;
mod fate;
mod guest;
mod held;
mod link;
mod link_io;
mod locks;
mod log;
mod log_settle;
mod metrics;
mod ops;
mod origin;
mod page_enroll;
mod proxy;
mod pump;
mod pump_flow;
mod pump_io;
mod relay;
mod renew;
mod routes;
mod serve;
mod socket;
mod spare;
mod stream;
mod ticket;
mod trail;
mod trust;
mod upgrade;
mod watches;

pub use guest::Peer;
pub use ops::{ComputersList, Refused};
pub use proxy::TrustedProxies;
pub use relay::{Phase, Relay, RelayPorts, Settings, WatchSettings};
pub use serve::{connection, connection_with_permit};
