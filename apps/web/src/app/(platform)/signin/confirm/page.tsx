import { headers } from 'next/headers';
import { isPlatformHost } from '@quad/config';
import { ConfirmSignIn } from '@/platform/sign-in';

export const dynamic = 'force-dynamic';

export default async function ConfirmPage() {
  const fallback = isPlatformHost((await headers()).get('host')) ? '/' : '/canvas';
  return <ConfirmSignIn fallback={fallback} />;
}
