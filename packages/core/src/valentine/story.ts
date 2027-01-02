// @quad/core — Valentine's story (docs/VALENTINE.md §3): one person, fourteen days, a scene a day. It opens
// with the two of you looking up on the campus bus and ends on the same seats, and how a player plays it is
// what they are matched on.
//
// It is written from two sides. What one side does for the other, the other side has done for them: on one
// they get sick, on the other you do. Every moment is a card of the bank, and each thing a player can do in
// it is a meaning ("close the gap") said for each side. The place of a meaning in its moment is the option the
// engine compares, so the same choice is the same answer whichever side it was made from, and the engine
// knows nothing about sides.
//
// Pure: the page plays a scene, the server checks and stores it whole, and both read this file. A line with
// `{n}` in it is given the name of whoever the player picked.
import type { Gender } from './matching.js';

export type Seat = 'on' | 'sat';
export const SEATS: readonly Seat[] = ['on', 'sat'];

/** Words that are the same from both sides, or one way for each: `on`, then `sat`. */
export type Line = string | readonly [on: string, sat: string];

/** How they take what you just did. `look` is before you have done anything. */
export type Mood = 'look' | 'smile' | 'grin' | 'laugh' | 'shy' | 'surprise' | 'flat' | 'smirk';

export interface Choice {
  /** What it means, the same from either side. */
  readonly means: string;
  /** The neutral wording a match is shown when both picked it (`bothLines`). */
  readonly told: string;
  readonly mood: Mood;
  /** 1 when it reaches out to them, 0 when it holds back. Neither is wrong: it decides how close you get, never who you are matched with. */
  readonly warm: 0 | 1;
  readonly say: Line;
  /** What happens next. Empty only where the scene ends on it. */
  readonly then: Line;
}

export interface Moment {
  /** The bank's card this moment answers. */
  readonly card: string;
  /** The neutral wording of the moment, for the bank and for a match. */
  readonly told: string;
  readonly at: Line;
  /** The same moment for a player who did something in particular earlier: the card, and the line for each meaning. */
  readonly after?: { readonly card: string; readonly says: Readonly<Record<string, Line>> };
  readonly choices: readonly Choice[];
}

/** Where a scene is. `apart` is two rooms at once: theirs and yours, over the phone. */
export type Place = 'bus' | 'apart' | 'lunch' | 'library' | 'diner' | 'dorm' | 'stop' | 'steps' | 'hall' | 'dormnight' | 'party' | 'roof' | 'lastbus';

/** How somebody texts. Each of the cast has one. */
export type Voice = 'loud' | 'dry' | 'soft';
export const VOICES: readonly Voice[] = ['loud', 'dry', 'soft'];

export interface Scene {
  /** 1 to 14: the day of the season it opens on. */
  readonly day: number;
  readonly name: string;
  readonly place: Place;
  /** The first is the day's key moment: the fourteen of them are the short version. */
  readonly moments: readonly Moment[];
  /** How the day closes when most of it reached out, and when most of it held back. The first and last day end their own way (`endOf`). */
  readonly ends?: readonly [close: string, far: string];
  /** What they text afterwards, in each voice. */
  readonly text: Readonly<Record<Voice, string>>;
}

const did = (means: string, told: string, mood: Mood, warm: 0 | 1, say: Line, then: Line = ''): Choice => ({ means, told, mood, warm, say, then });

const SCENES: readonly Omit<Scene, 'day'>[] = [
  {
    name: 'On the bus',
    place: 'bus',
    text: { loud: 'OK WHO WAS THAT. (it was you)', dry: 'you stare. it’s fine. i stared first', soft: 'i almost didn’t take that bus today' },
    moments: [
      {
        card: 'tempo',
        told: 'You look up. So do they.',
        at: ['Doors close. You look up. So do they.', 'They sit down across from you. You look up. So do they.'],
        choices: [
          did('calm', 'Hold the look', 'smile', 1, 'Hold the look', ['They don’t look away either.', 'Neither of you blinks.']),
          did('loud', 'Pull a face', 'laugh', 1, 'Pull a face', ['They snort. Half the bus turns around.', 'They pull a worse one.']),
          did('away', 'Look away, smiling', 'shy', 0, 'Look away, smiling', 'You look back. They’re still looking.'),
        ],
      },
      {
        card: 'ride-seat',
        told: 'A seat opens up beside you two.',
        at: ['The seat next to them opens up.', 'The seat next to you opens up. They saw it too.'],
        choices: [
          did('close', 'Close the gap', 'shy', 1, ['Slide over', 'Pat the seat'], ['They move their bag before you ask.', 'They cross the aisle in one step.']),
          did('stay', 'Stay put', 'smirk', 0, ['Stay here', 'Leave it'], ['The view is better from here.', 'They stay put. Still looking.']),
        ],
      },
      {
        card: 'ride-music',
        told: 'One of you has headphones on.',
        at: ['Their headphones are on. One side is slipping off.', 'Headphones on. They watch your foot tap.'],
        choices: [
          did('talk', 'Start talking', 'surprise', 1, ['Say hi', 'Take them off'], ['They take them off. All the way off.', '“Hi.” “Hi.” Good start.']),
          did('share', 'Share the song', 'grin', 1, ['Ask for a listen', 'Hold one side out'], 'You both know every word.'),
          did('quiet', 'Let it play', 'smile', 0, ['Let them listen', 'Keep listening'], ['Their foot taps. Now yours does.', 'Their foot starts tapping too.']),
        ],
      },
      {
        card: 'ride-turn',
        told: 'The bus takes a turn way too fast.',
        at: ['The bus takes the turn way too fast.', 'Hard turn. The whole bus leans.'],
        choices: [
          did('hold', 'Hold on', 'smile', 0, 'Grab the pole', 'They grab the same one.'),
          did('fall', 'Let it throw you', 'laugh', 1, 'Let it throw you', 'You land right next to them.'),
        ],
      },
      {
        card: 'ride-drop',
        told: 'A glove gets dropped.',
        at: ['They drop a glove. It lands on your shoe.', 'You drop a glove. It lands on their shoe.'],
        choices: [
          did('sweet', 'Be sweet about it', 'shy', 1, ['Hand it back', 'Say thank you'], ['“You just saved my whole hand.”', 'They hold it open so you can slip it on.']),
          did('tease', 'Tease a little', 'laugh', 1, ['Try it on', '“Finders keepers?”'], ['“Keep it. Looks better on you.”', 'It’s already on their hand.']),
          did('quiet', 'Get shy', 'smile', 0, ['Nudge it over', 'Grab it, look down'], ['They pick it up, smiling at the floor.', 'They noticed. They’re smiling.']),
        ],
      },
      {
        card: 'ride-last',
        told: 'Ten seconds left.',
        at: ['Ten seconds to your stop.', 'Ten seconds to your stop. They know it.'],
        choices: [
          did('number', 'Swap numbers', 'grin', 1, 'Swap numbers'),
          did('together', 'Get off together', 'surprise', 1, '“Get off with me?”'),
          did('wave', 'Wave goodbye', 'smile', 0, 'Wave goodbye'),
          did('past', 'Ride past the stop', 'laugh', 1, 'Ride past it'),
        ],
      },
    ],
  },
  {
    name: 'First text',
    place: 'apart',
    ends: ['They fell asleep on the phone.', 'Goodnight. You read it all again.'],
    text: { loud: 'GOOD MORNING BUS PERSON', dry: 'you snore. only facts here', soft: 'i slept really well, actually' },
    moments: [
      {
        card: 'text-first',
        told: 'The first text. 11:48 PM.',
        at: ['11:48 PM. “it’s me. from the bus.”', '11:48 PM. You’ve typed “it’s me” four times.'],
        choices: [
          did('now', 'Text right away', 'grin', 1, ['Answer in one second', 'Send it'], ['“that was fast.” Then a heart.', 'They answer in one second.']),
          did('wait', 'Wait a little', 'smirk', 0, ['Wait ten minutes', 'Wait ten minutes'], ['You last nine.', 'You last nine. You send it.']),
          did('joke', 'Open with a joke', 'laugh', 1, ['“who is this”', '“wrong bus?”'], '“very funny.” Then a photo of the bus.'),
        ],
      },
      {
        card: 'text-name',
        told: 'Saving them in your phone.',
        at: 'They need a name in your phone.',
        choices: [
          did('plain', 'Just their name', 'smile', 0, '{n}', 'You look at it twice.'),
          did('bus', 'A private joke', 'laugh', 1, 'Bus {n}', 'They ask. You show them. They love it.'),
          did('heart', 'Their name and a heart', 'shy', 1, '{n} and a heart', 'You delete the heart. You put it back.'),
        ],
      },
      {
        card: 'text-voice',
        told: '1 AM and still going.',
        at: '1 AM. Typing is too slow now.',
        choices: [
          did('call', 'Call', 'surprise', 1, 'Call them', 'They pick up whispering. Roommate’s asleep.'),
          did('voice', 'Send a voice note', 'shy', 1, 'Send a voice note', 'They play it three times. They tell you.'),
          did('type', 'Keep typing', 'smile', 0, 'Keep typing', 'Your thumbs hurt. You don’t stop.'),
        ],
      },
      {
        card: 'text-pic',
        told: '“Show me where you are.”',
        at: '“show me where you are right now.”',
        choices: [
          did('real', 'Show the real mess', 'laugh', 1, 'The real mess', '“ok same.” Theirs is worse.'),
          did('face', 'Send a bad selfie', 'grin', 1, 'A bad selfie', 'It’s your contact photo now.'),
          did('ceiling', 'Send the ceiling', 'smirk', 0, 'The ceiling', '“deep.” They send you theirs.'),
        ],
      },
      {
        card: 'text-end',
        told: 'Somebody has to say goodnight.',
        at: '2:14 AM. Somebody has to end this.',
        choices: [
          did('night', 'Say goodnight', 'smile', 0, '“night, {n}”', '“night.” Then three more texts.'),
          did('never', 'Fall asleep mid text', 'laugh', 1, 'Stay till you drop', 'You wake up to “did you die”'),
          did('plan', 'Make a plan first', 'grin', 1, '“see you tomorrow?”', '“same bus.” Not a question.'),
        ],
      },
    ],
  },
  {
    name: 'Lunch',
    place: 'lunch',
    ends: ['You two have a table now.', 'Lunch again. Probably.'],
    text: { loud: 'you owe me SO many fries', dry: 'my friends have questions. so do i', soft: 'you’re easy to sit with' },
    moments: [
      {
        card: 'crowd',
        told: 'A full table, or just you two.',
        at: ['They wave you over. Their whole table looks.', 'There they are, with a tray. Your whole table looks.'],
        choices: [
          did('join', 'Sit with everyone', 'grin', 1, ['Sit with all of them', 'Wave them over'], ['Somebody moves a backpack. You’re in.', 'They sit. Your friends get weird fast.']),
          did('two', 'Find a table for two', 'shy', 1, ['“Table for two?”', 'Go to them instead'], 'The small one by the window. It wobbles.'),
          did('later', 'Wave and keep walking', 'smirk', 0, 'Wave, keep walking', '“coward,” they text. They come find you.'),
        ],
      },
      {
        card: 'lunch-fries',
        told: 'They take one of your fries.',
        at: 'They take one of your fries. Eye contact.',
        choices: [
          did('share', 'Share the plate', 'smile', 1, 'Push the plate over', 'It belongs to both of you now.'),
          did('guard', 'Guard the fries', 'laugh', 0, '“Get your own.”', 'They take two more.'),
          did('trade', 'Take something back', 'smirk', 1, 'Take their cookie', 'Fair. They break it in half.'),
        ],
      },
      {
        card: 'lunch-ask',
        told: '“What are you here for? Really.”',
        at: '“So what are you here for? Like, really.”',
        choices: [
          did('true', 'Give the real answer', 'smile', 1, 'Give the real answer', 'They put their fork down to listen.'),
          did('major', 'Say your major', 'smirk', 0, 'Say your major', '“That’s what you’re taking. I asked why.”'),
          did('joke', 'Make them laugh', 'laugh', 1, '“The cookies.”', '“Respect.” They ask again later.'),
        ],
      },
      {
        card: 'lunch-friend',
        told: 'A friend sits down. “So THIS is the one.”',
        at: ['Their friend sits down. “So THIS is the bus one.”', 'Your friend sits down. “So THIS is the bus one.”'],
        choices: [
          did('own', 'Own it', 'shy', 1, ['“That’s me.”', '“Yep.”'], '{n} goes red. Properly red.'),
          did('dumb', 'Play dumb', 'smirk', 0, '“What bus?”', 'Nobody buys it. {n} kicks your shoe.'),
          did('ask', 'Let the friend tell it', 'surprise', 1, '“Tell it.”', 'The friend tells it better than it happened.'),
        ],
      },
      {
        card: 'lunch-go',
        told: 'Class starts in four minutes.',
        at: 'Their class is in four minutes. It’s ten away.',
        choices: [
          did('walk', 'Walk them there', 'grin', 1, 'Walk them there', 'You’re both late. Nobody hurries.'),
          did('skip', 'Skip class together', 'laugh', 1, '“Skip it.”', '“I can’t.” They sit back down.'),
          did('bye', 'Send them to class', 'smile', 0, '“Go. Run.”', 'They run. They turn around once.'),
        ],
      },
    ],
  },
  {
    name: 'Midnight, library',
    place: 'library',
    ends: ['You learned nothing. Great night.', 'You learned a lot. Mostly chemistry.'],
    text: { loud: 'WE ARE GOING TO PASS', dry: 'i read one page. it was your note', soft: 'that was the best boring night' },
    moments: [
      {
        card: 'study-for',
        told: 'Studying together at midnight.',
        at: ['Midnight. One free seat, and it’s across from them.', 'Midnight. They take the seat across from you.'],
        choices: [
          did('work', 'Actually study', 'smile', 0, 'Get to work', 'Forty minutes. Best silence of your week.'),
          did('talk', 'Talk instead', 'laugh', 1, 'Whisper something', 'The shushing starts at minute two.'),
          did('snacks', 'Leave for snacks', 'grin', 1, '“Vending machine?”', 'Two sodas. One bag. No studying.'),
        ],
      },
      {
        card: 'study-note',
        told: 'A note slides across the table.',
        at: ['A folded note slides over. “bored yet?”', 'You slide a note over. It comes back: “bored yet?”'],
        choices: [
          did('draw', 'Draw them', 'laugh', 1, 'Draw them', 'It’s bad. They keep it.'),
          did('never', 'Write something nice', 'shy', 1, 'Write “not with you”', 'They read it. They fold it very small.'),
          did('shh', 'Tell them to focus', 'smirk', 0, 'Write “shh”', 'They mouth it back at you.'),
        ],
      },
      {
        card: 'study-stuck',
        told: 'One of you is stuck.',
        at: ['They’ve been on one page for an hour.', 'You’ve been on one page for an hour. They see it.'],
        choices: [
          did('help', 'Work it out together', 'shy', 1, ['Pull your chair over', 'Ask for help'], 'Your shoulders touch. Problem six can wait.'),
          did('rest', 'Call it a night', 'grin', 1, 'Close the book', '“You’re a bad influence.” They’re smiling.'),
          did('alone', 'Leave it alone', 'smile', 0, ['Let them get it', 'Push through it'], ['They get it at 1 AM. You see it happen.', 'You get it at 1 AM. They see it happen.']),
        ],
      },
      {
        card: 'study-sleep',
        told: 'Somebody falls asleep on their notes.',
        at: ['They’re asleep on their notes.', 'You wake up on your notes. They’re still here.'],
        choices: [
          did('coat', 'Share a jacket', 'shy', 1, ['Lend them your jacket', 'Keep their jacket on'], ['They pretend they don’t notice.', '“Bring it back tomorrow.”']),
          did('tease', 'Tease about it', 'laugh', 1, ['Take a photo', '“Did I snore?”'], ['Your lock screen by morning.', 'They turn their phone around. Eleven photos.']),
          did('home', 'Time to go home', 'smile', 0, ['Wake them gently', 'Pack up'], ['“I wasn’t asleep.” Ink on one cheek.', 'There’s ink on your cheek. They don’t say.']),
        ],
      },
      {
        card: 'study-bet',
        told: '“If we pass, you owe me something.”',
        at: '“If we both pass, you owe me something.”',
        choices: [
          did('dinner', 'Bet dinner', 'grin', 1, '“Dinner.”', '“Twenty dollars max. I’m broke.”'),
          did('secret', 'Bet a secret', 'smirk', 1, '“A secret.”', '“Then I have to pass.”'),
          did('none', 'No bets', 'surprise', 0, '“I don’t bet.”', '“Then I’ll just ask you to dinner.”'),
        ],
      },
    ],
  },
  {
    name: 'Twenty dollars',
    place: 'diner',
    ends: ['Best twenty dollars ever spent.', 'Sixty cents left over.'],
    text: { loud: 'THAT WAS A DATE RIGHT', dry: 'for the record i’d have paid thirty', soft: 'i’m still thinking about what you told me' },
    moments: [
      {
        card: 'twenty',
        told: 'Twenty dollars. One night. Where to?',
        at: 'You both passed. Twenty dollars, one night.',
        choices: [
          did('diner', 'Diner at 2 AM', 'grin', 1, 'Diner at 2 AM', 'One booth. Two menus. Nobody else.'),
          did('cook', 'Cook at home, badly', 'laugh', 1, 'Cook, badly', 'The smoke alarm votes for the diner.'),
          did('walk', 'A long walk and snacks', 'smile', 1, 'Just walk', 'Two miles. Then your feet pick the diner.'),
          did('show', 'Cheap tickets to anything', 'surprise', 1, 'Cheapest tickets', 'Worst band ever. Then the diner.'),
        ],
      },
      {
        card: 'date-order',
        told: 'They can’t decide what to order.',
        at: 'They’ve read the menu three times. No decision.',
        choices: [
          did('order', 'Order for both', 'surprise', 1, 'Order for both', 'Pancakes, twice. You were right.'),
          did('wait', 'Wait it out', 'smile', 0, 'Let them read', '“Pancakes.” The first thing on it.'),
          did('half', 'Split two things', 'laugh', 1, '“Half and half?”', 'You both want the other half.'),
        ],
      },
      {
        card: 'date-phone',
        told: 'A phone buzzes on the table.',
        at: ['Their phone buzzes. They look at you.', 'Your phone buzzes. They look at you.'],
        choices: [
          did('away', 'Phones away', 'smirk', 1, 'Flip both phones over', 'First one to touch theirs pays.'),
          did('check', 'Check it, quickly', 'laugh', 0, ['“Check it.”', 'Check it'], 'It was a coupon.'),
          did('photo', 'One photo, then away', 'grin', 1, 'Take one photo', 'You both blinked. It’s a great photo.'),
        ],
      },
      {
        card: 'date-deep',
        told: '“Tell me something nobody here knows.”',
        at: '“Tell me something nobody here knows.”',
        choices: [
          did('real', 'Tell a real one', 'shy', 1, 'Tell them a real one', 'They don’t fix it. They just stay.'),
          did('silly', 'Tell a silly one', 'laugh', 1, 'Tell them a silly one', '“You WHAT?” The cook looks up.'),
          did('first', 'Ask them first', 'smile', 0, '“You first.”', 'They go first. It’s a real one.'),
        ],
      },
      {
        card: 'date-bill',
        told: 'The bill comes.',
        at: 'The bill. $19.40.',
        choices: [
          did('pay', 'Pay for it', 'grin', 1, 'Pay it', '“Next one’s mine.” So there’s a next one.'),
          did('split', 'Split it', 'smile', 0, 'Split it', '$9.70 each. They tip in coins.'),
          did('race', 'Fight over it', 'laugh', 1, 'Race them for it', 'You lose. They’re very fast.'),
        ],
      },
    ],
  },
  {
    name: 'The roommate',
    place: 'dormnight',
    ends: ['The roommate likes you two.', 'The roommate has questions.'],
    text: { loud: 'MY HOODIE?? ok it looks good on you', dry: 'the roommate rated you 8. high for them', soft: 'it’s too quiet in here now' },
    moments: [
      {
        card: 'space',
        told: 'Third night in a row together.',
        at: ['Third night this week in their room.', 'Third night this week they’re in your room.'],
        choices: [
          did('stay', 'Make it four', 'shy', 1, 'Make it four', 'There’s a second toothbrush now.'),
          did('alone', 'Keep a night alone', 'smile', 0, '“I need tomorrow alone.”', '“Good. Me too.” They mean it.'),
          did('crowd', 'Invite everybody', 'laugh', 1, 'Invite everybody', 'Nine people. One place to sit.'),
        ],
      },
      {
        card: 'room-mate',
        told: 'The roommate walks in.',
        at: ['Their roommate walks in. Stares. Sits down.', 'Your roommate walks in. Stares. Sits down.'],
        choices: [
          did('charm', 'Win them over', 'grin', 1, 'Offer your snacks', 'Approved. It took one bag of chips.'),
          did('excuse', 'Make a bad excuse', 'laugh', 1, '“We were studying.”', '“With no books?”'),
          did('out', 'Take it outside', 'smirk', 0, '“Want to walk?”', 'Shoes on in four seconds.'),
        ],
      },
      {
        card: 'room-look',
        told: 'A notebook is open on the desk.',
        at: ['Their notebook’s open. Your name’s in it.', 'Your notebook’s open. They’re right next to it.'],
        choices: [
          did('ask', 'Talk about it', 'shy', 1, ['“What’s this?”', '“You can read it.”'], ['They go red. They read it out loud.', 'They read it twice. They don’t joke.']),
          did('close', 'Leave it private', 'smile', 0, 'Close it', ['They saw you do that.', '“I saw nothing.” They saw it.']),
          did('joke', 'Turn it into a joke', 'laugh', 1, ['“Am I famous?”', '“That’s fiction.”'], ['“In this notebook, yes.”', '“Good. I like the main character.”']),
        ],
      },
      {
        card: 'room-hoodie',
        told: 'A borrowed hoodie.',
        at: ['You’re cold. Their hoodie’s on the chair.', 'They’re cold. Your hoodie’s on the chair.'],
        choices: [
          did('take', 'It changes owners', 'grin', 1, ['Put it on', 'Throw it to them'], 'It’s never going back.'),
          did('ask', 'Ask first', 'shy', 1, ['“Can I?”', '“Want it?”'], ['“You have to ask?”', '“I was waiting for that.”']),
          did('blanket', 'Get a blanket instead', 'smile', 0, 'Find a blanket', 'One blanket. Half each.'),
        ],
      },
      {
        card: 'room-lights',
        told: '2 AM. The roommate is snoring.',
        at: '2 AM. The roommate is snoring.',
        choices: [
          did('laugh', 'Try not to laugh', 'laugh', 1, 'Try not to laugh', 'You fail. A pillow hits you both.'),
          did('talk', 'Talk till three', 'smile', 1, 'Whisper till three', 'Siblings. First dogs. The worst haircut.'),
          did('home', 'Call it a night', 'shy', 0, ['Walk home', 'Walk them home'], ['Cold air. You’re smiling at nobody.', 'They wave from their door. Twice.']),
        ],
      },
    ],
  },
  {
    name: 'Rain',
    place: 'stop',
    ends: ['Your shoes are ruined. Worth it.', 'It’s still raining.'],
    text: { loud: 'MY SHOES ARE SQUEAKING IN LECTURE', dry: 'i own a bigger umbrella. i left it home on purpose', soft: 'i hope it rains tomorrow too' },
    moments: [
      {
        card: 'rain',
        told: 'Caught in the rain.',
        at: 'The sky opens. The bus stop’s across the field.',
        choices: [
          did('run', 'Run for it', 'laugh', 1, 'Run for it', 'Soaked anyway. Out of breath.'),
          did('walk', 'Walk in it', 'grin', 1, 'Walk. You’re wet already', 'They walk even slower than you.'),
          did('wait', 'Wait it out', 'shy', 0, 'Wait under a tree', 'It gets worse. You run in the end.'),
        ],
      },
      {
        card: 'rain-umbrella',
        told: 'One tiny umbrella.',
        at: ['They have one umbrella. It’s tiny.', 'You have one umbrella. It’s tiny.'],
        choices: [
          did('share', 'Squeeze under together', 'shy', 1, 'Squeeze in close', 'One dry shoulder each.'),
          did('give', 'Give it away', 'surprise', 1, '“You take it.”', '“Then nobody gets it.” They close it.'),
          did('bags', 'Save the laptops', 'laugh', 0, 'Cover the laptops', 'The laptops live.'),
        ],
      },
      {
        card: 'rain-bus',
        told: 'The bus comes. Nobody moves.',
        at: 'The bus is here. It’s warm. Nobody moves.',
        choices: [
          did('miss', 'Let the bus go', 'grin', 1, 'Let it go', 'The driver shakes their head at you two.'),
          did('minute', 'Ask for one more minute', 'smirk', 1, '“One more minute?”', '“I’ll give you ten.”'),
          did('get', 'Get on', 'smile', 0, 'Head for the door', 'It pulls away first. Ten more minutes.'),
        ],
      },
      {
        card: 'rain-kiss',
        told: 'The almost kiss.',
        at: 'It goes quiet. They’re very close.',
        choices: [
          did('lean', 'Lean in', 'shy', 1, 'Lean in', 'They were already halfway.'),
          did('ask', 'Ask first', 'grin', 1, '“Can I kiss you?”', '“Yes. Obviously. Yes.”'),
          did('wait', 'Not yet', 'smile', 0, 'Not yet', 'They hold on to your sleeve instead.'),
        ],
      },
      {
        card: 'rain-tell',
        told: 'Who hears about it first?',
        at: 'You get home. Who hears about this?',
        choices: [
          did('chat', 'Tell everyone', 'laugh', 1, 'The group chat, now', 'Forty-one messages by midnight.'),
          did('them', 'Tell only them', 'grin', 1, 'Only {n}', '“home?” “home.” “still wet.”'),
          did('nobody', 'Keep it', 'smile', 0, 'Nobody yet', 'You keep it for one whole day.'),
        ],
      },
    ],
  },
  {
    name: 'The ex',
    place: 'steps',
    ends: ['The ex never got a reply.', 'Nobody brought it up again.'],
    text: { loud: 'WHO still texts “hey stranger”', dry: 'you’re cute when you’re pretending not to care', soft: 'thank you for how you were today' },
    moments: [
      {
        card: 'ex-texted',
        told: 'An ex texts.',
        at: ['“My ex just texted me.” They show you.', 'Your ex just texted you. They saw the screen.'],
        choices: [
          did('read', 'Read it together', 'laugh', 1, ['“What’s it say?”', 'Show them the text'], '“hey stranger.” You both groan.'),
          did('trust', 'Say it, move on', 'smile', 1, ['“Thanks for telling me.”', '“It’s just my ex.”'], 'They nod. The phone goes away.'),
          did('block', 'Block them', 'smirk', 0, ['“Block them.”', 'Block them'], 'Done. It took two seconds.'),
        ],
      },
      {
        card: 'ex-friend',
        told: 'Can you stay friends with an ex?',
        at: '“Could you be friends with someone, after?”',
        choices: [
          did('yes', 'Yes, you can', 'smile', 1, '“I have been.”', 'They think about that for a while.'),
          did('no', 'Never', 'grin', 1, '“Never.”', '“Then this had better work.”'),
          did('depends', 'It depends', 'smirk', 0, '“Depends who.”', '“Good answer. Annoying answer.”'),
        ],
      },
      {
        card: 'jealous',
        told: 'A little jealous.',
        at: ['Someone from class hugs them for too long.', 'Someone from class hugs you. They’re watching.'],
        choices: [
          did('say', 'Say it out loud', 'grin', 1, ['“I hated that.”', '“You hated that.”'], ['“Good.” They take your hand.', '“A little.” They take your hand.']),
          did('joke', 'Turn it into a joke', 'laugh', 1, 'Hug them for longer', 'Much longer. People walk around you.'),
          did('quiet', 'Say nothing', 'flat', 0, 'Say nothing', ['“You went quiet.” They noticed.', 'They go quiet. You noticed.']),
        ],
      },
      {
        card: 'posts',
        told: 'Posting each other.',
        at: 'They want to post the photo. The good one.',
        choices: [
          did('post', 'Post it', 'grin', 1, '“Post it.”', 'Your phone buzzes for an hour.'),
          did('close', 'Just close friends', 'smirk', 1, '“Close friends only.”', 'Eleven people know. That’s plenty.'),
          did('private', 'Keep it private', 'shy', 0, '“Keep it for us.”', 'It’s their wallpaper instead.'),
        ],
      },
      {
        card: 'location',
        told: 'Sharing locations.',
        at: '“Should we share locations?”',
        choices: [
          did('on', 'Share it', 'shy', 1, 'Turn it on', 'Two dots. Same steps.'),
          did('bus', 'Only when it helps', 'laugh', 1, '“For the bus.”', '“Only the bus.” Sure.'),
          did('no', 'Rather just say', 'smile', 0, '“I’d rather tell you.”', '“Then tell me.” Fair.'),
        ],
      },
    ],
  },
  {
    name: 'The fight',
    place: 'hall',
    ends: ['First fight. Still here.', 'First fight. Almost over.'],
    text: { loud: 'i hate fighting with you. i’m bad at it', dry: 'noted: you’re right sometimes', soft: 'i’m glad you knocked' },
    moments: [
      {
        card: 'after-fight',
        told: 'The first fight. Now, or tomorrow?',
        at: ['They forgot. You waited an hour in the cold.', 'You forgot. They waited an hour in the cold.'],
        choices: [
          did('now', 'Talk it out tonight', 'flat', 1, 'Knock on their door', 'It opens. Nobody’s smiling.'),
          did('sleep', 'Sleep on it', 'flat', 0, 'Sleep on it', 'You don’t sleep. You knock at eight.'),
          did('write', 'Write it out', 'look', 1, 'Write it all down', 'One very long text. Then you knock.'),
        ],
      },
      {
        card: 'honesty',
        told: 'How you say the hard thing.',
        at: ['“Say it. Whatever it is.”', 'They’re waiting for you to start.'],
        choices: [
          did('straight', 'Say it straight', 'flat', 1, 'Say it straight', 'It lands. They don’t look away.'),
          did('soft', 'Say it gently', 'look', 1, 'Say it gently', 'It takes longer. They hear all of it.'),
          did('joke', 'Soften it with a joke', 'flat', 0, 'Try a joke', '“Not yet.” Too soon.'),
        ],
      },
      {
        card: 'sorry',
        told: 'After “I’m sorry.”',
        at: ['“I’m sorry. No excuse.”', '“I’m sorry. No excuse,” you say. They breathe out.'],
        choices: [
          did('hug', 'Let it go', 'shy', 1, 'Hug', 'A long one. The hall light clicks off.'),
          did('talk', 'Talk through what happened', 'look', 1, ['“What happened?”', 'Explain the whole day'], 'It makes sense. It still hurt.'),
          did('time', 'Take some time', 'flat', 0, ['“I need a day.”', '“Take a day.”'], ['“Ok. I’ll be here.”', '“One day.” They mean one.']),
        ],
      },
      {
        card: 'fight-rule',
        told: 'One rule for next time.',
        at: '“One rule for next time. You pick.”',
        choices: [
          did('same', 'Say it the same day', 'smile', 1, '“Say it the same day.”', '“Deal.” You shake on it. Very formal.'),
          did('food', 'Never fight hungry', 'laugh', 1, '“Never fight hungry.”', '“That was half of it, honestly.”'),
          did('cool', 'Cool off, then talk', 'smirk', 0, '“One hour. Then talk.”', '“An hour. I’ll set a timer.”'),
        ],
      },
      {
        card: 'fight-after',
        told: 'Right after a fight.',
        at: 'It’s late. It’s better. Now what?',
        choices: [
          did('eat', 'Get food', 'grin', 1, 'Find food', 'Cold fries on the floor. Perfect.'),
          did('stay', 'Stay close', 'shy', 1, 'Stay a while', 'Nobody talks. The good kind.'),
          did('home', 'Go home', 'smile', 0, 'Go home', '“night.” The first one in two days.'),
        ],
      },
    ],
  },
  {
    name: 'A bad day',
    place: 'dormnight',
    ends: ['Not such a bad day now.', 'Tomorrow’s better.'],
    text: { loud: 'you’re my favorite person today. don’t argue', dry: 'you’re alright. tell no one i said that', soft: 'i didn’t know how much i needed that' },
    moments: [
      {
        card: 'rough-day',
        told: '“bad day.” Two words, by text.',
        at: ['“bad day.” That’s the whole text.', 'Bad day. You text them exactly that.'],
        choices: [
          did('go', 'Be there in person', 'surprise', 1, ['Show up with food', '“come over?”'], ['They open the door in a blanket.', 'Six minutes. They brought fries.']),
          did('talk', 'Talk about it', 'smile', 1, ['“Tell me everything.”', 'Tell them everything'], 'It takes an hour. It gets smaller.'),
          did('dumb', 'Distract them', 'laugh', 0, ['Send something dumb', '“send me something dumb”'], 'A raccoon in a tiny hat. It helps.'),
        ],
      },
      {
        card: 'rough-cry',
        told: 'Somebody cries.',
        at: ['They’re crying. They’re laughing about it too.', 'You’re crying. You’re laughing about it too.'],
        choices: [
          did('hold', 'Hold on', 'shy', 1, 'Hold on to them', ['Your sleeve’s ruined. You don’t move.', 'Their sleeve’s ruined. They don’t move.']),
          did('tissue', 'Get practical', 'laugh', 1, 'Look for tissues', 'There are none. A clean sock, then.'),
          did('minute', 'Give it a minute', 'smile', 0, 'Give it a minute', 'Nobody says anything. It passes.'),
        ],
      },
      {
        card: 'rough-fix',
        told: '“Should I just quit?”',
        at: ['“Should I just quit?”', '“I should just quit,” you say.'],
        choices: [
          did('plan', 'Make a plan', 'smile', 1, ['Make a plan with them', 'Ask for a plan'], 'Three steps, on a napkin. Doable.'),
          did('listen', 'Just listen', 'look', 1, ['“What do you want?”', 'Say it all out loud'], ['They knew the answer already.', 'You knew the answer already.']),
          did('later', 'Not tonight', 'laugh', 0, '“Ask me after pizza.”', 'After pizza, nobody asks.'),
        ],
      },
      {
        card: 'rough-song',
        told: 'A song for a bad day.',
        at: 'They put a song on. Low.',
        after: { card: 'ride-music', says: { share: 'They put on the song from the bus.', quiet: 'They put on the song you never heard. This one.', talk: 'They put on what was playing on the bus.' } },
        choices: [
          did('sing', 'Sing along, badly', 'laugh', 1, 'Sing it badly', 'Somebody bangs on the wall.'),
          did('dance', 'Dance to it', 'grin', 1, 'Dance in socks', 'Somebody steps on somebody. Twice.'),
          did('still', 'Just listen', 'smile', 0, 'Lie there and listen', 'You play it four times.'),
        ],
      },
      {
        card: 'rough-thanks',
        told: 'Saying thank you.',
        at: ['“You didn’t have to do any of this.”', 'They’re leaving. You want to thank them.'],
        choices: [
          did('say', 'Say it plainly', 'shy', 1, ['“I wanted to.”', 'Just say it'], 'They look at you a second too long.'),
          did('note', 'Leave a note', 'grin', 1, ['Leave them a note', 'Put a note in their bag'], 'It’s on their wall by morning.'),
          did('shrug', 'Play it down', 'smirk', 0, ['“You’d do it for me.”', '“You’re ok, you know.”'], ['They would.', '“Wow. High praise.”']),
        ],
      },
    ],
  },
  {
    name: 'Sick day',
    place: 'dorm',
    ends: ['Nobody left the blanket all day.', 'All better. Mostly.'],
    text: { loud: 'THE SOUP. i’ll never recover from the soup', dry: 'you look good with a fever. weird', soft: 'nobody’s ever made me soup before' },
    moments: [
      {
        card: 'sick',
        told: 'Somebody gets sick.',
        at: ['They have a fever. And a midterm Friday.', 'You have a fever. And a midterm Friday.'],
        choices: [
          did('care', 'Stay all day', 'grin', 1, ['Move in for the day', 'Let them stay'], 'Soup, tea, and a list. There’s a list.'),
          did('door', 'Leave soup at the door', 'laugh', 1, ['Leave soup at the door', '“Leave it at the door.”'], ['“I can hear you out there. Come in.”', '“I can hear you coughing. I’m coming in.”']),
          did('sleep', 'Let them sleep', 'smile', 0, ['Let them sleep', 'Just sleep'], ['They wake up at four. You’re back.', 'You wake up at four. They’re here.']),
        ],
      },
      {
        card: 'sick-soup',
        told: 'The homemade soup is terrible.',
        at: ['You made the soup. It’s terrible.', 'They made the soup. It’s terrible.'],
        choices: [
          did('honest', 'Say it’s bad', 'laugh', 1, ['“It’s bad. I know.”', '“This is awful.”'], ['“The worst.” They finish it.', 'They taste it. They agree.']),
          did('lie', 'Say it’s great', 'smirk', 1, ['“Family recipe.”', '“It’s so good.”'], ['“Is your family ok?”', 'They know. They pour you more.']),
          did('order', 'Order real soup', 'smile', 0, 'Order real soup', 'Twelve minutes. Much better.'),
        ],
      },
      {
        card: 'sick-watch',
        told: 'What to watch all day.',
        at: '“You pick. All day. No veto.”',
        choices: [
          did('bad', 'Something terrible', 'laugh', 1, 'The worst movie on there', 'You both guess the ending in a minute.'),
          did('old', 'An old favorite', 'shy', 1, 'The one you know by heart', 'You say the lines. They watch you.'),
          did('calm', 'Something calm', 'smile', 0, 'Penguins', 'Asleep before the first penguin.'),
        ],
      },
      {
        card: 'sick-mom',
        told: 'Meeting the family by accident.',
        at: ['Their mom’s on video, waving at you.', 'Your mom’s on video, waving at them.'],
        choices: [
          did('hi', 'Say hi', 'surprise', 1, ['Say hi', 'Turn the camera'], '“The one from the BUS?”'),
          did('hide', 'Hide', 'laugh', 0, ['Duck', 'Flip the phone'], '“I can see a foot.”'),
          did('recipe', 'Ask for the recipe', 'grin', 1, 'Ask for a soup recipe', 'Twenty minutes later, they’re still talking.'),
        ],
      },
      {
        card: 'sick-both',
        told: 'Now you’re both sick.',
        at: 'Two days later you’re both sick. Obviously.',
        choices: [
          did('worth', 'Worth it', 'laugh', 1, '“Worth it.”', 'They cough. It was a laugh.'),
          did('blame', 'Blame them', 'smirk', 0, '“This is your fault.”', '“You could’ve run.” True.'),
          did('share', 'Be sick together', 'shy', 1, 'Share the blanket', 'Two people. One box of tissues.'),
        ],
      },
    ],
  },
  {
    name: 'The party',
    place: 'party',
    ends: ['You missed the last song. On purpose.', 'Home by one. Not bad.'],
    text: { loud: 'MY EARS ARE STILL RINGING. good night', dry: 'you can’t dance. never stop', soft: 'i liked how you said my name to people' },
    moments: [
      {
        card: 'night',
        told: 'Friday night.',
        at: 'Friday. There’s a party. There’s also a couch.',
        choices: [
          did('out', 'Night out', 'grin', 1, 'Party', 'It’s loud. They find you in a minute.'),
          did('in', 'Night in', 'shy', 1, 'Couch', 'You last an hour. You hear the bass. You go.'),
          did('hour', 'One hour, then home', 'laugh', 0, '“One hour. Then home.”', 'It’s been three.'),
        ],
      },
      {
        card: 'party-intro',
        told: '“And this is?”',
        at: '“And this is?” says someone. {n} looks at you.',
        choices: [
          did('with', 'Say you’re together', 'shy', 1, '“I’m with {n}.”', 'They grin at the floor.'),
          did('name', 'Just say your name', 'surprise', 0, 'Say your name', '“They’re with me,” says {n}.'),
          did('bus', 'Tell the story', 'laugh', 1, '“We met on a bus.”', '{n} tells the rest. It’s longer now.'),
        ],
      },
      {
        card: 'party-dance',
        told: 'Their song comes on.',
        at: 'It’s their song. They hold out a hand.',
        choices: [
          did('dance', 'Dance', 'laugh', 1, 'Take it', 'You’re both terrible. Nobody’s looking.'),
          did('slow', 'Slow dance to a fast song', 'shy', 1, 'Pull them in', 'It’s a fast song. You go slow anyway.'),
          did('watch', 'Watch them dance', 'grin', 0, '“Show me.”', 'They dance. At you. Specifically.'),
        ],
      },
      {
        card: 'party-leave',
        told: 'One of you wants to go home.',
        at: ['They’re done. It’s only eleven.', 'You’re done. It’s only eleven.'],
        choices: [
          did('go', 'Leave together', 'smile', 1, 'Leave together', 'You take the long way.'),
          did('song', 'One more song', 'laugh', 1, '“One more song.”', 'It’s four more songs.'),
          did('split', 'Go separately', 'shy', 0, ['“Text me from home.”', '“Stay. I’ll text you.”'], ['“home.” Then: “it’s quiet here.”', '“home yet?” It’s been four minutes.']),
        ],
      },
      {
        card: 'party-word',
        told: '“So what are we?”',
        at: 'Outside, on the curb. “So what are we?”',
        choices: [
          did('say', 'Say it', 'shy', 1, '“Yours, I think.”', 'They say it back. Louder.'),
          did('this', 'No label yet', 'grin', 1, '“This. More of this.”', '“I can do more of this.”'),
          did('ask', 'Ask them', 'smirk', 0, '“What do you want?”', '“Ask me on the last bus.”'),
        ],
      },
    ],
  },
  {
    name: 'The offer',
    place: 'roof',
    ends: ['Three months isn’t that long.', 'Nobody’s booked anything yet.'],
    text: { loud: 'i looked up flights. don’t be mad', dry: '2,000 miles is like nine bus rides', soft: 'can we take the long bus tomorrow' },
    moments: [
      {
        card: 'would-move',
        told: 'A summer job, 2,000 miles away.',
        at: ['They got the summer job. It’s 2,000 miles away.', 'You got the summer job. It’s 2,000 miles away.'],
        choices: [
          did('go', 'Take it', 'smile', 1, ['“You have to go.”', '“I have to go.”'], ['They needed to hear it. They hate it.', '“You do.” It takes them a second.']),
          did('stay', 'Stay', 'shy', 1, ['“I want you to stay.”', '“I want to stay.”'], 'Nobody talks for a whole minute.'),
          did('figure', 'Figure it out', 'grin', 0, '“We’ll figure it out.”', '“We.” They say it again. “We.”'),
        ],
      },
      {
        card: 'plan-far',
        told: 'Three months apart.',
        at: '“Three months. How would we even do it?”',
        choices: [
          did('call', 'Call every night', 'laugh', 1, 'Call every night', '“Even Tuesdays?” Even Tuesdays.'),
          did('visit', 'One big visit', 'grin', 1, 'Book one visit now', 'They already have the tab open.'),
          did('loose', 'See how it goes', 'smile', 0, 'See how it goes', '“Ok.” They’re counting the days already.'),
        ],
      },
      {
        card: 'five-year-plan',
        told: 'Where are you in five years?',
        at: '“Where are you in five years?”',
        choices: [
          did('list', 'There’s a plan', 'laugh', 1, 'Show them the plan', '“There’s a SPREADSHEET?”'),
          did('trains', 'A rough idea', 'smile', 1, '“Somewhere with trains.”', '“I like trains.”'),
          did('idk', 'No idea', 'grin', 0, '“No idea.”', '“Great. Me neither.” They lean in.'),
        ],
      },
      {
        card: 'hard-truth',
        told: 'The truth, even when it stings.',
        at: '“Tell me one thing I should work on.”',
        choices: [
          did('say', 'Tell them', 'surprise', 1, 'Tell them', '“Ouch. Yes.” They write it down.'),
          did('wrap', 'Wrap it nicely', 'laugh', 1, 'One nice thing first', '“That was two nice things.”'),
          did('none', 'Say nothing', 'smirk', 0, '“Nothing.”', '“Liar.” Still smiling.'),
        ],
      },
      {
        card: 'plan-keep',
        told: 'Something to keep.',
        at: '“Keep something of mine. For the summer.”',
        after: { card: 'ride-drop', says: { tease: '“Keep something of mine. Not just the glove.”' } },
        choices: [
          did('wear', 'Something to wear', 'grin', 1, 'The hoodie', 'It was already yours.'),
          did('note', 'Something written', 'shy', 1, 'The note from the library', 'They go quiet. They kept it too.'),
          did('none', 'Nothing. You’ll remember', 'smile', 0, '“I’ll remember.”', '“You’d better.”'),
        ],
      },
    ],
  },
  {
    name: 'The last bus',
    place: 'lastbus',
    text: { loud: 'FOURTEEN DAYS. FOURTEEN', dry: 'not bad for a stranger on a bus', soft: 'i’d get on that bus again every time' },
    moments: [
      {
        card: 'pace',
        told: 'Slow burn, or all in.',
        at: 'The last bus of the night. Your seats.',
        choices: [
          did('slow', 'Slow burn', 'smile', 0, 'Take it slow', 'No rush. It’s a long route.'),
          did('all', 'All in', 'grin', 1, 'Take their hand', 'They were about to take yours.'),
        ],
      },
      {
        card: 'last-first',
        told: '“What did you think? The first time.”',
        at: '“What did you think? The first time.”',
        after: { card: 'tempo', says: { calm: '“You stared at me for a whole stop. Why?”', loud: '“You pulled a face at me. Day one. Why?”', away: '“You looked away. Day one. Why?”' } },
        choices: [
          did('true', 'Say the true thing', 'shy', 1, '“I hoped you’d look up.”', '“I’d been looking for two stops.”'),
          did('joke', 'Make a joke', 'laugh', 1, '“You had my seat.”', '“It was MY seat.”'),
          did('look', 'Just look at them', 'smile', 0, 'Just look at them', 'The same look. The same seats.'),
        ],
      },
      {
        card: 'volume',
        told: 'How do you say it when it’s real?',
        at: '“How do you say it? When it’s real.”',
        choices: [
          did('loud', 'Out loud, in public', 'laugh', 1, 'Say it to the whole bus', 'The back row claps.'),
          did('quiet', 'Quietly, just to them', 'shy', 1, 'Say it so only they hear', 'They heard.'),
          did('show', 'Show it instead', 'smile', 0, 'Show it, don’t say it', 'You fix their collar. They get it.'),
        ],
      },
      {
        card: 'after',
        told: 'If it ends, then what?',
        at: '“If this ends. Friends after?”',
        choices: [
          did('friends', 'Stay friends', 'smile', 1, '“Always.”', '“Ok. Then I’m not scared.”'),
          did('clean', 'Clean break', 'look', 0, '“Clean break.”', '“Honest. Ok.” They mean it.'),
          did('wont', 'It won’t end', 'grin', 1, '“It won’t end.”', '“That’s not an answer.” They like it.'),
        ],
      },
      {
        card: 'last-ask',
        told: 'Last stop. The doors open.',
        at: 'Last stop. The doors open.',
        choices: [
          did('official', 'Make it official', 'surprise', 1, '“Be mine?”'),
          did('tomorrow', 'Same time tomorrow', 'smile', 0, '“Same time tomorrow?”'),
          did('loop', 'Stay on the bus', 'laugh', 1, 'Stay on the bus'),
          did('friends', 'Just friends', 'grin', 0, '“Friends?”'),
        ],
      },
    ],
  },
];

/** The fourteen scenes, in the order they are played. */
export const STORY: readonly Scene[] = SCENES.map((s, i) => ({ ...s, day: i + 1 }));

const BY_CARD = new Map(STORY.flatMap((scene) => scene.moments.map((moment) => [moment.card, { scene, moment }] as const)));
export const momentOf = (card: string): { readonly scene: Scene; readonly moment: Moment } | undefined => BY_CARD.get(card);

/** The option of a moment that means `means`: the same number from either side. -1 for a meaning it does not have. */
export const optionOf = (moment: Moment, means: string): number => moment.choices.findIndex((c) => c.means === means);

/** A line as one side of the story reads it, with the name of whoever they picked in it. */
export const read = (line: Line, seat: Seat, name: string): string => (typeof line === 'string' ? line : line[seat === 'on' ? 0 : 1]).replaceAll('{n}', name);

type Given = Readonly<Record<string, number>>;

/** What a player did in a moment, by its meaning; null where they have not been. */
const meant = (card: string, answers: Given): string | null => BY_CARD.get(card)?.moment.choices[answers[card] ?? -1]?.means ?? null;

/** How a moment opens for a player: in its own words, or in ones that remember what they did earlier. */
export function opening(moment: Moment, answers: Given): Line {
  const before = moment.after ? meant(moment.after.card, answers) : null;
  return (before !== null && moment.after?.says[before]) || moment.at;
}

// ---- Who it is with ----

export interface Cast {
  readonly id: string;
  readonly name: string;
  readonly gender: Gender;
  readonly voice: Voice;
  /** What you can tell from across the aisle. */
  readonly hint: string;
}

/**
 * The nine people a player can look up at, three for each answer to "I am into". Drawn for this story and
 * nobody real. A player's pick is stored as the place in this list, so its order never changes.
 */
export const CAST: readonly Cast[] = [
  { id: 'lena', name: 'Lena', gender: 'woman', voice: 'dry', hint: 'Reads the last page first.' },
  { id: 'mina', name: 'Mina', gender: 'woman', voice: 'loud', hint: 'Laughs before the joke ends.' },
  { id: 'talia', name: 'Talia', gender: 'woman', voice: 'soft', hint: 'Knows the driver’s name.' },
  { id: 'cole', name: 'Cole', gender: 'man', voice: 'soft', hint: 'Gives up his seat every time.' },
  { id: 'dre', name: 'Dre', gender: 'man', voice: 'loud', hint: 'Knows everyone on this bus.' },
  { id: 'arjun', name: 'Arjun', gender: 'man', voice: 'dry', hint: 'Already on his third coffee.' },
  { id: 'ari', name: 'Ari', gender: 'nonbinary', voice: 'dry', hint: 'Draws strangers on receipts.' },
  { id: 'remy', name: 'Remy', gender: 'nonbinary', voice: 'loud', hint: 'Sings along. Out loud.' },
  { id: 'juno', name: 'Juno', gender: 'nonbinary', voice: 'soft', hint: 'Always has a spare pen.' },
];

/** Where a player's pick is kept, beside their answers. It is no card: the engine does not know it and a match is never shown it. */
export const WHO = 'who';
export const isWho = (raw: unknown): raw is number => typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < CAST.length;
/** Who a player's story is with, once they have picked. */
export const castOf = (answers: Given): Cast | null => CAST[answers[WHO] ?? -1] ?? null;
/** Everybody who fits who a player said they are into. */
export const castFor = (into: readonly Gender[]): readonly Cast[] => CAST.filter((c) => into.includes(c.gender));

// ---- How a day ends ----

/** The first day's four ways off the bus, and the last day's four. */
export type Ending = 'together' | 'number' | 'wave' | 'missed' | 'official' | 'tomorrow' | 'loop' | 'friends';
export interface Ended {
  /** Null on the days between, which end in words alone. */
  readonly ending: Ending | null;
  readonly line: string;
  /** What decided it or what comes of it, in a sentence. Empty on the days between. */
  readonly why: string;
}

/** How many of the first day's moments before the last reached out, for them to get off with you, and to hand over a number. */
export const TOGETHER_AT = 4;
export const NUMBER_AT = 2;

const ENDED: Readonly<Record<Ending, readonly [line: string, why: string]>> = {
  together: ['You got off together.', 'Neither of you knows where you’re going.'],
  number: ['You got a number.', 'It’s already buzzing.'],
  wave: ['A wave through the window.', 'And a number, written backwards on the glass.'],
  missed: ['You missed your stop.', 'So did they. You swap numbers at the last one.'],
  official: ['You’re together.', 'They said it before you finished asking.'],
  tomorrow: ['Same time tomorrow.', 'And the day after that.'],
  loop: ['You stay on.', 'The driver turns the lights off and says nothing.'],
  friends: ['Friends. The real kind.', 'They save you a seat every morning.'],
};

/** Whether a whole scene was sent: one real option for each of its moments, in order. */
export function isScene(scene: Scene, picks: unknown): picks is readonly number[] {
  return Array.isArray(picks) && picks.length === scene.moments.length && scene.moments.every((m, i) => Number.isInteger(picks[i]) && (picks[i] as number) >= 0 && (picks[i] as number) < m.choices.length);
}

/** A scene as the answers it gives, by card. */
export const sceneAnswers = (scene: Scene, picks: readonly number[]): Readonly<Record<string, number>> => Object.fromEntries(scene.moments.map((m, i) => [m.card, picks[i]!]));

/** The cards only the scene itself can answer: every one but its key moment, which the short version asks too. */
export const sceneOnly = (scene: Scene): readonly string[] => scene.moments.slice(1).map((m) => m.card);

/** How many of these moments reached out. */
const warmth = (scene: Scene, picks: readonly number[]): number => picks.reduce((sum, option, i) => sum + (scene.moments[i]?.choices[option]?.warm ?? 0), 0);

/** Hearts on the meter, of `HEARTS`: how much of the whole story has reached out so far. The first time it does is the first heart, and it only ever goes up. */
export const HEARTS = 10;
const MOST = STORY.reduce((sum, s) => sum + s.moments.filter((m) => m.choices.some((c) => c.warm === 1)).length, 0);
export function heartsOf(answers: Given): number {
  let warm = 0;
  for (const [card, { moment }] of BY_CARD) warm += moment.choices[answers[card] ?? -1]?.warm ?? 0;
  return Math.min(HEARTS, Math.ceil(Math.max(0, (warm * HEARTS) / MOST - 1e-9)));
}

/** The share of everything a player has done that reached out, from 0 to 1. */
function closeness(answers: Given): number {
  let [warm, all] = [0, 0];
  for (const [card, { moment }] of BY_CARD) {
    const choice = moment.choices[answers[card] ?? -1];
    if (!choice) continue;
    all += 1;
    warm += choice.warm;
  }
  return all === 0 ? 0 : warm / all;
}

/**
 * How a scene ends; null while it has moments left. The first day gives what its last moment asked for when
 * enough came before it. The last day does too, and there it is the whole story that decides (`answers`).
 */
export function endOf(scene: Scene, picks: readonly number[], answers: Given = {}): Ended | null {
  if (!isScene(scene, picks)) return null;
  const close = warmth(scene, picks);
  if (scene.ends) return { ending: null, line: scene.ends[close * 2 > picks.length ? 0 : 1], why: '' };
  const ended = (ending: Ending, why = ENDED[ending][1]): Ended => ({ ending, line: ENDED[ending][0], why });
  const last = scene.moments[scene.moments.length - 1]!.choices[picks[picks.length - 1]!]!;
  if (scene.day === 1) {
    const before = close - last.warm;
    if (last.means === 'past') return ended('missed');
    if (last.means === 'wave') return ended('wave');
    if (before < NUMBER_AT) return ended('wave', 'You ask at the doors. They write it on the glass.');
    if (last.means === 'together' && before < TOGETHER_AT) return ended('number', '“I have class. But here.”');
    return ended(last.means === 'together' ? 'together' : 'number');
  }
  if (last.means === 'official' && closeness({ ...answers, ...sceneAnswers(scene, picks) }) < 0.5) return ended('tomorrow', '“Ask me again tomorrow.” They’re smiling.');
  return ended(last.means as Ending);
}

/** Which side a player's story is told from: half of them each, the same every time they ask, and decided by nothing else about them. */
export function seatOf(userId: string, season: number): Seat {
  let h = 0x811c9dc5;
  for (const c of `${season}:${userId}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  // Stirred once more: on its own this hash leans to one side for ids that differ only at the end.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) & 1) === 0 ? 'on' : 'sat';
}
export const otherSeat = (seat: Seat): Seat => (seat === 'on' ? 'sat' : 'on');
