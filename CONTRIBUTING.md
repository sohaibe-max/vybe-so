# Contributing to Vybe SO

Thanks for your interest in improving Vybe SO. This guide explains how to report issues and send pull requests.

## Reporting issues

- Search the existing issues first to avoid duplicates.
- Open a new issue with the matching template:
  - [Bug report](https://github.com/sohaibe-max/vybe-so/issues/new?template=bug_report.md)
  - [Feature request](https://github.com/sohaibe-max/vybe-so/issues/new?template=feature_request.md)
- Use a clear title and give as much detail as you can: steps to reproduce, expected result, actual result, and your Windows version.
- Do not paste private data such as session tokens, `session.json`, email addresses, or full log files.

## Submitting pull requests

1. Fork the repository and create a branch from `main`:
   ```bash
   git checkout -b fix/short-description
   ```
2. Make your change in small, focused commits. Use clear messages, for example `fix: handle empty playlist titles` or `feat: add playlist sorting`.
3. Keep the existing style:
   - Frontend: React function components, TypeScript, Tailwind utility classes, typed wrappers in `src/lib/tauri.ts`.
   - Backend: Rust 2021, `Result<T, String>` errors in Tauri commands, `serde` with `camelCase` field names.
4. Run the checks before you push:
   ```bash
   npm run build
   ```
   For Rust changes, also run:
   ```bash
   cargo check --manifest-path src-tauri/Cargo.toml
   ```
5. Open a pull request against `main`. Describe what changed, why, and how you tested it. Link the related issue if one exists.

## Code guidelines

- Do not add secrets, tokens, personal file paths, or `.env` files.
- Do not add a new dependency unless it is needed for the change. Explain it in the pull request.
- Keep the UI accessible: give icon-only buttons an `aria-label`, and keep keyboard focus working.
- Keep changes focused. Do not reformat unrelated files.

## Commit messages

Use the Conventional Commits style (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
