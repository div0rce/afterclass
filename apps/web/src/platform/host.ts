// apps/web — which host is the Afterclass platform root rather than a game/university host. The rules
// live in @quad/config so the web app and the API can never disagree about them.
export { isPlatformHost, platformHosts } from '@quad/config';

/** The sign-in cookie the API sets (apps/api/src/auth/cookies.ts). A page reads only that it is there: a hint, never proof of who it is. */
export const SESSION_COOKIE = 'ac_session';
