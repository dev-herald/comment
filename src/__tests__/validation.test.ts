import { describe, it, expect, vi } from 'vitest';

// Mock @actions/core so core.info / core.setFailed etc. are no-ops
vi.mock('@actions/core');

import { buildRequestConfig, validateInputs } from '../validation';
import { SIGNAL_TYPES } from '../signal-type';
import type { ActionInputs, TemplateCommentRequest } from '../types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const BASE_URL = 'https://dev-herald.com/api/v1/github';

/**
 * Returns a fully-valid ActionInputs object for the DEPLOYMENT template.
 * Individual fields can be overridden per-test with spread.
 */
function makeDeploymentInputs(overrides: Partial<ActionInputs> = {}): ActionInputs {
  return {
    apiKey: 'test-api-key',
    prNumber: 42,
    comment: '',
    template: 'DEPLOYMENT',
    templateData: JSON.stringify({
      projectName: 'My App',
      deploymentStatus: 'success',
      deploymentLink: 'https://vercel.com/deployments/abc123',
    }),
    testResults: '',
    stickyId: '',
    apiUrl: BASE_URL,
    signal: '',
    signals: '',
    include: '',
    enableCve: '',
    maxDeps: '',
    bundleReportPath: '',
    bundleBaselinePath: '',
    bundleBaselineBranch: '',
    maxChanges: '',
    showGzip: '',
    initiativeBaseBranch: '',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Mode selection errors
// ---------------------------------------------------------------------------

describe('buildRequestConfig – mode selection', () => {
  it('throws when neither comment nor template is provided', () => {
    const inputs = makeDeploymentInputs({ template: '', templateData: '' });
    expect(() => buildRequestConfig(inputs)).toThrow('Must provide either');
  });

  it('throws when both comment and template are provided', () => {
    const inputs = makeDeploymentInputs({ comment: 'Hello!' });
    expect(() => buildRequestConfig(inputs)).toThrow('Cannot provide both');
  });
});

// ---------------------------------------------------------------------------
// Deployment template – happy paths
// ---------------------------------------------------------------------------

describe('buildRequestConfig – deployment template happy paths', () => {
  it.each(['building', 'queued', 'success', 'failed'] as const)(
    'returns a valid RequestConfig for status "%s"',
    (status) => {
      const inputs = makeDeploymentInputs({
        templateData: JSON.stringify({
          projectName: 'My App',
          deploymentStatus: status,
          deploymentLink: 'https://vercel.com/deployments/abc123',
        }),
      });

      const config = buildRequestConfig(inputs);

      expect(config.mode).toBe('template');
      expect(config.endpoint).toMatch(/\/comment\/template$/);
      expect((config.requestBody as TemplateCommentRequest).template).toBe('DEPLOYMENT');
      expect((config.requestBody as TemplateCommentRequest).data.deploymentStatus).toBe(status);
    }
  );

  it('auto-populates statusIconUrl from DEPLOYMENT_STATUS_IMGS when not provided', () => {
    const config = buildRequestConfig(makeDeploymentInputs());
    expect((config.requestBody as TemplateCommentRequest).data.statusIconUrl).toBe(
      'https://dev-herald.com/imgs/success.svg'
    );
  });

  it('preserves an explicit statusIconUrl instead of overwriting it', () => {
    const customIcon = 'https://example.com/my-icon.svg';
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'success',
        deploymentLink: 'https://vercel.com/deployments/abc123',
        statusIconUrl: customIcon,
      }),
    });

    const config = buildRequestConfig(inputs);
    expect((config.requestBody as TemplateCommentRequest).data.statusIconUrl).toBe(customIcon);
  });

  it('includes stickyId in requestBody when provided', () => {
    const inputs = makeDeploymentInputs({ stickyId: 'deploy-status' });
    const config = buildRequestConfig(inputs);
    expect((config.requestBody as TemplateCommentRequest).stickyId).toBe('deploy-status');
  });

  it('succeeds with only required fields (no optional fields)', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'Minimal App',
        deploymentStatus: 'failed',
        deploymentLink: 'https://vercel.com/deployments/xyz',
      }),
    });

    expect(() => buildRequestConfig(inputs)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// CUSTOM_TABLE template
// ---------------------------------------------------------------------------

describe('buildRequestConfig – CUSTOM_TABLE template', () => {
  it('accepts per-cell markdown (links, empty cells) and returns template request body', () => {
    const inputs = makeDeploymentInputs({
      template: 'CUSTOM_TABLE',
      templateData: JSON.stringify({
        title: 'Summary',
        headers: ['Link', 'Note'],
        rows: [
          {
            cells: [
              { markdown: '[label](https://example.com)' },
              { markdown: '' },
            ],
          },
          { cells: [{ markdown: 'plain' }, { markdown: 'inline `code`' }] },
        ],
        showTimestamp: true,
      }),
    });
    const config = buildRequestConfig(inputs);
    expect(config.mode).toBe('template');
    expect((config.requestBody as TemplateCommentRequest).template).toBe('CUSTOM_TABLE');
    const data = (config.requestBody as TemplateCommentRequest).data as {
      rows: { cells: { markdown: string }[] }[];
    };
    expect(data.rows[0].cells[0].markdown).toBe('[label](https://example.com)');
    expect(data.rows[0].cells[1].markdown).toBe('');
  });
});

// ---------------------------------------------------------------------------
// INITIATIVE template
// ---------------------------------------------------------------------------

describe('buildRequestConfig – INITIATIVE template', () => {
  function initiativeInputs(overrides: Partial<ActionInputs> = {}): ActionInputs {
    return makeDeploymentInputs({
      template: 'INITIATIVE',
      templateData: JSON.stringify({
        initiatives: {
          'emotion-to-panda': { files: 10, usages: 80 },
        },
      }),
      ...overrides,
    });
  }

  it('posts current counts to the template endpoint', () => {
    const config = buildRequestConfig(initiativeInputs());

    expect(config.mode).toBe('template');
    expect(config.endpoint).toBe(`${BASE_URL}/comment/template`);
    const body = config.requestBody as TemplateCommentRequest;
    expect(body.template).toBe('INITIATIVE');
    expect(body.prNumber).toBe(42);
    expect(body.stickyId).toBeUndefined();
    expect(body.data).toEqual({
      initiatives: {
        'emotion-to-panda': { files: 10, usages: 80 },
      },
    });
    expect(body.data).not.toHaveProperty('before');
    expect(body.data).not.toHaveProperty('after');
    expect(body.data).not.toHaveProperty('delta');
    expect(body.data).not.toHaveProperty('timestamp');
    expect(body.data).not.toHaveProperty('commitSha');
    expect(body.data).not.toHaveProperty('showTimestamp');
  });

  it('includes stickyId only when sticky-id is set', () => {
    const withSticky = buildRequestConfig(initiativeInputs({ stickyId: 'initiatives' }));
    expect((withSticky.requestBody as TemplateCommentRequest).stickyId).toBe('initiatives');

    const withoutSticky = buildRequestConfig(initiativeInputs({ stickyId: '   ' }));
    expect((withoutSticky.requestBody as TemplateCommentRequest).stickyId).toBeUndefined();
  });

  it('rejects MIGRATION before a request body is built', () => {
    const inputs = initiativeInputs({ template: 'MIGRATION' });
    expect(() => buildRequestConfig(inputs)).toThrow(/MIGRATION template is no longer accepted/);
    expect(() => buildRequestConfig(inputs)).toThrow(/template: "INITIATIVE"/);
  });

  it('rejects an empty initiatives object', () => {
    const inputs = initiativeInputs({
      templateData: JSON.stringify({ initiatives: {} }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow(/at least one initiative/i);
  });

  it.each(['Emotion', 'a--b', `${'a'.repeat(81)}`])('rejects slug "%s"', (slug) => {
    const inputs = initiativeInputs({
      templateData: JSON.stringify({
        initiatives: { [slug]: { files: 1 } },
      }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow();
  });

  it('rejects a non-finite metric', () => {
    const inputs = initiativeInputs({
      templateData: '{"initiatives":{"emotion-to-panda":{"files":1e309}}}',
    });
    expect(() => buildRequestConfig(inputs)).toThrow(/number/i);
  });

  it('rejects an empty metric map', () => {
    const inputs = initiativeInputs({
      templateData: JSON.stringify({
        initiatives: { 'emotion-to-panda': {} },
      }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow(/at least one metric/);
  });

  it.each(['before', 'after', 'delta', 'timestamp', 'commitSha'] as const)(
    'rejects reserved field "%s"',
    (field) => {
      const inputs = initiativeInputs({
        templateData: JSON.stringify({
          initiatives: { 'emotion-to-panda': { files: 10, [field]: 1 } },
        }),
      });
      expect(() => buildRequestConfig(inputs)).toThrow(new RegExp(`Do not send "${field}"`));
    }
  );

  it('does not send initiative-base-branch to the API', () => {
    const config = buildRequestConfig(initiativeInputs({ initiativeBaseBranch: 'dev' }));
    expect(config.requestBody).not.toHaveProperty('initiativeBaseBranch');
    expect(config.requestBody).not.toHaveProperty('baseBranch');
    expect(config.requestBody).not.toHaveProperty('targetBranch');
  });
});

describe('signals', () => {
  it('does not add an INITIATIVE signal', () => {
    expect(SIGNAL_TYPES).toEqual([
      'DEPENDENCY_DIFF',
      'TEST_RESULTS',
      'NEW_DEPENDENCY',
      'BUNDLE_ANALYSIS',
    ]);
  });
});

// ---------------------------------------------------------------------------
// Deployment template – error paths
// ---------------------------------------------------------------------------

describe('buildRequestConfig – deployment template errors', () => {
  it('throws when templateData is empty and no test-results is set', () => {
    const inputs = makeDeploymentInputs({ templateData: '' });
    expect(() => buildRequestConfig(inputs)).toThrow('template-data is required');
  });

  it('throws when templateData is not valid JSON', () => {
    const inputs = makeDeploymentInputs({ templateData: '{ not valid json' });
    expect(() => buildRequestConfig(inputs)).toThrow('Invalid JSON');
  });

  it('throws with allowed values hint when deploymentStatus is invalid', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'deployed', // not a valid status
        deploymentLink: 'https://vercel.com/deployments/abc123',
      }),
    });
    const err = () => buildRequestConfig(inputs);
    expect(err).toThrow(/building.*queued.*success.*failed|Allowed values/i);
  });

  it('throws a Zod error referencing projectName when it is missing', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        deploymentStatus: 'success',
        deploymentLink: 'https://vercel.com/deployments/abc123',
      }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow(/projectName/);
  });

  it('succeeds when deploymentLink is omitted (it is optional in the schema)', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'success',
      }),
    });
    expect(() => buildRequestConfig(inputs)).not.toThrow();
  });

  it('throws a Zod error when deploymentLink is not a valid URL', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'success',
        deploymentLink: 'not-a-url',
      }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow();
  });

  it('throws when template type is unknown', () => {
    const inputs = makeDeploymentInputs({ template: 'UNKNOWN' });
    expect(() => buildRequestConfig(inputs)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Deployment template – empty string sanitisation
// ---------------------------------------------------------------------------

describe('buildRequestConfig – empty string sanitisation', () => {
  it('does not throw when previewLink is an empty string', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'failed',
        deploymentLink: 'https://vercel.com/deployments/abc123',
        previewLink: '',
      }),
    });
    expect(() => buildRequestConfig(inputs)).not.toThrow();
  });

  it('omits previewLink from the request body when passed as empty string', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'failed',
        deploymentLink: 'https://vercel.com/deployments/abc123',
        previewLink: '',
      }),
    });
    const config = buildRequestConfig(inputs);
    expect((config.requestBody as TemplateCommentRequest).data.previewLink).toBeUndefined();
  });

  it('does not throw when deploymentLink is an empty string', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'success',
        deploymentLink: '',
      }),
    });
    expect(() => buildRequestConfig(inputs)).not.toThrow();
  });

  it('does not throw when statusIconUrl is an empty string (falls back to default)', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'building',
        statusIconUrl: '',
      }),
    });
    const config = buildRequestConfig(inputs);
    expect((config.requestBody as TemplateCommentRequest).data.statusIconUrl).toBe(
      'https://dev-herald.com/imgs/building.svg'
    );
  });

  it('does not throw when all optional URL fields are empty strings simultaneously', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'queued',
        projectLink: '',
        deploymentLink: '',
        previewLink: '',
        commentsLink: '',
        statusIconUrl: '',
      }),
    });
    expect(() => buildRequestConfig(inputs)).not.toThrow();
  });

  it('strips whitespace-only strings just like empty strings', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'success',
        previewLink: '   ',
      }),
    });
    const config = buildRequestConfig(inputs);
    expect((config.requestBody as TemplateCommentRequest).data.previewLink).toBeUndefined();
  });

  it('preserves a valid URL even when other fields are empty strings', () => {
    const inputs = makeDeploymentInputs({
      templateData: JSON.stringify({
        projectName: 'My App',
        deploymentStatus: 'success',
        deploymentLink: 'https://vercel.com/deployments/abc123',
        previewLink: '',
      }),
    });
    const config = buildRequestConfig(inputs);
    expect((config.requestBody as TemplateCommentRequest).data.deploymentLink).toBe(
      'https://vercel.com/deployments/abc123'
    );
  });
});

// ---------------------------------------------------------------------------
// validateInputs – basic input errors
// ---------------------------------------------------------------------------

describe('validateInputs', () => {
  function makeRawInputs(overrides: Partial<ActionInputs> = {}): ActionInputs {
    return {
      apiKey: 'valid-key',
      prNumber: 1,
      comment: '',
      template: '',
      templateData: '',
      testResults: '',
      stickyId: '',
      apiUrl: BASE_URL,
      signal: '',
      signals: '',
      include: '',
      enableCve: '',
      maxDeps: '',
      bundleReportPath: '',
      bundleBaselinePath: '',
      bundleBaselineBranch: '',
      maxChanges: '',
      showGzip: '',
      initiativeBaseBranch: '',
      ...overrides,
    };
  }

  it('throws when apiKey is empty', () => {
    expect(() => validateInputs(makeRawInputs({ apiKey: '' }))).toThrow(
      'API key is required'
    );
  });

  it('throws when apiUrl does not use HTTPS', () => {
    expect(() =>
      validateInputs(makeRawInputs({ apiUrl: 'http://dev-herald.com/api/v1/github' }))
    ).toThrow(/https/i);
  });

  it('does not throw for valid inputs', () => {
    expect(() => validateInputs(makeRawInputs())).not.toThrow();
  });

  it('throws when "include" is set without "signal"', () => {
    expect(() =>
      validateInputs(makeRawInputs({ include: 'dependencies' }))
    ).toThrow(/"include".*signal|signal.*"include"/i);
  });

  it('throws when "enable-cve" is set without "signal"', () => {
    expect(() =>
      validateInputs(makeRawInputs({ enableCve: 'true' }))
    ).toThrow(/"enable-cve".*signal|signal.*"enable-cve"/i);
  });

  it('throws when "max-deps" is set without "signal"', () => {
    expect(() =>
      validateInputs(makeRawInputs({ maxDeps: '10' }))
    ).toThrow(/"max-deps".*signal|signal.*"max-deps"/i);
  });

  it('throws listing all signal-only inputs when multiple are set without signal', () => {
    const err = () => validateInputs(makeRawInputs({ include: 'dependencies', maxDeps: '10' }));
    expect(err).toThrow(/"include"/);
    expect(err).toThrow(/"max-deps"/);
  });

  it('does not throw when signal-only inputs are set alongside signal', () => {
    expect(() =>
      validateInputs(makeRawInputs({ signal: 'DEPENDENCY_DIFF', include: 'dependencies', enableCve: 'true', maxDeps: '10' }))
    ).not.toThrow();
  });

  it('throws when bundle inputs are set without signal: BUNDLE_ANALYSIS', () => {
    expect(() =>
      validateInputs(makeRawInputs({ bundleReportPath: '.next/analyze/' }))
    ).toThrow(/BUNDLE_ANALYSIS/);
  });

  it('throws when bundle inputs are set with a different signal', () => {
    expect(() =>
      validateInputs(makeRawInputs({ signal: 'DEPENDENCY_DIFF', bundleReportPath: '.next/analyze/' }))
    ).toThrow(/BUNDLE_ANALYSIS/);
  });

  it('does not throw when bundle inputs are set with signal: BUNDLE_ANALYSIS', () => {
    expect(() =>
      validateInputs(makeRawInputs({ signal: 'BUNDLE_ANALYSIS', bundleReportPath: '.next/analyze/', bundleBaselinePath: 'baseline/' }))
    ).not.toThrow();
  });

  it('throws when both "template" and "signal" are provided', () => {
    expect(() =>
      validateInputs(makeRawInputs({ template: 'DEPLOYMENT', signal: 'DEPENDENCY_DIFF' }))
    ).toThrow(/Cannot provide both "template" and "signal"/);
  });

  it('does not throw when only "template" is provided (no signal)', () => {
    expect(() =>
      validateInputs(makeRawInputs({ template: 'DEPLOYMENT' }))
    ).not.toThrow();
  });

  it('does not throw when only "signal" is provided (no template)', () => {
    expect(() =>
      validateInputs(makeRawInputs({ signal: 'TEST_RESULTS' }))
    ).not.toThrow();
  });

  it('throws when "signals" is combined with "signal"', () => {
    expect(() =>
      validateInputs(makeRawInputs({
        signal: 'DEPENDENCY_DIFF',
        signals: '- BUNDLE_ANALYSIS',
      }))
    ).toThrow(/Cannot combine "signals"/);
  });

  it('throws when "signals" is combined with "template"', () => {
    expect(() =>
      validateInputs(makeRawInputs({
        template: 'DEPLOYMENT',
        signals: '- TEST_RESULTS',
      }))
    ).toThrow(/Cannot combine "signals"/);
  });

  it('throws when "signals" is combined with "comment"', () => {
    expect(() =>
      validateInputs(makeRawInputs({
        comment: 'Hello',
        signals: '- TEST_RESULTS',
      }))
    ).toThrow(/Cannot combine "signals"/);
  });

  it('does not throw when bundle inputs are set and signals includes BUNDLE_ANALYSIS', () => {
    expect(() =>
      validateInputs(makeRawInputs({
        signals: '- DEPENDENCY_DIFF\n- BUNDLE_ANALYSIS',
        bundleReportPath: '.next/analyze/',
        bundleBaselinePath: 'baseline/',
        include: 'dependencies',
      }))
    ).not.toThrow();
  });

  it('throws when bundle inputs are set and signals does not include BUNDLE_ANALYSIS', () => {
    expect(() =>
      validateInputs(makeRawInputs({
        signals: '- DEPENDENCY_DIFF',
        bundleReportPath: '.next/analyze/',
      }))
    ).toThrow(/BUNDLE_ANALYSIS/);
  });

  it('throws when "signals" is an empty list', () => {
    expect(() =>
      validateInputs(makeRawInputs({ signals: '   \n# nothing' }))
    ).toThrow(/Could not parse any signals/);
  });

  it('throws when "signals" contains an unknown name', () => {
    expect(() =>
      validateInputs(makeRawInputs({ signals: '- NOT_A_SIGNAL' }))
    ).toThrow(/Unknown signal "NOT_A_SIGNAL"/);
  });

  it('throws when "signals" lists the same signal twice', () => {
    expect(() =>
      validateInputs(makeRawInputs({
        signals: '- DEPENDENCY_DIFF\n- DEPENDENCY_DIFF',
      }))
    ).toThrow(/Duplicate signal "DEPENDENCY_DIFF"/);
  });

  it('throws when initiative-base-branch is set without template: INITIATIVE', () => {
    expect(() =>
      validateInputs(makeRawInputs({ initiativeBaseBranch: 'dev' }))
    ).toThrow(/initiative-base-branch.*INITIATIVE/);
  });

  it('throws when initiative-base-branch is set with a different template', () => {
    expect(() =>
      validateInputs(makeRawInputs({ template: 'DEPLOYMENT', initiativeBaseBranch: 'dev' }))
    ).toThrow(/initiative-base-branch.*INITIATIVE/);
  });

  it('does not throw when initiative-base-branch is set with template: INITIATIVE', () => {
    expect(() =>
      validateInputs(makeRawInputs({ template: 'INITIATIVE', initiativeBaseBranch: 'dev' }))
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// TEST_RESULTS template deprecation
// ---------------------------------------------------------------------------

describe('buildRequestConfig – TEST_RESULTS template deprecation', () => {
  it('throws a deprecation error when template: TEST_RESULTS is used', () => {
    const inputs = makeDeploymentInputs({
      template: 'TEST_RESULTS',
      templateData: JSON.stringify({ testSuites: [] }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow(/TEST_RESULTS template is deprecated/);
  });

  it('deprecation error message includes migration hint to signal: TEST_RESULTS', () => {
    const inputs = makeDeploymentInputs({
      template: 'TEST_RESULTS',
      templateData: JSON.stringify({ testSuites: [] }),
    });
    expect(() => buildRequestConfig(inputs)).toThrow(/signal.*TEST_RESULTS/);
  });
});
