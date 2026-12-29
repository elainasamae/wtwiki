# Contributing to WTWIKI

Thank you for your interest in contributing to WTWIKI! Contributions of bug reports, documentation fixes, translations, and code improvements are welcome.

## Getting Started

1. Fork the repository and create a branch from `main`.
2. Install dependencies:

   ```bash
   npm ci
   ```

   > **Tip:** The `Data/` directory is large (over 2 GB). If you only need to run TypeScript checks or edit source files, you can use a sparse checkout mirroring `.github/workflows/ci.yml`.

3. Run the local dev server when needed:

   ```bash
   npm run dev
   ```

## Before Opening a Pull Request

- Keep changes focused and minimal.
- Write **commit messages in English** (Conventional Commits style preferred, e.g., `fix: ...`, `feat: ...`, `docs: ...`).
- Never commit secrets, API keys, passwords, real server IPs, private proxy routes, or session cookies.
- Verify your changes pass type checking and relevant tests:

  ```bash
  npx tsc --noEmit
  npm test
  ```

  For download-routing changes:

  ```bash
  node --test tools/download-routing/routing.test.mjs
  ```

- If you add or change user-facing text, update the corresponding localization files under `src/shared/site-messages.*.json` where applicable.

## Reporting Bugs and Requesting Features

- For bugs and feature requests, please use the [GitHub issue templates](https://github.com/elainasamae/wtwiki/issues/new/choose).
- For security vulnerabilities, please **do not** open a public issue. Use [GitHub Security Advisories](https://github.com/elainasamae/wtwiki/security/advisories/new) or review the repository security policy.

## Code of Conduct

By participating in this project, you agree to abide by the [Code of Conduct](CODE_OF_CONDUCT.md).
