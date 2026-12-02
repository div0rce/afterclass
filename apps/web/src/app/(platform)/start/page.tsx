import { returnTo } from '@/platform/return-to';
import { Start } from '@/platform/start';

export const dynamic = 'force-dynamic';

export default async function StartPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Start next={await returnTo(searchParams)} />;
}
