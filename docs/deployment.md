# Deployment

Not yet deployed or verified on a public host.

1. Use a Node 22.12+ host with a persistent disk, running a single instance.
2. Set the variables in [environment.md](environment.md), including `APP_URL` and `BRIEFLEDGER_DATA_DIR`.
3. Run `npm ci && npm run build && npm start` behind HTTPS.
4. Check `/api/health`, then register and run one project end to end.
5. Copy the data directory regularly while the app is stopped.
