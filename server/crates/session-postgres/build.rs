//! Rebuilds the crate when a migration file is added, changed or removed: `sqlx::migrate!` reads
//! the directory at compile time, and cargo would not otherwise notice a new file
//! (AGENTS.md, "Migrations").

fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
