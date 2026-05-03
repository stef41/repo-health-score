# 🏥 Repo Health Score

**Lighthouse for repositories — comprehensive health scorecard across 6 dimensions.**

> **Gap filled:** Community health files get a GitHub % score. Nothing gives a _comprehensive_ health assessment covering CI/CD maturity, testing practices, dependency hygiene, security posture, and contributor friendliness together with actionable checks.

## Dimensions Scored

| Category | What It Checks |
|----------|---------------|
| 📖 Docs | README quality, CONTRIBUTING, CHANGELOG, LICENSE, API docs, SECURITY.md |
| ⚙️ CI/CD | Workflows exist, tests in CI, linting, caching, deploy/release, branch protection |
| 👥 Community | Issue/PR templates, contributing guide, bus factor, activity recency |
| 📦 Dependencies | Lockfiles, auto-update (Dependabot/Renovate), version pinning, audit in CI |
| 🔒 Security | SECURITY.md, pinned actions, least-privilege permissions, no hardcoded secrets |
| 🧪 Testing | Test files, test scripts, CI testing, coverage config, E2E tests, matrix testing |

## Usage

```yaml
- uses: your-org/repo-health-score@v1
  with:
    fail-below: '60'
    badge-path: '.github/badges/health.json'
    post-comment: 'true'
```

## Output

```
Overall:      ████████████████░░░░ 80%
docs          ██████████████░░░░░░ 70%
ci            ████████████████████ 100%
community     ██████████████░░░░░░ 70%
dependencies  ████████████████░░░░ 80%
security      ██████████████████░░ 90%
testing       ████████████████░░░░ 80%
```
