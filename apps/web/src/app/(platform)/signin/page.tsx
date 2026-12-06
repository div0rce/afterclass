import { headers } from 'next/headers';
import { COVERS } from '@/platform/covers';
import { lineup, loadGames } from '@/platform/games';
import { isPlatformHost } from '@/platform/host';
import { returnTo } from '@/platform/return-to';
import { SignIn } from '@/platform/sign-in';

export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The covers are the point of the page: one sign-in opens every one of them.
  const covers = lineup(loadGames(), 0).games.map((g) => ({ id: g.id, name: g.name, Art: COVERS[g.id]?.Art }));
  return (
    // The platform takes every school, so its hint names none; a campus host shows its own address format.
    <SignIn next={await returnTo(searchParams)} placeholder={isPlatformHost((await headers()).get('host')) ? 'you@school.edu' : 'netid@scarletmail.rutgers.edu'}>
      <ul className="ac-door-shelf" aria-label="Games your account works in">
        {covers.map(({ id, name, Art }) =>
          Art ? (
            <li key={id} title={name}>
              <Art />
            </li>
          ) : null,
        )}
      </ul>
    </SignIn>
  );
}
