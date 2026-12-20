//! Machines holding their links, as many as asked: each kept by a task that dials, waits to be
//! placed, serves its link, and dials again when the link ends or the rig says to (a reconnect
//! storm). Every placing is told with how long it took; every failed dial is told too.

use crate::clock::mark;
use crate::machine::{Machine, Rig, link, serve};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Semaphore, mpsc, watch};

/// What a machine's task tells: placed after this long, or why a dial failed.
pub(crate) type Placed = Result<Duration, String>;

/// The fleet: the rig's word to drop and dial again, and what the tasks tell.
pub(crate) struct Fleet {
    again: watch::Sender<u64>,
    told: mpsc::Receiver<Placed>,
}

/// Starts a task for each of `machines`, at most `concurrency` dialling at once.
pub(crate) fn start(rig: &Arc<Rig>, machines: &[Arc<Machine>], concurrency: usize) -> Fleet {
    let (again, generation) = watch::channel(0);
    let (tell, told) = mpsc::channel(machines.len().max(1) * 2);
    let gate = Arc::new(Semaphore::new(concurrency.max(1)));
    for machine in machines {
        let (rig, machine) = (Arc::clone(rig), Arc::clone(machine));
        let (gate, generation, tell) = (Arc::clone(&gate), generation.clone(), tell.clone());
        tokio::spawn(keep(rig, machine, gate, generation, tell));
    }
    Fleet { again, told }
}

async fn keep(
    rig: Arc<Rig>,
    machine: Arc<Machine>,
    gate: Arc<Semaphore>,
    mut generation: watch::Receiver<u64>,
    tell: mpsc::Sender<Placed>,
) {
    loop {
        let (dialled, started) = {
            let Ok(_permit) = gate.acquire().await else {
                return;
            };
            let started = mark();
            (link(&rig, &machine).await, started)
        };
        let ws = match dialled {
            Ok(ws) => ws,
            Err(why) => {
                if tell.send(Err(why.to_string())).await.is_err() {
                    return;
                }
                continue;
            }
        };
        if tell.send(Ok(started.elapsed())).await.is_err() {
            return;
        }
        generation.borrow_and_update();
        serve(
            Arc::clone(&rig),
            Arc::clone(&machine),
            ws,
            generation.clone(),
        )
        .await;
    }
}

impl Fleet {
    /// Waits until `n` placings were told: their times, and the dials that failed meanwhile
    /// with the first one's reason.
    pub(crate) async fn placed(&mut self, n: usize) -> (Vec<Duration>, Failures) {
        let (mut times, mut failed) = (Vec::with_capacity(n), Failures::default());
        while times.len() < n {
            match self.told.recv().await {
                Some(Ok(took)) => times.push(took),
                Some(Err(why)) => failed.add(why),
                None => break,
            }
        }
        (times, failed)
    }

    /// Drops every link at once; each machine dials again.
    pub(crate) fn drop_all(&self) {
        self.again.send_modify(|g| *g += 1);
    }
}

/// Dials that failed: how many, and why the first did.
#[derive(Default)]
pub(crate) struct Failures {
    count: usize,
    first: Option<String>,
}

impl Failures {
    fn add(&mut self, why: String) {
        self.count += 1;
        self.first.get_or_insert(why);
    }
}

impl std::fmt::Display for Failures {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.first {
            Some(first) => write!(f, "{} dials failed, the first: {first}", self.count),
            None => f.write_str("no dial failed"),
        }
    }
}
