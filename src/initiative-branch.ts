import * as github from '@actions/github';

export type InitiativeBranchDecision =
  | { action: 'post' }
  | { action: 'skip'; prBase: string; trackingBranch: string };

interface PullRequestBase {
  base?: { ref?: string };
}

interface RepositoryDefault {
  default_branch?: string;
}

/**
 * GitHub event payloads and GITHUB_BASE_REF use the short branch name.
 * Workflow authors sometimes pass `refs/heads/main`.
 */
export function normalizeBranchName(ref: string): string {
  const trimmed = ref.trim();
  return trimmed.replace(/^refs\/heads\//, '');
}

export function readPullRequestBaseRef(
  payload: typeof github.context.payload = github.context.payload,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const pr = payload?.pull_request as PullRequestBase | undefined;
  const fromPayload = pr?.base?.ref;
  if (typeof fromPayload === 'string' && fromPayload.trim().length > 0) {
    return normalizeBranchName(fromPayload);
  }

  const fromEnv = env.GITHUB_BASE_REF;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return normalizeBranchName(fromEnv);
  }

  return undefined;
}

export function readRepositoryDefaultBranch(
  payload: typeof github.context.payload = github.context.payload,
): string | undefined {
  const repository = payload?.repository as RepositoryDefault | undefined;
  const value = repository?.default_branch;
  if (typeof value === 'string' && value.trim().length > 0) {
    return normalizeBranchName(value);
  }
  return undefined;
}

/**
 * Branch whose snapshots INITIATIVE comments are compared against.
 * An explicit action input wins; otherwise the repository default branch.
 * Not hardcoded to `main` — some teams use `dev`, `trunk`, etc.
 */
export function resolveInitiativeTrackingBranch(
  configuredBase: string,
  repositoryDefaultBranch?: string,
): string | undefined {
  const explicit = configuredBase.trim();
  if (explicit.length > 0) {
    return normalizeBranchName(explicit);
  }
  return repositoryDefaultBranch;
}

/**
 * Post when the PR targets the tracking branch, or when either side is unknown
 * (custom CI without GitHub pull_request context).
 * Skip when both are known and they differ — those counts are not a comparison
 * against the official snapshot.
 */
export function decideInitiativeBranch(input: {
  prBase?: string;
  trackingBranch?: string;
}): InitiativeBranchDecision {
  const prBase = input.prBase?.trim();
  const trackingBranch = input.trackingBranch?.trim();
  if (!prBase || !trackingBranch) {
    return { action: 'post' };
  }
  if (prBase === trackingBranch) {
    return { action: 'post' };
  }
  return { action: 'skip', prBase, trackingBranch };
}

export function initiativeBranchFromGithub(configuredBase: string): InitiativeBranchDecision {
  return decideInitiativeBranch({
    prBase: readPullRequestBaseRef(),
    trackingBranch: resolveInitiativeTrackingBranch(
      configuredBase,
      readRepositoryDefaultBranch(),
    ),
  });
}
