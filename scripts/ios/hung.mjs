// Afterclass — a command to the iPhone simulator that never came back (docs/IOS.md, the pictures).
// On GitHub's Mac one of some thousand hangs now and then and the next one works (Jan 2: one still of a hundred, a
// different one on two branches, and each failed an hour and a half of pictures).

/** Whether this is a command that ran out of its time, rather than one that failed or a fault in the app. */
export const hung = (error) => error?.code === 'ETIMEDOUT';

/**
 * Does `take`, and once more if the simulator hung in it. Only for what starts over from nothing each time. A second
 * hang, and anything else that goes wrong, is thrown as it came.
 */
export async function onceMoreIfHung(take, say = () => {}) {
  try {
    return await take();
  } catch (error) {
    if (!hung(error)) throw error;
    say();
    return take();
  }
}
