// RPS: a match in a bracket, on its clocks. Staff make the bracket and start it; two students are in it.
export async function intoPlay(t) {
  t.games({ rps: { enabled: true } });
  const [ana, ben, staff] = [await t.player(), await t.friend(0), await t.staff()];
  const post = async (who, path, data = {}) => {
    const res = await who.context.request.post(`${t.WEB}${path}`, { data });
    if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
    return res.json();
  };
  const { id } = await post(staff, '/api/v1/staff/rps/tournaments', { bestOf: 3 });
  for (const who of [ana, ben]) await post(who, `/api/v1/rps/tournaments/${id}/join`);
  await post(staff, `/api/v1/staff/rps/tournaments/${id}/start`);
  await t.go(ana.page, `${t.WEB}/rps/${id}`);
  await ana.page.locator('button[data-quit]').waitFor();
  return { page: ana.page, cost: 'This match goes to the other player.' };
}
