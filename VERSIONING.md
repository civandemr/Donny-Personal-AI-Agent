# Donny Versioning

This document describes the version-naming scheme for Donny and the meaning of
each Git tag. It is documentation only and does not affect the application
build.

## Naming change (old → new)

The project previously used "Donny 2.0" as the name of the stable production
application. Under the new scheme that release is **Donny 1.0**, and the
subsequent AI milestone is **Donny 2.0 Beta**.

| Release              | Old name            | New name           | Commit / tag          | Description |
| -------------------- | ------------------- | ------------------ | --------------------- | ----------- |
| Stable production    | Donny 2.0           | **Donny 1.0**      | `9b5f9fb`             | Existing stable production application. |
| AI milestone         | Donny 2.1A (dev)    | **Donny 2.0 Beta** | `af9b7c9`             | AI Actions, Approval System, AI Usage Dashboard, and security improvements. |
| Development milestone| Donny 2.1 (dev)     | **Donny 2.1 Beta** | tag `v2.1.0-beta.1`   | App Awareness, Integration Awareness, Basic User Profile, and Chat Experience. |
| Next milestone       | —                   | **Donny 2.2**      | (planned)             | Visual redesign (reserved; not part of 2.1). |

## Git tags

| Tag                 | Points to                 | Type      | Meaning |
| ------------------- | ------------------------- | --------- | ------- |
| `v1.0-stable`       | `9b5f9fb`                 | annotated | Donny 1.0 — existing stable production release. |
| `v2.0-beta`         | `af9b7c9`                 | annotated | Donny 2.0 Beta — AI Actions, Approval System, AI Usage Dashboard, security improvements. |
| `v2.1.0-beta.1`     | Donny 2.1 checkpoint      | annotated | Donny 2.1 Beta — App Awareness, Integration Awareness, Basic User Profile, Chat Experience. |
| `v2.0-stable`       | `9b5f9fb`                 | annotated | Legacy tag from the old naming scheme ("Donny 2.0 stable checkpoint"). **Preserved for compatibility and never moved or deleted.** Under the new scheme it points at the Donny 1.0 commit. |

> Note: `v2.0-stable` and `v1.0-stable` intentionally point to the same commit.
> The legacy tag is retained so existing references keep resolving; the new tag
> carries the new name.

## Current development branch

- Branch: `feature/donny-2.1`
- Application version: `2.1.0-beta.1`
- Build channel: `dev` (baked as `__DONNY_CHANNEL__ = "dev"`)

The development build is fully isolated from production and remains:

- Branded **Donny Dev**
- Bundle identifier **`com.donny.app.dev`**
- Separate development data directory (`~/Library/Application Support/Donny Dev/`)
- Separate Keychain / `safeStorage` identity (`donny-dev`)
- No production data migration
- External Brightspace synchronization disabled by default

## Donny 2.1 features (this release)

- **Phase 1 — App Awareness + Integration Awareness.** A centralized, read-only
  capability registry; `get_capabilities` and `get_integration_status` tools;
  accurate explanation of what Donny can and cannot do; authoritative
  environment reporting. Brightspace awareness covers the private ICS
  subscription workflow (no OAuth), sync status and sanitized sync errors,
  without exposing URLs or credentials. Dev-aware: background sync disabled.
- **Phase 2 — Basic User Profile.** Local, single-user profile (display name,
  preferred language, university, timezone mode/manual IANA timezone) with
  validated IPC (`profile:get/update/clear`), a Settings → Personal Profile UI,
  and read-only `get_user_profile` awareness. Language preference and effective
  timezone feed the reply pipeline. No automatic profile learning.
- **Phase 3 — Chat Experience.** Safe Markdown rendering (no raw HTML; http(s)
  links only; images not loaded), status-aware Approval Cards, per-message Copy,
  friendlier streaming/error presentation, and a concise, calm reply style.
  AI Actions and the mandatory Approval Card boundary are preserved.

## Planned for a future milestone

- **Donny 2.2:** complete visual redesign (layout, navigation, brand).
- Recurring tasks and date-exclusion rules (currently unsupported; requests are
  declined gracefully without creating tasks).
- Task deletion and bulk / multi-task AI actions (deferred; the Approval Card
  boundary remains mandatory for every write).
- Richer approval editing and expanded approval/audit history.
- Continued AI usage and budget dashboard improvements.
