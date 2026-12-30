# Deployment guide

## Current status

The app uses Next.js App Router route handlers on the Node.js runtime and the production build is verified locally. No Git remote or Vercel project is connected in this workspace, so there is no live deployment URL to report. Do not add a production Gemini key until access control and quota policy are decided for the public endpoint.

Vercel supports Next.js deployment with automatic framework detection. Connecting a Git repository enables preview deployments for branches and production deployment from the configured production branch. See [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs) and [deploying Git repositories](https://vercel.com/docs/git).

## Deploy from GitHub

1. Create a GitHub repository with the intended visibility, then push this source tree. Confirm `.env.local` and all `.env*` files other than `.env.example` are ignored.
2. In Vercel, choose **New Project**, connect GitHub if prompted, and import the repository.
3. Confirm the detected framework is Next.js and the project root is the repository root. Default build settings should use the package scripts; the production build command is `npm run build`.
4. Before exposing the app publicly, configure access control. The MVP has no user authentication, and public visitors can call its Gemini endpoints.
5. Add `GEMINI_API_KEY` in the project's Environment Variables for the environments that need Gemini. Optionally set `GEMINI_MODEL`. Keep the key server-side. Vercel applies changes to new deployments, so redeploy after environment changes. See [managing environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables).
6. Deploy, open the assigned URL, create a synthetic project, save a conversation, run Gemini analysis, review a requirement, edit the receipt, and verify browser-local persistence after reload.
7. Record the deployment URL only after those checks pass. Verify API errors without exposing provider credentials in the browser.

## Local production check

```powershell
npm run typecheck
npm test
npm run build
npm start
```

Project data remains in each visitor's browser IndexedDB; Vercel does not sync this data between users or devices. See [known limitations](KNOWN_LIMITATIONS.md) before using the app with client data.
