# DealerDesk frontend

React/Vite UI for the AutoDMS API. See the repository README.md for Windows/SQL Server prerequisites and full setup.

```powershell
npm ci
npm run dev
npm run build
```

Copy `.env.example` only if API overrides are needed. Production assets are written to `dist/` and served by the Express server. Do not commit `dist/` or populated environment files. Run repository `npm run lint` for the reviewed frontend/backend regression baseline; the standalone frontend lint command exposes all existing debt.
