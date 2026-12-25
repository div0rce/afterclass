// "Start over" exists on a private test site and nowhere else (docs/DEPLOYMENT.md §6a).
import { describe, expect, it } from 'vitest';
import { isTestSite } from './test-site.js';

const OWNER = 'owner@example.edu';

describe('isTestSite', () => {
  it('is on when the site says so and may write to named addresses only', () => {
    expect(isTestSite({ AFTERCLASS_TEST_SITE: '1', AFTERCLASS_MAIL_ONLY_TO: OWNER })).toBe(true);
  });

  it('stays off on a site that mails everyone, even with the switch copied there', () => {
    expect(isTestSite({ AFTERCLASS_TEST_SITE: '1' })).toBe(false);
    expect(isTestSite({ AFTERCLASS_TEST_SITE: '1', AFTERCLASS_MAIL_ONLY_TO: ' ' })).toBe(false);
    expect(isTestSite({ AFTERCLASS_TEST_SITE: '1', AFTERCLASS_MAIL_ONLY_TO: 'nobody' })).toBe(false);
  });

  it('stays off without the switch', () => {
    expect(isTestSite({})).toBe(false);
    expect(isTestSite({ AFTERCLASS_MAIL_ONLY_TO: OWNER })).toBe(false);
    expect(isTestSite({ AFTERCLASS_TEST_SITE: '0', AFTERCLASS_MAIL_ONLY_TO: OWNER })).toBe(false);
  });
});
