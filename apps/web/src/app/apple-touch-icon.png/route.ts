// The address iOS and Messages try on their own when they want a site's icon, whatever the page's
// tags say: the same 180px icon as /apple-icon, for the host that asked.
import AppleIcon from '../apple-icon';

export async function GET(): Promise<Response> {
  return AppleIcon();
}
