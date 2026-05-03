const core = require("@actions/core");
const github = require("@actions/github");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

function fileExists(p) { return fs.existsSync(p); }
function fileSize(p) { try { return fs.statSync(p).size; } catch { return 0; } }
function globExists(patterns) {
  for (const p of patterns) {
    if (fileExists(p)) return true;
    // Check case-insensitive
    const dir = path.dirname(p);
    const base = path.basename(p).toLowerCase();
    try {
      const files = fs.readdirSync(dir || ".");
      if (files.some((f) => f.toLowerCase() === base)) return true;
    } catch { /* ignore */ }
  }
  return false;
}

function scoreDocs() {
  const checks = [];
  // README
  const readmeExists = globExists(["README.md", "readme.md", "README.rst", "README"]);
  const readmeSize = readmeExists ? Math.max(fileSize("README.md"), fileSize("readme.md")) : 0;
  checks.push({ name: "README exists", pass: readmeExists, weight: 15 });
  checks.push({ name: "README >500 chars", pass: readmeSize > 500, weight: 10 });
  checks.push({ name: "README >2000 chars", pass: readmeSize > 2000, weight: 5 });

  // Other docs
  checks.push({ name: "CONTRIBUTING.md", pass: globExists(["CONTRIBUTING.md", ".github/CONTRIBUTING.md"]), weight: 10 });
  checks.push({ name: "CHANGELOG.md", pass: globExists(["CHANGELOG.md", "CHANGES.md", "HISTORY.md"]), weight: 10 });
  checks.push({ name: "LICENSE file", pass: globExists(["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENCE"]), weight: 15 });
  checks.push({ name: "docs/ directory", pass: fileExists("docs") && fs.statSync("docs").isDirectory(), weight: 10 });
  checks.push({ name: "API docs", pass: globExists(["docs/api.md", "docs/API.md", "API.md"]) || hasApiDocs(), weight: 10 });
  checks.push({ name: "CODE_OF_CONDUCT.md", pass: globExists(["CODE_OF_CONDUCT.md", ".github/CODE_OF_CONDUCT.md"]), weight: 5 });
  checks.push({ name: "SECURITY.md", pass: globExists(["SECURITY.md", ".github/SECURITY.md"]), weight: 10 });

  return scoreChecks(checks);
}

function hasApiDocs() {
  // Check for generated API docs indicators
  return globExists(["typedoc.json", ".typedoc.json", "jsdoc.json", "docs/index.html"]);
}

function scoreCI() {
  const checks = [];
  const workflowDir = ".github/workflows";
  let workflowFiles = [];
  if (fileExists(workflowDir)) {
    workflowFiles = fs.readdirSync(workflowDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
  }

  checks.push({ name: "Has CI workflows", pass: workflowFiles.length > 0, weight: 20 });
  checks.push({ name: "Multiple workflows", pass: workflowFiles.length >= 2, weight: 5 });

  let workflowContent = "";
  for (const f of workflowFiles) {
    workflowContent += fs.readFileSync(path.join(workflowDir, f), "utf8") + "\n";
  }

  checks.push({ name: "Runs on push/PR", pass: /on:\s*(push|pull_request)/i.test(workflowContent), weight: 10 });
  checks.push({ name: "Has test step", pass: /(npm test|pytest|cargo test|mvn test|gradle test|jest|vitest)/i.test(workflowContent), weight: 15 });
  checks.push({ name: "Has lint step", pass: /(eslint|flake8|clippy|pylint|rubocop|golangci-lint)/i.test(workflowContent), weight: 10 });
  checks.push({ name: "Uses caching", pass: /actions\/cache|cache:/i.test(workflowContent), weight: 10 });
  checks.push({ name: "Has deploy/release workflow", pass: /(deploy|release|publish)/i.test(workflowContent), weight: 10 });
  checks.push({ name: "Dependabot/Renovate", pass: fileExists(".github/dependabot.yml") || fileExists("renovate.json") || fileExists(".renovaterc"), weight: 10 });
  checks.push({ name: "Branch protection (CODEOWNERS)", pass: fileExists("CODEOWNERS") || fileExists(".github/CODEOWNERS"), weight: 10 });

  return scoreChecks(checks);
}

function scoreCommunity() {
  const checks = [];

  checks.push({ name: "Issue templates", pass: fileExists(".github/ISSUE_TEMPLATE") || globExists([".github/ISSUE_TEMPLATE.md"]), weight: 15 });
  checks.push({ name: "PR template", pass: globExists([".github/PULL_REQUEST_TEMPLATE.md", ".github/pull_request_template.md"]), weight: 15 });
  checks.push({ name: "CONTRIBUTING.md", pass: globExists(["CONTRIBUTING.md", ".github/CONTRIBUTING.md"]), weight: 15 });
  checks.push({ name: "CODE_OF_CONDUCT.md", pass: globExists(["CODE_OF_CONDUCT.md", ".github/CODE_OF_CONDUCT.md"]), weight: 10 });

  // Bus factor: check number of contributors
  let contributors = 0;
  try {
    const output = execSync("git shortlog -sn --no-merges HEAD | wc -l", { encoding: "utf8" });
    contributors = parseInt(output.trim());
  } catch { /* ignore */ }
  checks.push({ name: "Multiple contributors (>1)", pass: contributors > 1, weight: 10 });
  checks.push({ name: ">5 contributors", pass: contributors > 5, weight: 10 });

  // Recent activity
  let daysSinceLastCommit = 999;
  try {
    const date = execSync("git log -1 --format=%aI", { encoding: "utf8" }).trim();
    daysSinceLastCommit = Math.ceil((Date.now() - new Date(date).getTime()) / (1000 * 60 * 60 * 24));
  } catch { /* ignore */ }
  checks.push({ name: "Active (<90 days)", pass: daysSinceLastCommit < 90, weight: 15 });
  checks.push({ name: "Labels/milestones configured", pass: fileExists(".github/labels.yml") || fileExists(".github/labeler.yml"), weight: 10 });

  return scoreChecks(checks);
}

function scoreDependencies() {
  const checks = [];

  // Lockfile exists
  const hasLock = globExists(["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "Pipfile.lock", "poetry.lock", "Cargo.lock", "go.sum", "Gemfile.lock"]);
  checks.push({ name: "Lockfile present", pass: hasLock, weight: 20 });

  // Dependabot / Renovate
  checks.push({ name: "Auto-update (Dependabot/Renovate)", pass: fileExists(".github/dependabot.yml") || fileExists("renovate.json") || fileExists(".renovaterc") || fileExists(".renovaterc.json"), weight: 25 });

  // Pin versions
  if (fileExists("package.json")) {
    try {
      const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
      const depCount = Object.keys(allDeps).length;
      const pinnedCount = Object.values(allDeps).filter((v) => /^\d/.test(v)).length;
      checks.push({ name: "Pinned versions (>50%)", pass: depCount === 0 || pinnedCount / depCount > 0.5, weight: 15 });
    } catch { /* ignore */ }
  } else {
    checks.push({ name: "Pinned versions", pass: true, weight: 15 });
  }

  // .nvmrc / .node-version / .python-version / .tool-versions
  checks.push({ name: "Runtime version pinned", pass: globExists([".nvmrc", ".node-version", ".python-version", ".tool-versions", ".ruby-version", "rust-toolchain.toml"]), weight: 15 });

  // No vulnerable advisory file
  checks.push({ name: "npm audit / pip audit in CI", pass: checkCIForAudit(), weight: 25 });

  return scoreChecks(checks);
}

function checkCIForAudit() {
  const workflowDir = ".github/workflows";
  if (!fileExists(workflowDir)) return false;
  const files = fs.readdirSync(workflowDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
  for (const f of files) {
    const content = fs.readFileSync(path.join(workflowDir, f), "utf8");
    if (/(npm audit|pip audit|cargo audit|bundler-audit|safety check)/i.test(content)) return true;
  }
  return false;
}

function scoreSecurity() {
  const checks = [];

  checks.push({ name: "SECURITY.md", pass: globExists(["SECURITY.md", ".github/SECURITY.md"]), weight: 20 });
  checks.push({ name: "Dependabot alerts enabled", pass: fileExists(".github/dependabot.yml"), weight: 15 });

  // Check workflows for security practices
  let workflowContent = "";
  const workflowDir = ".github/workflows";
  if (fileExists(workflowDir)) {
    const files = fs.readdirSync(workflowDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
    for (const f of files) {
      workflowContent += fs.readFileSync(path.join(workflowDir, f), "utf8") + "\n";
    }
  }

  checks.push({ name: "Pinned action versions (SHA)", pass: /@[a-f0-9]{40}/.test(workflowContent), weight: 15 });
  checks.push({ name: "Least-privilege permissions", pass: /permissions:/.test(workflowContent), weight: 15 });
  checks.push({ name: "No script injection patterns", pass: !(/\$\{\{\s*github\.event\.(issue|pull_request|comment)\./.test(workflowContent) && /run:/.test(workflowContent)), weight: 10 });
  checks.push({ name: ".gitignore exists", pass: fileExists(".gitignore"), weight: 10 });
  checks.push({ name: "No secrets in code", pass: !hasHardcodedSecrets(), weight: 15 });

  return scoreChecks(checks);
}

function hasHardcodedSecrets() {
  // Quick scan of common config files for hardcoded secrets
  const files = [".env", ".env.local", "config.json", "settings.json"];
  for (const f of files) {
    if (!fileExists(f)) continue;
    const content = fs.readFileSync(f, "utf8");
    // Check for what looks like real API keys / tokens
    if (/(?:sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{36}|AKIA[0-9A-Z]{16})/i.test(content)) {
      return true;
    }
  }
  return false;
}

function scoreTesting() {
  const checks = [];

  // Test directory/files exist
  const hasTests = globExists(["test", "tests", "__tests__", "spec", "src/test"]) ||
    (() => { try { return execSync("find . -name '*test*' -o -name '*spec*' | head -5", { encoding: "utf8" }).trim().length > 0; } catch { return false; } })();
  checks.push({ name: "Test files exist", pass: hasTests, weight: 25 });

  // Test command in package.json
  if (fileExists("package.json")) {
    try {
      const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
      const testScript = pkg.scripts?.test;
      checks.push({ name: "Test script defined", pass: testScript && !testScript.includes("no test specified"), weight: 15 });
    } catch { /* ignore */ }
  }

  // CI runs tests
  let workflowContent = "";
  const workflowDir = ".github/workflows";
  if (fileExists(workflowDir)) {
    const files = fs.readdirSync(workflowDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
    for (const f of files) {
      workflowContent += fs.readFileSync(path.join(workflowDir, f), "utf8") + "\n";
    }
  }
  checks.push({ name: "Tests in CI", pass: /(npm test|pytest|cargo test|mvn test|jest|vitest|mocha)/i.test(workflowContent), weight: 20 });

  // Coverage config
  checks.push({ name: "Coverage configured", pass: globExists(["jest.config.js", "jest.config.ts", ".nycrc", ".coveragerc", "codecov.yml", ".codecov.yml", "coverage"]) || /coverage/i.test(workflowContent), weight: 15 });

  // E2E/integration tests
  checks.push({ name: "E2E/integration tests", pass: globExists(["e2e", "integration", "cypress", "playwright", "cypress.config.js", "playwright.config.ts"]) || /(cypress|playwright|selenium|puppeteer)/i.test(workflowContent), weight: 15 });

  // Test matrix
  checks.push({ name: "Test matrix (multi-version)", pass: /matrix:/i.test(workflowContent), weight: 10 });

  return scoreChecks(checks);
}

function scoreChecks(checks) {
  let totalWeight = 0;
  let earnedWeight = 0;
  for (const c of checks) {
    totalWeight += c.weight;
    if (c.pass) earnedWeight += c.weight;
  }
  return {
    score: totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0,
    checks,
  };
}

function getGrade(score) {
  if (score >= 90) return "A+";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  if (score >= 50) return "D";
  return "F";
}

function getBadgeColor(score) {
  if (score >= 80) return "brightgreen";
  if (score >= 60) return "yellow";
  if (score >= 40) return "orange";
  return "red";
}

async function run() {
  const token = core.getInput("github-token");
  const categories = core.getInput("categories").split(",").map((c) => c.trim());
  const failBelow = parseInt(core.getInput("fail-below"));
  const badgePath = core.getInput("badge-path");
  const postComment = core.getInput("post-comment") === "true";

  const results = {};

  if (categories.includes("docs")) results.docs = scoreDocs();
  if (categories.includes("ci")) results.ci = scoreCI();
  if (categories.includes("community")) results.community = scoreCommunity();
  if (categories.includes("dependencies")) results.dependencies = scoreDependencies();
  if (categories.includes("security")) results.security = scoreSecurity();
  if (categories.includes("testing")) results.testing = scoreTesting();

  const scores = Object.values(results).map((r) => r.score);
  const overall = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;

  // Set outputs
  core.setOutput("overall-score", overall.toString());
  for (const [cat, result] of Object.entries(results)) {
    core.setOutput(`${cat}-score`, result.score.toString());
  }

  // Badge JSON
  if (badgePath) {
    const badge = {
      schemaVersion: 1,
      label: "health score",
      message: `${overall}/100`,
      color: getBadgeColor(overall),
    };
    fs.writeFileSync(badgePath, JSON.stringify(badge, null, 2));
  }

  // Summary
  core.summary.addHeading(`🏥 Repository Health Score: ${overall}/100 (${getGrade(overall)})`, 2);

  const scoreBar = (score) => {
    const filled = Math.round(score / 5);
    return "█".repeat(filled) + "░".repeat(20 - filled) + ` ${score}%`;
  };

  core.summary.addRaw("\n```\n");
  core.summary.addRaw(`Overall:      ${scoreBar(overall)}\n`);
  for (const [cat, result] of Object.entries(results)) {
    core.summary.addRaw(`${cat.padEnd(14)}${scoreBar(result.score)}\n`);
  }
  core.summary.addRaw("```\n\n");

  // Detailed checks
  for (const [cat, result] of Object.entries(results)) {
    core.summary.addHeading(`${cat.charAt(0).toUpperCase() + cat.slice(1)} (${result.score}%)`, 3);
    core.summary.addTable([
      [{ data: "Check", header: true }, { data: "Status", header: true }, { data: "Weight", header: true }],
      ...result.checks.map((c) => [c.name, c.pass ? "✅" : "❌", c.weight.toString()]),
    ]);
  }

  await core.summary.write();

  // PR comment
  if (postComment && token && github.context.payload.pull_request) {
    const octokit = github.getOctokit(token);
    const body = `## 🏥 Repo Health Score: ${overall}/100 (${getGrade(overall)})\n\n` +
      Object.entries(results).map(([cat, r]) => `| ${cat} | ${r.score}% |`).join("\n") +
      "\n\n_Run \`repo-health-score\` for detailed breakdown._";

    const { data: comments } = await octokit.rest.issues.listComments({
      ...github.context.repo,
      issue_number: github.context.payload.pull_request.number,
    });
    const existing = comments.find((c) => c.body?.includes("Repo Health Score"));
    if (existing) {
      await octokit.rest.issues.updateComment({
        ...github.context.repo,
        comment_id: existing.id,
        body,
      });
    } else {
      await octokit.rest.issues.createComment({
        ...github.context.repo,
        issue_number: github.context.payload.pull_request.number,
        body,
      });
    }
  }

  if (failBelow > 0 && overall < failBelow) {
    core.setFailed(`Health score ${overall} is below threshold ${failBelow}`);
  }
}

run().catch((error) => core.setFailed(error.message));
