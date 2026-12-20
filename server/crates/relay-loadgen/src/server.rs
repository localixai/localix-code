//! The server under load: the built `code-server` on a free loopback port, on the memory store,
//! trusting the rig's issuer, with the relay's byte budget and connection cap lifted so the rig
//! measures the process and not its limits. Its memory and CPU time are read from the system by
//! a probe started beside it, before the rig opens its sockets: a process spawned later, with
//! thousands of sockets open, fails on some systems.

use crate::issuer::{Issuer, PAGES};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use std::net::SocketAddr;
use std::path::Path;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

/// A shell that answers each line (the server's pid) with `ps`'s resident KiB and CPU time.
struct Probe {
    _shell: Child,
    ask: ChildStdin,
    answers: Lines<BufReader<ChildStdout>>,
}

/// What the rig needs of a running server.
pub(crate) struct Server {
    child: Child,
    probe: Mutex<Probe>,
    /// Its public address.
    pub(crate) at: SocketAddr,
    /// The relay's address: the tokens' `aud` and the proofs' binding.
    pub(crate) relay: String,
    /// The origin its pages are served from.
    pub(crate) origin: String,
}

type Failed = Box<dyn std::error::Error + Send + Sync>;

/// A free loopback port.
async fn free_port() -> std::io::Result<u16> {
    let probe = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?;
    Ok(probe.local_addr()?.port())
}

fn config(issuer: &str, port: u16, metrics: u16) -> String {
    let origin = format!("http://127.0.0.1:{port}");
    format!(
        "issuer = \"{issuer}\"\nbind = \"127.0.0.1:{port}\"\nmetrics_bind = \"127.0.0.1:{metrics}\"\n\n\
         [relay]\nurl = \"{origin}/relay\"\nclients = [\"localixd\"]\n\n\
         [[relay.pages]]\nclient = \"{PAGES}\"\norigins = [\"{origin}\"]\n\n\
         [session]\nclient = \"{PAGES}\"\norigin = \"{origin}\"\npath = \"/auth\"\n\n\
         [store]\nkind = \"memory\"\n\n\
         [limits]\nconnections = 1000000\nbytes_per_second = 1099511627776\n\
         burst_bytes = 1099511627776\n"
    )
}

impl Server {
    /// Starts `binary` trusting `issuer`, its configuration in `dir`; resolves once it listens.
    pub(crate) async fn start(binary: &Path, dir: &Path, issuer: &Issuer) -> Result<Self, Failed> {
        let probe = Mutex::new(probe()?);
        let (port, metrics) = (free_port().await?, free_port().await?);
        let file = dir.join("code-server.toml");
        tokio::fs::write(&file, config(&issuer.url, port, metrics)).await?;
        let mut child = Command::new(binary)
            .arg("--config")
            .arg(&file)
            .env("SESSION_SERVER_CLIENT_SECRET", "load-rig")
            .env("SESSION_SERVER_SEAL_KEY", URL_SAFE_NO_PAD.encode([7u8; 32]))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        let stderr = child
            .stderr
            .take()
            .ok_or("the server's stderr was not piped")?;
        let mut lines = BufReader::new(stderr).lines();
        while let Some(line) = lines.next_line().await? {
            if line.contains("code-server listening") {
                // The rest of its log is read and dropped, so a full pipe never stops it.
                tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
                let origin = format!("http://127.0.0.1:{port}");
                return Ok(Self {
                    child,
                    probe,
                    at: SocketAddr::from(([127, 0, 0, 1], port)),
                    relay: format!("{origin}/relay"),
                    origin,
                });
            }
        }
        Err(format!(
            "code-server ended before it listened ({:?})",
            child.wait().await?
        )
        .into())
    }

    /// Its resident memory in KiB and the CPU seconds it has used.
    async fn sample(&self) -> Result<(u64, f64), Failed> {
        let pid = self.child.id().ok_or("the server has ended")?;
        let mut probe = self.probe.lock().await;
        probe.ask.write_all(format!("{pid}\n").as_bytes()).await?;
        let line = probe.answers.next_line().await?.ok_or("the probe ended")?;
        let mut fields = line.split_whitespace();
        let rss = fields.next().ok_or("no rss")?.parse()?;
        // `[[dd-]hh:]mm:ss.ss`: each field before the seconds is worth sixty of the next.
        let mut secs = 0.0;
        for part in fields.next().ok_or("no time")?.split(':') {
            secs = secs * 60.0 + part.parse::<f64>()?;
        }
        Ok((rss, secs))
    }

    /// Its resident memory in KiB.
    pub(crate) async fn rss_kib(&self) -> Result<u64, Failed> {
        Ok(self.sample().await?.0)
    }

    /// The CPU time it has used, in seconds.
    pub(crate) async fn cpu_secs(&self) -> Result<f64, Failed> {
        Ok(self.sample().await?.1)
    }
}

/// Starts the probe.
fn probe() -> Result<Probe, Failed> {
    let mut shell = Command::new("/bin/sh")
        .args([
            "-c",
            "while read pid; do ps -o rss=,time= -p \"$pid\"; done",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    let ask = shell
        .stdin
        .take()
        .ok_or("the probe's stdin was not piped")?;
    let out = shell
        .stdout
        .take()
        .ok_or("the probe's stdout was not piped")?;
    Ok(Probe {
        _shell: shell,
        ask,
        answers: BufReader::new(out).lines(),
    })
}
