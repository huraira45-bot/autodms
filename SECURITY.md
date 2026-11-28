# Security

Do not put secrets or personal/customer data in GitHub issues, Actions logs or commits. Report suspected vulnerabilities privately to the repository owner using an existing trusted channel. This project does not currently publish a dedicated security contact or supported-version SLA.

## Credentials and provisioning

Environment files are local; commit only examples with placeholders. The employee-login provisioning script now previews by default, requires an explicit `AUTODMS_BOOTSTRAP_GROUP_ID`, and requires a temporary password of at least 16 characters for `--commit`. Administrator provisioning also requires `--allow-admin`. It does not print passwords. Supply secrets through the process environment, clear them after use and rotate temporary passwords through the administrative workflow. Removing the old shared password from source does not rotate previously created accounts; review those accounts separately. Do not run provisioning against production without reviewing the preview and role.

## Controls and limitations

CI rejects committed populated environment files, private key markers and obvious password assignments in production JavaScript. This narrow source check is not a full secret scanner. Dependency auditing rejects new advisories relative to the reviewed inventory and rejects high/critical vulnerabilities. Dependabot proposes updates; nobody automatically merges them.

Keep the app behind authenticated network access and use TLS at the deployment boundary. Restrict database/service privileges, maintain offline backups, test restores and patch Windows, SQL Server and the scanner PCs. Do not expose the development server or SQL Server to the internet.

The new error boundary returns safe messages with request IDs for uncaught errors. Existing controller error responses still need migration. Admin metrics expose aggregate process counters only. Logs and operational exports still require access controls and retention policies.

## Known dependency debt

See `tools/dependency-baseline.json` and docs/QUALITY.md. Moderate advisories in existing dependency chains remain accepted temporarily while compatible updates are evaluated. Baseline changes require review. The baseline is not a statement that an advisory is harmless.
