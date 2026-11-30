//! One engine on one workload, as the bench's `engine` is, for the engines built apart from
//! llxcode's core (rio-vt).

fn main() -> std::process::ExitCode {
    llxcode_bench::child::serve()
}
