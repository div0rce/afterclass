// Is this deployment a private test site (docs/DEPLOYMENT.md §6a)? There, and only there, Settings
// offers "Start over": the player's own account deleted and the browser's notes cleared, in one go.
import { onlyToSetting } from '../auth/mail.js';

/**
 * Two settings must agree: AFTERCLASS_TEST_SITE=1, and mail limited to named addresses. A site open to
 * players writes to all of them, so the first setting copied there by mistake changes nothing.
 */
export function isTestSite(env: Readonly<Record<string, string | undefined>>): boolean {
  const onlyTo = onlyToSetting(env['AFTERCLASS_MAIL_ONLY_TO']);
  return env['AFTERCLASS_TEST_SITE']?.trim() === '1' && onlyTo !== null && onlyTo.size > 0;
}
