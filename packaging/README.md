# Packaging (deferred to 3.1.1)

Distribution packaging is parked for release **3.1.1**, not 3.1.0.

CI already builds installable artifacts for all desktop targets:

- Windows: NSIS `.exe`
- macOS: universal `.dmg`
- Linux: `.deb`, `.rpm`, AppImage

Packaging no longer gates a feature release.

## Planned 3.1.1 channels

- Flathub — Flatpak manifest and AppStream metainfo
- winget — Windows package manifest
- AUR — `vertea-bin` PKGBUILD

Nothing in this directory is validated yet. Do not assume manifests or packaging files exist here until 3.1.1 work lands.
