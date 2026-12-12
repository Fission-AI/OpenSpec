// Only merge groups call this, before installing dependencies. A missing or
// untrusted record leaves the classifier's choice of checks in place.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function api(path) {
  return JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }));
}

export function passingRun(repo, record, request = api) {
  if (!repo || !record) return;
  const actions = `repos/${repo}/actions`;
  try {
    const { artifacts } = request(`${actions}/artifacts?name=${encodeURIComponent(record)}&per_page=30`);
    for (const artifact of artifacts) {
      if (artifact.name !== record || artifact.expired !== false || !artifact.workflow_run?.id) continue;
      const run = request(`${actions}/runs/${artifact.workflow_run.id}`);
      // A fork can choose any artifact name. Only accept this repository's PRs.
      if (
        run.path === '.github/workflows/ci.yml' &&
        run.event === 'pull_request' &&
        run.status === 'completed' &&
        run.conclusion === 'success' &&
        run.head_repository?.full_name === repo
      ) return run.html_url;
    }
  } catch (error) {
    console.warn('Could not verify a passing PR run:', error.message);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = passingRun(process.env.GITHUB_REPOSITORY, process.argv[2]);
  if (url) {
    console.log(`This tree passed the same checks in ${url}`);
    appendFileSync(process.env.GITHUB_OUTPUT, 'run=none\n');
  } else {
    console.log('No matching PR run. Running the checks selected for this merge group.');
  }
}
