#[test]
fn release_build_uses_windows_gui_subsystem() {
    let main_rs = include_str!("../src/main.rs");

    assert!(
        main_rs.contains("windows_subsystem = \"windows\""),
        "release Windows builds must use the GUI subsystem so no cmd window opens"
    );
}
