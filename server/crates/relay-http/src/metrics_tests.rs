//! Unit tests of the metrics' text: every family, labelled as Prometheus reads it.

use super::{Endpoint, Metrics};

#[test]
fn every_family_is_written_with_its_type_and_labels() {
    let metrics = Metrics::default();
    metrics.connected(Endpoint::Link);
    metrics.connected(Endpoint::Connect);
    metrics.disconnected();
    metrics.refused("proof");
    metrics.refused("proof");
    metrics.carried(10);
    metrics.stream(true);
    metrics.replaced();
    let text = metrics.render(2, 3);
    for line in [
        "# TYPE relay_connections_total counter",
        "relay_connections_total{endpoint=\"link\"} 1",
        "relay_connections_total{endpoint=\"connect\"} 1",
        "relay_connections_open 1",
        "relay_refusals_total{reason=\"proof\"} 2",
        "relay_bytes_total 10",
        "relay_streams_total 1",
        "relay_streams_open 1",
        "relay_replacements_total 1",
        "relay_machines 2",
        "relay_computers_held 3",
    ] {
        assert!(text.lines().any(|l| l == line), "{line} in\n{text}");
    }
}
