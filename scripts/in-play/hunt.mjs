export const NO_ROUND = 'The Hunt is played out on campus: a tag found is kept, and no screen is on a clock.';

export async function visit(t) {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}/hunt`);
  return { page };
}
