fn main() {
    tauri_build::build();
    let sdk =
        std::env::var("FILAMENT_SDK").expect("Set FILAMENT_SDK to the target Filament 1.53.4 SDK");
    println!("cargo:rerun-if-env-changed=FILAMENT_SDK");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap();
    let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let mut build = cc::Build::new();
    build.cpp(true).std(if os == "windows" { "c++20" } else { "c++17" });
    let (source, libs) = match (os.as_str(), arch.as_str()) {
        ("macos", "aarch64") => {
            build.flag("-fobjc-arc");
            ("src/viewport.mm", "arm64")
        }
        ("windows", "x86_64") => ("src/window_win.cpp", "x86_64/md"),
        _ => panic!("This probe targets macOS arm64 or Windows x64"),
    };
    if build.get_compiler().is_like_msvc() {
        build
            .include(format!("{sdk}/include"))
            .static_crt(false)
            .debug(false)
            .define("_ITERATOR_DEBUG_LEVEL", "0");
    } else {
        build.flag("-isystem").flag(format!("{sdk}/include"));
    }
    println!("cargo:rerun-if-changed=src/mug.h");
    println!("cargo:rerun-if-changed={source}");
    build.file(source).compile("viewport");
    println!("cargo:rustc-link-search=native={sdk}/lib/{libs}");
    for lib in [
        "gltfio_core",
        "uberarchive",
        "uberzlib",
        "dracodec",
        "meshoptimizer",
        "geometry",
        "mikktspace",
        "filament",
        "ibl",
        "backend",
        "filabridge",
        "filaflat",
        "utils",
        "bluegl",
        "bluevk",
        "vkshaders",
        "smol-v",
        "zstd",
    ] {
        println!("cargo:rustc-link-lib=static={lib}");
    }
    if os == "macos" {
        for name in ["Cocoa", "Metal", "QuartzCore", "CoreVideo", "OpenGL"] {
            println!("cargo:rustc-link-lib=framework={name}");
        }
    } else {
        for name in ["opengl32", "gdi32", "user32", "shlwapi"] {
            println!("cargo:rustc-link-lib={name}");
        }
    }
}
