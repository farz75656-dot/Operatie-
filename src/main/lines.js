// Everything the assistant says on its own. Calm, short, a little dry. No cheerleading.
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function fill(s, v) {
  return s.replace(/\{(\w+)\}/g, (_, k) => (v[k] !== undefined && v[k] !== '' ? v[k] : ''));
}

const L = {
  greetMorning: ['Morning{name}. Fresh head, good time to do the hard thing first.', 'Good morning{name}. One focused block before the day gets loud?'],
  greetDay: ['Hey{name}. What are we working on?', 'Afternoon{name}. Pick one thing and give it a block.'],
  greetEvening: ['Evening{name}. A calm session before you switch off?', 'Good evening{name}. Let’s close the day with one solid round.'],
  greetNight: ['Late one{name}. Keep the rounds short and go to sleep after.', 'Night session. I’ll keep it quiet.'],
  start: [
    '{min} minutes on {task}. I’ll keep the noise out.',
    'Session started. {min} minutes, one thing: {task}.',
    'Locked in for {min} minutes. Phone away.',
    'Clock’s running. {task}, nothing else.'
  ],
  startNoTask: ['Locked in for {min} minutes. Pick one thing and stay with it.', 'Session started. {min} minutes of deep work.'],
  encourage: [
    'Still going. Good.',
    'If your mind drifted, just come back. That’s the whole skill.',
    'Steady pace. Keep it.',
    'Quick check: shoulders down, jaw loose, back to it.',
    'Drink some water when you reach a natural pause.',
    'This is the part that compounds.',
    'Stay with the hard bit. It usually clicks right after.',
    'Nothing else needs you right now.'
  ],
  half: ['Halfway. {left} minutes left.', 'Half done. The second half goes faster.'],
  five: ['Five minutes left. Finish the thought.', 'Last five minutes.'],
  one: ['One minute. Wrap it up.'],
  roundDone: ['Round complete. +{xp} XP. Take your break.', 'Done. +{xp} XP. Step away from the screen for a bit.', 'Round finished. +{xp} XP.'],
  breakTips: [
    'Look at something far away for twenty seconds.',
    'Stand up and stretch. Your back will thank you.',
    'Refill your water.',
    'Walk around for a minute. Fresh air if you can.',
    'Close your eyes and take five slow breaths.'
  ],
  breakEndsSoon: ['Break ends in 30 seconds.'],
  breakOver: ['Break’s over. Round {round} of {rounds}.', 'Back to it. Round {round}.'],
  breakOverManual: ['Break’s over. Start round {round} when you’re ready.'],
  planDone: ['Session complete. {minutes} focused minutes today. Well done.', 'That’s the full session. Good work today.'],
  endedEarly: ['Session ended. {min} focused minutes still count.', 'Stopped early. You got {min} minutes in.'],
  endedEarlyZero: ['Session ended. Try a shorter round next time, even 10 minutes works.', 'Ended. Want to try a 15-minute round instead?'],
  blockedSite: [
    '{site} is blocked until your session ends.',
    'Not now. {site} will still be there later.',
    'Blocked {site}. Back to {task}.'
  ],
  closedApp: ['Closed {app}. It’s not on your list.', '{app} closed. Stay on track.'],
  paused: ['Paused.'],
  resumed: ['Resumed.'],
  levelUp: ['Level {level}.', 'You reached level {level}.'],
  unlock: ['Unlocked: {item}. Change it on the Assistant page.'],
  achievement: ['Achievement unlocked: {item}.'],
  idle: ['Got 25 minutes? Start a round.', 'Your streak is waiting. One round keeps it alive.'],
  poke: ['Hi.', 'Still here.', 'Need something? Ask below.', 'Watching the clock for you.'],
  hardcoreStart: ['Strict session. No pausing, no exits. Let’s do it properly.']
};

function say(key, vars = {}) {
  const v = { ...vars };
  if (v.name) v.name = `, ${v.name}`;
  if (!v.task) v.task = 'your work';
  return fill(pick(L[key] || ['...']), v);
}

module.exports = { say, L };
