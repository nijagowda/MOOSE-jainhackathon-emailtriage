# Contributing to ResolveIQ

Start with the [local setup](README.md#run-locally). Use synthetic messages and keep credentials, database files and evaluation output out of commits.

## Report a problem

[Open an issue](https://github.com/nijagowda/resolveiq/issues) with the steps to reproduce, expected behaviour and actual result. Include your Node version, storage mode and whether AI was enabled. For a threading issue, provide the smallest fictional sequence that demonstrates the problem, including sender, timestamps and reply relationships.

Keep private customer data, keys and sensitive security details out of public issues. Use GitHub's private vulnerability reporting option if available.

## Propose a change

1. Fork the repository and create a branch for one change.
2. Add a regression test under `tests/` for behaviour changes. For a triage change, consider both a match and a near miss.
3. Run `npm test` and `npm run lint`. For routing or build changes, also run `npm run build`. See [evaluation instructions](docs/DEVELOPMENT.md#evaluation) for classifier changes.
4. Explain the user-visible effect, tests run and remaining limitations in your pull request. Include a screenshot with fictional data for interface changes.
