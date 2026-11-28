# Contributing

Install the three dependency sets and configure an isolated database as described in README.md. Keep changes focused on the requested workflow. Do not include customer exports, credentials, scanned documents, private audit evidence or production database backups in commits.

## Validation before review

Run `npm run check` and `npm run check:dependencies` from the root. Add behavior tests for posting, reversal, allocation, permissions and reporting changes. Test failures must be fixed, not skipped. Mocked database tests do not establish SQL Server compatibility: query/schema changes also require a documented dry run against an isolated restored database.

## Database and accounting changes

Add forward migrations under `Software/migrations/`. Never edit or rename an applied migration. Run `node tools/check-migrations.cjs --update-catalog` to register reviewed additions and include the catalog in the same change. Existing duplicate prefix 012 is grandfathered by full filename; new duplicate prefixes are rejected. Keep migrations safe to rerun where practical and document rollback or recovery steps. CI checks integrity, not execution against SQL Server.

Preserve posted voucher history. Use the established posting and reversal services, explicit party accounts and balanced journal tests. Do not manufacture ledger entries to reconcile report-only data.

## Code boundaries

For new workflows, put HTTP parsing/permissions in controllers, business rules in services and reusable validation in utilities. Use parameterized SQL inputs and explicit transactions for related financial mutations. Use `HttpError` for safe client errors; never return raw SQL errors or credentials. Existing controllers still need incremental extraction and error migration.

## Quality debt

Lint uses a reviewed fingerprint baseline. New errors fail; removing legacy errors is encouraged. `npm run lint:baseline` changes accepted debt and requires explicit explanation in review; CI cannot regenerate it. Do not refresh the baseline to bypass regressions. Coverage floors are the current measured baseline, not a claim of comprehensive testing. Raise floors as meaningful coverage grows.

Dependency updates must preserve native SQL driver compatibility and include lockfiles. Review major upgrades separately. Use a pull request describing behavior, validation, migration requirements and deployment steps. Configure the `quality` workflow job as a required branch check in repository settings; the workflow file alone does not configure branch protection.
