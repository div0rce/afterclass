// The one party room the room's ten games are played in (docs/PARTY.md): the player every game is tried as
// opens it, three friends sit down, and the host starts each game through the API, as the key on the table
// does. Four phones are enough for the largest of the ten.
export async function room(t) {
  if (t.shared.room) return t.shared.room;
  const host = await t.player();
  const friends = [await t.friend(0), await t.friend(1), await t.friend(2)];
  await t.go(host.page, `${t.WEB}/party`);
  await host.page.getByRole('button', { name: 'Open a room' }).click();
  await host.page.waitForURL(/\/party\/[A-Z]{4}$/);
  const code = new URL(host.page.url()).pathname.split('/').pop();
  for (const friend of friends) {
    await t.go(friend.page, `${t.WEB}/party/${code}`);
    await friend.page.getByRole('button', { name: 'Sit down' }).click();
    await friend.page.locator('.pty-qr').waitFor();
  }
  await t.until(() => host.page.locator('.pty-seat:not([data-empty])').count(), (n) => n === 4);
  const send = async (what, data = {}) => {
    const res = await host.context.request.post(`${t.WEB}/api/v1/party/rooms/${code}/${what}`, { data });
    if (!res.ok()) throw new Error(`party ${what}: ${res.status()} ${await res.text()}`);
  };
  t.shared.room = { code, host, friends, send };
  return t.shared.room;
}

/** Start `game` in the room. The host's phone is the page: its menu holds End game as well as Leave. */
export async function play(t, game) {
  const { host, send } = await room(t);
  await send('start', { game });
  await host.page.locator('.pty-play').waitFor();
  return {
    page: host.page,
    // The room's own menu is the way out, and Back opens it. Its two keys ask, each with what it costs.
    way: 'menu',
    quit: async ({ say }) => {
      await host.page.locator('button.pty-menu[data-quit]').click();
      const menu = host.page.locator('dialog.pty-ask[open]');
      say('the menu holds both ways out', (await menu.getByRole('button', { name: 'End game', exact: true }).count()) === 1 && (await menu.getByRole('button', { name: 'Leave', exact: true }).count()) === 1);
      await menu.getByRole('button', { name: 'End game', exact: true }).click();
      const ask = host.page.locator('dialog[data-quit-ask][open]');
      await ask.waitFor();
      say('ending the game for the room asks first, and says so', (await t.text(ask.locator('p'))) === 'The game ends for everyone here.');
      await ask.locator('[data-quit-yes]').click();
    },
  };
}
