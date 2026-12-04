//! One engine on one workload, as the bench's `engine` is, for the engines built apart from
//! localix-code's core (rio-vt).

fn main() -> std::process::ExitCode {
    localix_code_bench::child::serve()
}
