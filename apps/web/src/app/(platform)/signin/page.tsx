import { COVERS } from '@/platform/covers';
import { lineup, loadGames } from '@/platform/games';
import { returnTo } from '@/platform/return-to';
import { SignIn } from '@/platform/sign-in';

export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The covers are the point of the page: one sign-in opens every one of them.
  const covers = lineup(loadGames(), 0).games.map((g) => ({ id: g.id, name: g.name, Art: COVERS[g.id]?.Art }));
  return (
    <SignIn next={await returnTo(searchParams)}>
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
