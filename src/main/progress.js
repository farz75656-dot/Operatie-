// XP, levels, unlockables, achievements and streaks.

function needFor(level) { return 60 + 30 * (level - 1); } // XP to go from `level` to `level + 1`

function levelInfo(xp) {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= needFor(level)) { rest -= needFor(level); level++; }
  return { level, xpIn: rest, xpNeed: needFor(level) };
}

const UNLOCKS = [
  { id: 'indigo', type: 'color', name: 'Indigo', level: 1 },
  { id: 'mono', type: 'color', name: 'Mono', level: 1 },
  { id: 'none', type: 'effect', name: 'None', level: 1 },
  { id: 'ember', type: 'color', name: 'Ember', level: 2 },
  { id: 'ring', type: 'effect', name: 'Ring', level: 3 },
  { id: 'glacier', type: 'color', name: 'Glacier', level: 4 },
  { id: 'halo', type: 'effect', name: 'Halo', level: 5 },
  { id: 'rose', type: 'color', name: 'Rose', level: 6 },
  { id: 'orbit', type: 'effect', name: 'Orbit', level: 7 },
  { id: 'verdant', type: 'color', name: 'Verdant', level: 8 },
  { id: 'prism', type: 'effect', name: 'Prism', level: 9 },
  { id: 'solar', type: 'color', name: 'Solar', level: 10 },
  { id: 'nebula', type: 'color', name: 'Nebula', level: 12 },
  { id: 'aurora', type: 'color', name: 'Aurora', level: 15 }
];

const ACHIEVEMENTS = [
  { id: 'first', icon: '🔓', name: 'First Lock-In', desc: 'Finish your first focus round' },
  { id: 'hour', icon: '⚡', name: 'Hour of Power', desc: 'Focus 60 minutes in one day' },
  { id: 'marathon', icon: '🏃', name: 'Brain Marathon', desc: 'Focus 3 hours in one day' },
  { id: 'plan', icon: '🎮', name: 'Full Session', desc: 'Finish a session of 2+ rounds' },
  { id: 'zen', icon: '🧘', name: 'Pure Focus', desc: 'Finish 3+ rounds without one distraction' },
  { id: 'streak3', icon: '🔥', name: 'On Fire', desc: 'Study 3 days in a row' },
  { id: 'streak7', icon: '🚀', name: 'Unstoppable', desc: 'Study 7 days in a row' },
  { id: 'streak30', icon: '👑', name: 'Thirty', desc: 'Study 30 days in a row' },
  { id: 'bird', icon: '🐦', name: 'Early Bird', desc: 'Finish a round before 8:00' },
  { id: 'owl', icon: '🦉', name: 'Night Owl', desc: 'Finish a round after 22:00' },
  { id: 'wall', icon: '🛡️', name: 'Firewall', desc: 'Block 25 distractions' },
  { id: 'hardcore', icon: '💀', name: 'No Exit', desc: 'Finish a round in strict mode' },
  { id: 'ten', icon: '🕙', name: '10 Hour Club', desc: 'Focus 10 hours in total' },
  { id: 'fifty', icon: '🎓', name: 'Scholar', desc: 'Focus 50 hours in total' },
  { id: 'chat', icon: '💬', name: 'In Conversation', desc: 'Send your assistant 10 messages' },
  { id: 'lvl5', icon: '⭐', name: 'Level 5', desc: 'Reach level 5' },
  { id: 'lvl10', icon: '🌟', name: 'Level 10', desc: 'Reach level 10' }
];

function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function streakOf(days, now = new Date()) {
  const has = (d) => days[dayKey(d)] && days[dayKey(d)].r > 0;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!has(d)) d.setDate(d.getDate() - 1); // today not done yet: streak still alive
  let n = 0;
  while (has(d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

module.exports = { needFor, levelInfo, UNLOCKS, ACHIEVEMENTS, dayKey, streakOf };
