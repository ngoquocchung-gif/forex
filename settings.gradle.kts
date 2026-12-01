pluginManagement {
    repositories {
        google()
        // Google's mirror of Maven Central – used first because Maven Central sometimes rate-limits CI machines
        maven("https://maven-central.storage-download.googleapis.com/maven2/")
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        // Google's mirror of Maven Central – used first because Maven Central sometimes rate-limits CI machines
        maven("https://maven-central.storage-download.googleapis.com/maven2/")
        mavenCentral()
    }
}
rootProject.name = "TradeScope"
include(":app")
