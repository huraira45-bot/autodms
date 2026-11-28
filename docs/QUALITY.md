# Quality status and improvement plan

Assessment date: 28 November 2026. Repository checks improve reproducibility and prevent regressions; a new external grade must be measured by rerunning the evaluator. No grade is guaranteed.

## What the initial assessment missed

The repository already contains frontend ESLint configuration, backend/frontend/mobile manifests and lockfiles, environment examples, versioned SQL migrations and financial regression tests. A missing orchestration framework such as Airflow is not itself a defect in an operational Express/SQL Server application. SQL data correctness still needs transaction, reconciliation and integration checks.

## Enforced checks

| Area         | Check                                                                             | Limit                                                                     |
| ------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Tests        | All backend Jest tests, V8 coverage, uploaded LCOV artifact                       | Mocked SQL, not a live SQL integration suite                              |
| Coverage     | Global floors: lines/statements 24%, functions 45%, branches 74%                  | Measured initial total was 24.71% lines; substantial gaps remain          |
| Lint         | Backend + frontend; fail new error fingerprints                                   | Existing baseline contains legacy errors; no claim of lint cleanliness    |
| Migrations   | SHA-256 normalized content catalog; reject edits, deletions and new duplicate IDs | Does not execute SQL or prove migration safety                            |
| Security     | Source credential rules + dependency advisory gate                                | Not penetration testing or comprehensive secret detection                 |
| Dependencies | Lockfiles, compatible patches, weekly Dependabot proposals                        | Moderate debt remains; major native driver upgrades need separate testing |
| Build        | Production Vite build                                                             | Browser user journeys still need end-to-end tests                         |
| Operations   | Request IDs, liveness, aggregate Admin metrics, safe fallback errors              | No persistent telemetry, external alerts or DB readiness check            |

Existing journal fixtures now reflect invoice-only posting: receipts are recorded separately, supplier cheques use the issued-cheque liability account and named parties require explicit GL mappings. These changes repair assertions; they do not change posting behavior.

SheetJS is installed from the vendor's published 0.20.3 tarball because the npm registry release is stale. It is a production dependency because the salary export service imports it at runtime. The lockfile pins its integrity. Remaining accepted advisories are recorded by package/advisory ID, never silently ignored; run `npm run check:dependencies` to compare current results. Network/audit failures fail the check.

## Remaining priorities

1. Extract large sales/workshop/report controllers one workflow at a time, with characterization tests before each extraction.
2. Add isolated SQL Server integration tests for transactions, query plans, migration application and reversal/idempotency invariants.
3. Reduce React hook/state lint debt and add browser tests for booking/payment/job-card paths. Increase coverage floors with those tests.
4. Migrate controller catches to structured errors; retain sanitized server diagnostics and request IDs without logging SQL values/customer data.
5. Evaluate the remaining moderate dependency chains and major SQL driver upgrades in a separate compatibility branch.
6. Enable branch protection requiring the quality job, review rules and private secret scanning where available. These repository settings cannot be enforced by a workflow file alone.
7. Establish reviewed releases, recovery drills and operational ownership. Avoid splitting files purely to manipulate LOC scores.

## Baseline maintenance

`npm run lint:baseline`, `node tools/check-migrations.cjs --update-catalog` and `node tools/check-dependencies.cjs --update-baseline` are deliberate local maintenance commands. CI forbids baseline writes. Review baseline diffs as policy changes, not generated noise. The migration catalog preserves historical filenames, including the old 012 prefix collision. Private audit files remain excluded from commits.

Docker is not offered as a tested production path: the deployed API depends on Windows integrated authentication and a native Windows SQL driver. A generic Linux container would misrepresent the supported setup.

## Validation evidence

Local validation: 59 Jest suites / 1,140 tests passed; four quality-gate regression tests passed; production frontend build passed. V8 line coverage is 24.71%, function coverage 45.91% and branch coverage 75.37%. The existing large-bundle warning remains. GitHub Actions execution must be checked after pushing; local success is not an Actions run.

The vendor installation guidance is at https://docs.sheetjs.com/docs/getting-started/installation/nodejs/.
