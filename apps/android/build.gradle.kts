// AGP 8.7.3 ↔ Gradle 8.9 ↔ JDK 17 (all pinned; the wrapper and the Docker
// build image are the only toolchain — nothing is installed on the host).
plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
