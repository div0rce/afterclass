export const NO_ROUND = 'A vote in the bracket is kept the moment it is cast, and nothing is on a clock.';

export async function visit(t) {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}/bracket`);
  return { page };
}
