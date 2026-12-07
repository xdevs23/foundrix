# Agent Guide

Conventions and gotchas for working in this repository. Read the linked docs
before making related changes.

## Supporting multiple NixOS releases

Foundrix supports three releases: NixOS 26.05, NixOS 26.11, and
nixos-unstable. Do not keep or add compatibility checks for any other release.
Guard options, defaults, or library functions introduced or changed in NixOS
26.11 with `lib.versionAtLeast lib.version "26.10"` so modules still evaluate
on NixOS 26.05. Guard changes that only exist on nixos-unstable with
`lib.versionAtLeast lib.version "27.04"` so NixOS 26.05 and NixOS 26.11 keep
evaluating. When selecting from another package set (such as `pkgsUnstable`),
check that package set's `lib.version`. Set legacy values explicitly to silence
state-version-gated warnings without altering behavior.

## Other references

- [docs/traits.md](docs/traits.md) — cross-module capability announcements
- [docs/var-luks.md](docs/var-luks.md) — encrypted /var (LUKS2) with automatic migration
- [docs/backup.md](docs/backup.md) — snapshot/replicate a subvolume to pluggable destinations
- [docs/intel-gpu.md](docs/intel-gpu.md) — the Level Zero driver with its compiler and ray tracing library
- [docs/images.md](docs/images.md) — image build/output conventions
- [TIPS_AND_TRICKS.md](TIPS_AND_TRICKS.md) — practical recipes
