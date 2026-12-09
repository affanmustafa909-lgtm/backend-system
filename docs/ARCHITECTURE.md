# Backend architecture notes

**Single master doc** (detailed product + backend map):

**[Universal-application-system-/docs/ARCHITECTURE.md](../../Universal-application-system-/docs/ARCHITECTURE.md)**

## Backend responsibilities (summary)

| Area | Location |
| --- | --- |
| Auth / JWT | `api/src/auth/` |
| Platform (Super Admin) | `api/src/platform/` |
| System isolation | `api/src/users/system-type.guard.ts` + `@RequireSystemType` |
| Organizations / licences | `packages/database-pg/src/schema/organizations.ts` |
| Branches | `packages/database-pg/src/schema/operations.ts` (`pops_branches`) |
| Public restaurant menu | `api/src/menu/public-menu.controller.ts` → `GET /v1/public/menu/:token` |
| Sync | `api/src/sync/` |
| Railway boot / schema | `api/scripts/start-railway.mjs`, `ensure-schema.mjs`, `ensure-org-columns-sync.mjs` |

Tenant APIs always scope by JWT `organizationId`. Super Admin uses `/v1/platform/*` only — not tenant module routes.
