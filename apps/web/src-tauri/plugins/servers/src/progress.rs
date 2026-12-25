//! Where an install stands: each step waiting, running (with how much of it is done when that is
//! known, and a few words of what it does now), done, or failed with why; and the share of the
//! whole, each step weighed by about how long it takes. The runner moves it; the page draws it.

use serde::Serialize;

use super::plan::Step;

/// One step's state.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum StepState {
    /// Not started.
    Waiting,
    /// Under way: `done` is its share from 0 to 1 when real (bytes or files), absent when not.
    Running {
        /// How much of it is done, when known.
        #[serde(skip_serializing_if = "Option::is_none")]
        done: Option<f64>,
        /// What it does now, in a few words.
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
    /// Finished.
    Done,
    /// Stopped by a failure.
    Failed {
        /// Why, in the words of what failed.
        why: String,
    },
}

/// One step and where it stands, as the page reads it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StepView {
    /// Which step.
    #[serde(flatten)]
    pub step: Step,
    /// What a person reads.
    pub label: String,
    /// Where it stands.
    #[serde(flatten)]
    pub state: StepState,
}

/// An install's steps, in order.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Job {
    /// Each step and its state.
    pub steps: Vec<StepView>,
    /// The share of the whole done, from 0 to 1.
    pub share: f64,
}

impl Job {
    /// Every step of `plan`, waiting.
    pub fn new(plan: &[Step]) -> Self {
        let steps = plan
            .iter()
            .map(|&step| StepView {
                step,
                label: step.label().to_owned(),
                state: StepState::Waiting,
            })
            .collect();
        Self { steps, share: 0.0 }
    }

    /// Sets a step's state and the share again. A step not in the plan changes nothing.
    pub fn set(&mut self, step: Step, state: StepState) {
        if let Some(view) = self.steps.iter_mut().find(|view| view.step == step) {
            view.state = state;
        }
        self.share = share(&self.steps);
    }
}

/// How much of a step is done: all of a done one, its known share of a running one, else none.
fn part(state: &StepState) -> f64 {
    match state {
        StepState::Done => 1.0,
        StepState::Running { done, .. } => done.unwrap_or(0.0).clamp(0.0, 1.0),
        StepState::Waiting | StepState::Failed { .. } => 0.0,
    }
}

/// The share of the whole done: each step's part by its weight.
pub fn share(steps: &[StepView]) -> f64 {
    let total: u32 = steps.iter().map(|view| view.step.weight()).sum();
    if total == 0 {
        return 0.0;
    }
    let done: f64 = steps
        .iter()
        .map(|view| f64::from(view.step.weight()) * part(&view.state))
        .sum();
    (done / f64::from(total)).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::WHOLE;

    fn running(done: f64) -> StepState {
        StepState::Running {
            done: Some(done),
            detail: None,
        }
    }

    #[test]
    fn a_new_job_waits_at_nothing_done() {
        let job = Job::new(&WHOLE);
        assert!(job.steps.iter().all(|v| v.state == StepState::Waiting));
        assert!(job.share.abs() < f64::EPSILON);
    }

    #[test]
    fn the_share_weighs_each_step_by_how_long_it_takes() {
        let system = f64::from(Step::System.weight());
        let localixd = f64::from(Step::Localixd.weight());
        let mut job = Job::new(&[Step::System, Step::Localixd]);
        job.set(Step::System, StepState::Done);
        assert!((job.share - system / (system + localixd)).abs() < 1e-9);
        job.set(Step::Localixd, running(0.5));
        assert!((job.share - (system + localixd / 2.0) / (system + localixd)).abs() < 1e-9);
        job.set(Step::Localixd, StepState::Done);
        assert!((job.share - 1.0).abs() < 1e-9);
    }

    #[test]
    fn a_running_step_with_no_known_share_and_a_wild_one_count_sanely() {
        let mut job = Job::new(&[Step::Setup]);
        job.set(
            Step::Setup,
            StepState::Running {
                done: None,
                detail: Some("token".into()),
            },
        );
        assert!(job.share.abs() < f64::EPSILON);
        job.set(Step::Setup, running(7.0));
        assert!((job.share - 1.0).abs() < 1e-9);
    }

    #[test]
    fn a_failure_stays_on_its_step_and_counts_nothing() {
        let mut job = Job::new(&[Step::Setup, Step::Start]);
        let failed = StepState::Failed {
            why: "no space".into(),
        };
        job.set(Step::Setup, failed.clone());
        assert_eq!(job.steps[0].state, failed);
        assert_eq!(job.steps[1].state, StepState::Waiting);
        assert!(job.share.abs() < f64::EPSILON);
    }

    #[test]
    fn a_step_outside_the_plan_changes_nothing() {
        let mut job = Job::new(&[Step::Start]);
        job.set(Step::System, StepState::Done);
        assert_eq!(job.steps.len(), 1);
        assert!(job.share.abs() < f64::EPSILON);
    }

    #[test]
    fn a_step_view_reads_flat_for_the_page() {
        let mut job = Job::new(&[Step::Cli]);
        job.set(Step::Cli, running(0.25));
        let json = serde_json::to_value(&job.steps).unwrap_or_default();
        assert_eq!(
            json,
            serde_json::json!([{
                "step": "cli", "label": "Localix CLI",
                "state": "running", "done": 0.25
            }])
        );
    }
}
