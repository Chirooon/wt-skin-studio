fn main() {
    println!("cargo:rerun-if-changed=icons/tarmac.ico");
    println!("cargo:rerun-if-changed=icons/tarmac.png");
    println!("cargo:rerun-if-changed=installer");
    tauri_build::build();
}
