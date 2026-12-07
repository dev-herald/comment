import { afterEach, describe, expect, it } from 'vitest';
import * as github from '@actions/github';
import {
  decideInitiativeBranch,
  initiativeBranchFromGithub,
  normalizeBranchName,
  readPullRequestBaseRef,
  readRepositoryDefaultBranch,
  resolveInitiativeTrackingBranch,
} from '../initiative-branch';

describe('normalizeBranchName', () => {
  it('strips refs/heads/ and surrounding whitespace', () => {
    expect(normalizeBranchName(' refs/heads/dev ')).toBe('dev');
    expect(normalizeBranchName('main')).toBe('main');
  });
});

describe('readPullRequestBaseRef', () => {
  it('prefers pull_request.base.ref over GITHUB_BASE_REF', () => {
    expect(
      readPullRequestBaseRef(
        { pull_request: { base: { ref: 'dev' } } } as unknown as typeof github.context.payload,
        { GITHUB_BASE_REF: 'main' },
      ),
    ).toBe('dev');
  });

  it('falls back to GITHUB_BASE_REF', () => {
    expect(
      readPullRequestBaseRef({} as unknown as typeof github.context.payload, { GITHUB_BASE_REF: 'refs/heads/release' }),
    ).toBe('release');
  });

  it('returns undefined when neither is present', () => {
    expect(readPullRequestBaseRef({} as unknown as typeof github.context.payload, {})).toBeUndefined();
  });
});

describe('readRepositoryDefaultBranch', () => {
  it('reads repository.default_branch', () => {
    expect(
      readRepositoryDefaultBranch({
        repository: { default_branch: 'trunk' },
      } as unknown as typeof github.context.payload),
    ).toBe('trunk');
  });
});

describe('resolveInitiativeTrackingBranch', () => {
  it('uses the explicit input over the repository default', () => {
    expect(resolveInitiativeTrackingBranch('dev', 'main')).toBe('dev');
  });

  it('uses the repository default when the input is empty', () => {
    expect(resolveInitiativeTrackingBranch('  ', 'trunk')).toBe('trunk');
    expect(resolveInitiativeTrackingBranch('', undefined)).toBeUndefined();
  });
});

describe('decideInitiativeBranch', () => {
  it('posts when the PR targets the tracking branch', () => {
    expect(decideInitiativeBranch({ prBase: 'dev', trackingBranch: 'dev' })).toEqual({
      action: 'post',
    });
  });

  it('skips when the PR targets a different branch', () => {
    expect(decideInitiativeBranch({ prBase: 'feature', trackingBranch: 'main' })).toEqual({
      action: 'skip',
      prBase: 'feature',
      trackingBranch: 'main',
    });
  });

  it('posts when the PR base is unknown (custom CI)', () => {
    expect(decideInitiativeBranch({ trackingBranch: 'main' })).toEqual({ action: 'post' });
  });

  it('posts when the tracking branch is unknown', () => {
    expect(decideInitiativeBranch({ prBase: 'main' })).toEqual({ action: 'post' });
  });
});

describe('initiativeBranchFromGithub', () => {
  const originalPayload = github.context.payload;
  const originalBaseRef = process.env.GITHUB_BASE_REF;

  afterEach(() => {
    github.context.payload = originalPayload;
    if (originalBaseRef === undefined) delete process.env.GITHUB_BASE_REF;
    else process.env.GITHUB_BASE_REF = originalBaseRef;
  });

  it('defaults to the repository default branch, not a hardcoded main', () => {
    github.context.payload = {
      pull_request: { base: { ref: 'dev' } },
      repository: { default_branch: 'dev' },
    } as unknown as typeof github.context.payload;

    expect(initiativeBranchFromGithub('')).toEqual({ action: 'post' });
  });

  it('skips a PR into develop when the repo default is main', () => {
    github.context.payload = {
      pull_request: { base: { ref: 'develop' } },
      repository: { default_branch: 'main' },
    } as unknown as typeof github.context.payload;

    expect(initiativeBranchFromGithub('')).toEqual({
      action: 'skip',
      prBase: 'develop',
      trackingBranch: 'main',
    });
  });

  it('lets teams track dev while GitHub default is production main', () => {
    github.context.payload = {
      pull_request: { base: { ref: 'dev' } },
      repository: { default_branch: 'main' },
    } as unknown as typeof github.context.payload;

    expect(initiativeBranchFromGithub('dev')).toEqual({ action: 'post' });
    expect(initiativeBranchFromGithub('main')).toEqual({
      action: 'skip',
      prBase: 'dev',
      trackingBranch: 'main',
    });
  });
});
