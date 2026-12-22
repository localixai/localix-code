//! What a server is offered, the steps that bring it in, when, and how often the app looks.

use super::*;
use crate::local::held::Refused;
use crate::local::pins::BUILTIN;
use crate::update::manifest::Revision;

fn held_builtin() -> Held {
    let mut held = Held::default();
    held.take_pins(&BUILTIN);
    held.agents.insert(Agent::Claude, "2.1.0".to_owned());
    held
}

fn manifest() -> Result<Manifest, String> {
    serde_json::from_str(localix_code_update::testing::SAMPLE).map_err(|e| e.to_string())
}

fn pins_with_localixd(version: &'static str) -> Pins {
    let mut pins = BUILTIN;
    pins.localixd.version = version.into();
    pins
}

#[test]
fn a_server_at_the_pins_is_offered_nothing() {
    let offer = offer(&held_builtin(), &BUILTIN, None, &BTreeSet::new());
    assert_eq!(offer, Offer::default());
}

#[test]
fn a_newer_localixd_and_agent_are_offered_and_a_raised_min_is_urgent() -> Result<(), String> {
    let mut manifest = manifest()?;
    manifest.agents.insert(
        "claude".to_owned(),
        Revision {
            version: "2.1.30".to_owned(),
            min: None,
        },
    );
    let agents = BTreeSet::from([Agent::Claude, Agent::Codex]);
    // A server still on 0.7.0, below the sample's min, whatever the app's own pin is.
    let mut held = held_builtin();
    held.localixd = Some("0.7.0".to_owned());
    let offer = offer(
        &held,
        &pins_with_localixd("0.8.0"),
        Some(&manifest),
        &agents,
    );
    let layers: Vec<(Layer, &str, bool)> = offer
        .layers
        .iter()
        .map(|a| (a.layer, a.to.as_str(), a.urgent))
        .collect();
    assert_eq!(
        layers,
        vec![
            (Layer::Localixd, "0.8.0", true),
            (Layer::Agent(Agent::Claude), "2.1.30", false)
        ],
        "the sample's localixd min is 0.8.0, above the server's 0.7.0; codex is not installed"
    );
    assert!(offer.urgent);
    Ok(())
}

/// The page reads `layer` as a word and `agent` only beside an agent's (`wire.ts`).
#[test]
fn an_offer_reads_flat_for_the_page() -> Result<(), String> {
    let mut manifest = manifest()?;
    let release = Revision {
        version: "2.1.30".to_owned(),
        min: None,
    };
    manifest.agents.insert("claude".to_owned(), release);
    let agents = BTreeSet::from([Agent::Claude]);
    let offer = offer(
        &held_builtin(),
        &pins_with_localixd("99.0.0"),
        Some(&manifest),
        &agents,
    );
    let json = serde_json::to_value(offer).map_err(|error| error.to_string())?;
    assert_eq!(
        json,
        serde_json::json!({
            "layers": [
                { "layer": "localixd", "from": &*BUILTIN.localixd.version, "to": "99.0.0",
                  "urgent": false, "refused": false },
                { "layer": "agent", "agent": "claude", "from": "2.1.0", "to": "2.1.30",
                  "urgent": false, "refused": false }
            ],
            "urgent": false
        })
    );
    Ok(())
}

#[test]
fn a_raised_system_revision_offers_the_packages() {
    let mut pins = BUILTIN;
    pins.system = "3".into();
    let offer = offer(&held_builtin(), &pins, None, &BTreeSet::new());
    assert_eq!(offer.layers.len(), 1);
    assert_eq!(
        (offer.layers[0].layer, offer.urgent),
        (Layer::System, false)
    );
}

#[test]
fn a_localixd_taken_back_is_left_by_the_updater_but_a_tap_tries_it() {
    let mut held = held_builtin();
    held.refused = Some(Refused {
        version: "99.0.0".to_owned(),
        why: "no".to_owned(),
    });
    let offer = offer(&held, &pins_with_localixd("99.0.0"), None, &BTreeSet::new());
    assert!(offer.layers[0].refused);
    assert!(steps(&offer, Choice::All, false, true).is_empty());
    assert_eq!(
        steps(&offer, Choice::All, true, true),
        vec![Step::UpdateLocalixd, Step::Start]
    );
}

#[test]
fn steps_take_the_system_then_agents_then_localixd_and_start_last() -> Result<(), String> {
    let mut pins = pins_with_localixd("99.0.0");
    pins.system = "3".into();
    pins.node.version = "26.15.0".into();
    let mut held = held_builtin();
    held.agents.insert(Agent::Llx, "0.1.0".to_owned());
    let mut manifest = manifest()?;
    manifest.agents.insert(
        "llx".to_owned(),
        Revision {
            version: "0.2.0".to_owned(),
            min: None,
        },
    );
    let agents = BTreeSet::from([Agent::Llx]);
    let offer = offer(&held, &pins, Some(&manifest), &agents);
    assert_eq!(
        steps(&offer, Choice::All, false, true),
        vec![
            Step::UpdateSystem,
            Step::UpdateNode,
            Step::UpdateAgent(Agent::Llx),
            Step::UpdateLocalixd,
            Step::Start
        ]
    );
    assert_eq!(
        steps(&offer, Choice::System, true, false),
        vec![Step::UpdateSystem, Step::UpdateNode]
    );
    assert_eq!(
        steps(&offer, Choice::Localixd, true, false),
        vec![Step::UpdateLocalixd]
    );
    Ok(())
}

#[test]
fn a_tap_on_an_agent_with_no_known_version_brings_its_newest() {
    let offer = Offer::default();
    assert_eq!(
        steps(&offer, Choice::Agent(Agent::Codex), true, false),
        vec![Step::UpdateAgent(Agent::Codex)]
    );
    assert!(steps(&offer, Choice::Agent(Agent::Codex), false, true).is_empty());
    assert!(
        steps(&offer, Choice::All, true, true).is_empty(),
        "nothing to do starts nothing"
    );
}

#[test]
fn the_page_names_a_choice_by_its_word() {
    assert_eq!(Choice::of("all"), Some(Choice::All));
    assert_eq!(Choice::of("system"), Some(Choice::System));
    assert_eq!(Choice::of("localixd"), Some(Choice::Localixd));
    assert_eq!(Choice::of("codex"), Some(Choice::Agent(Agent::Codex)));
    assert_eq!(Choice::of("everything"), None);
}

#[test]
fn updates_wait_for_an_idle_server_on_their_own_and_go_now_on_a_tap() {
    use Activity::{Busy, Idle, Running};
    assert_eq!(when(true, false, Running, true), When::AtIdle);
    assert_eq!(when(true, false, Idle, true), When::AtStart);
    assert_eq!(
        when(false, false, Running, true),
        When::Not,
        "automatic off waits for a tap"
    );
    assert_eq!(
        when(false, true, Running, true),
        When::Now { restart: true }
    );
    assert_eq!(when(true, true, Idle, true), When::Now { restart: false });
    assert_eq!(
        when(true, true, Busy, true),
        When::Not,
        "never during an install"
    );
    assert_eq!(
        when(true, true, Running, false),
        When::Not,
        "nothing to bring in"
    );
}
