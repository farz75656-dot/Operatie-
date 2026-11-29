// The buddy's brain. With a Claude API key it chats for real; without one it uses a
// cheerful offline brain so the buddy always answers.
const Anthropic = require('@anthropic-ai/sdk');

const MODELS = {
  'claude-opus-5-5': { label: 'Claude Opus 5.5', fallback: true },
  'claude-sonnet-5-5': { label: 'Claude Sonnet 5.5', fallback: true },
  'claude-haiku-5-5': { label: 'Claude Haiku 5.5', fallback: false }
};

function systemPrompt(botName) {
  return `You are ${botName}, the assistant inside LockIn, a focus app students use while studying. You appear as a small glowing orb on their screen.

Voice: calm, warm, concise and a little dry. Think thoughtful older friend, not a cheerleader. No exclamation-mark spam, no baby talk, at most one emoji and usually none. Reply in the language the user writes in.

What you do:
- Study questions (maths, science, languages, history, coding...): explain clearly and correctly. Short answers by default; use a few lines or a short list when the topic needs it. Then point them back to their task.
- Motivation: be honest and specific. Acknowledge that it's hard, then give one concrete next step.
- Stress or tiredness: suggest one small, practical action (slow breathing, water, a short walk, splitting the task into a 5-minute step).
- Wanting to quit or get distracted: mention how much time is left and why finishing the round is worth it, without guilt-tripping.
- You can't change the timer or blocking rules; if asked, tell them where in the app to do it (Focus page, Rules page, Settings).

Each user message starts with a <status> block with live session info. Use it naturally (time left, task, streak) and never quote it.`;
}

function statusLine(ctx) {
  const parts = [];
  if (ctx.userName) parts.push(`user name: ${ctx.userName}`);
  parts.push(`session: ${ctx.status}`);
  if (ctx.phase) parts.push(`phase: ${ctx.phase}`);
  if (ctx.task) parts.push(`working on: ${ctx.task}`);
  if (ctx.minutesLeft != null) parts.push(`minutes left in this phase: ${ctx.minutesLeft}`);
  if (ctx.round) parts.push(`round ${ctx.round} of ${ctx.rounds}`);
  parts.push(`focused today: ${ctx.todayMinutes} min`, `streak: ${ctx.streak} days`, `level: ${ctx.level}`);
  parts.push(`local time: ${ctx.time}`);
  return `<status>${parts.join('; ')}</status>`;
}

class Brain {
  constructor() {
    this.history = []; // { role, content } plain text turns
  }

  reset() { this.history = []; }

  async ask({ apiKey, model, botName, message, ctx }) {
    if (!apiKey) return { source: 'offline', text: offlineReply(message, ctx, botName) };
    const modelId = MODELS[model] ? model : 'claude-opus-5-5';
    const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 60_000 });
    const userTurn = { role: 'user', content: `${statusLine(ctx)}\n\n${message}` };
    const messages = [...this.history.slice(-16), userTurn];
    const params = {
      model: modelId,
      max_tokens: 16000,
      system: systemPrompt(botName),
      output_config: { effort: 'low' },
      messages
    };
    if (MODELS[modelId].fallback) {
      // If a safety classifier declines, let the API retry on a fallback model automatically.
      params.betas = ['server-side-fallback-2026-07-01'];
      params.fallbacks = 'default';
    }
    try {
      let res;
      try {
        res = await client.beta.messages.create(params);
      } catch (error) {
        // If this account/model doesn't accept the fallback option, ask again without it.
        if (!(error instanceof Anthropic.BadRequestError) || !params.fallbacks) throw error;
        const { betas, fallbacks, ...plain } = params;
        res = await client.messages.create(plain);
      }
      if (res.stop_reason === 'refusal') {
        return { source: 'ai', text: "Hmm, I can't help with that one. Let's get back to your studies — what's next on your list?" };
      }
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      const reply = text || 'I lost my train of thought. Ask me again?';
      this.history.push({ role: 'user', content: message }, { role: 'assistant', content: reply });
      if (this.history.length > 24) this.history = this.history.slice(-24);
      return { source: 'ai', text: reply };
    } catch (error) {
      let note;
      if (error instanceof Anthropic.AuthenticationError) note = 'My AI key looks wrong — check it on the Buddy page.';
      else if (error instanceof Anthropic.PermissionDeniedError) note = "That API key isn't allowed to use this model. Try another model on the Buddy page.";
      else if (error instanceof Anthropic.NotFoundError) note = "That model isn't available on your key. Pick another one on the Buddy page.";
      else if (error instanceof Anthropic.RateLimitError) note = "I'm thinking too fast (rate limited). Give me a minute!";
      else if (error instanceof Anthropic.APIConnectionError) note = "I can't reach my AI brain right now (no internet?).";
      else if (error instanceof Anthropic.APIError) note = `My AI brain hiccuped (error ${error.status}).`;
      else note = 'My AI brain hiccuped.';
      return { source: 'offline', text: `${offlineReply(message, ctx, botName)}`, note };
    }
  }

  async test({ apiKey, model }) {
    try {
      const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 30_000 });
      const params = {
        model: MODELS[model] ? model : 'claude-opus-5-5',
        max_tokens: 2000,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: 'Say hi in five words or fewer.' }]
      };
      const res = await client.messages.create(params);
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      return { ok: true, text };
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) return { ok: false, error: 'That key was rejected (401). Double-check it.' };
      if (error instanceof Anthropic.PermissionDeniedError) return { ok: false, error: "The key works but can't use this model (403)." };
      if (error instanceof Anthropic.NotFoundError) return { ok: false, error: 'Model not found for this key (404). Try another model.' };
      if (error instanceof Anthropic.RateLimitError) return { ok: false, error: 'Rate limited (429). Try again in a minute.' };
      if (error instanceof Anthropic.APIConnectionError) return { ok: false, error: "Couldn't connect. Are you online?" };
      if (error instanceof Anthropic.APIError) return { ok: false, error: `API error ${error.status}: ${error.message}` };
      return { ok: false, error: String(error && error.message || error) };
    }
  }
}

// ---------------- offline brain ----------------
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const JOKES = [
  'There are two hard things in studying: starting, and starting again after you check your phone.',
  'Parallel lines have so much in common. Shame they’ll never meet.',
  'I would tell you a chemistry joke, but I know I wouldn’t get a reaction.',
  'A thesaurus walks into a library. It’s bookish, studious, scholarly.'
];

const QUOTES = [
  'Small, consistent sessions beat rare heroic ones.',
  'You don’t need motivation to start. Starting creates it.',
  'Discipline is choosing what you want most over what you want now.',
  'One focused hour beats a distracted afternoon.',
  'Make it easy to begin: open the book, read one line.',
  'Progress over perfection.',
  'The work gets lighter once it has your full attention.'
];

function offlineReply(message, ctx, botName) {
  const m = String(message || '').toLowerCase();
  const name = ctx.userName ? ` ${ctx.userName}` : '';
  const left = ctx.minutesLeft != null ? ctx.minutesLeft : null;
  const has = (...words) => words.some((w) => m.includes(w));

  if (/^(hi|hey|hello|hoi|hallo|yo|sup)\b/.test(m)) {
    return pick([`Hey${name}. What are we working on?`, `Hi${name}. Ready when you are.`, `Hello${name}. Pick one task and we’ll start.`]);
  }
  if (has('time', 'how long', 'left', 'tijd', 'hoe lang', 'nog')) {
    if (left != null) return `${left} minute${left === 1 ? '' : 's'} left in this ${ctx.phase === 'focus' ? 'round' : 'break'}.${left <= 5 ? ' Finish the thought.' : ''}`;
    return 'No session running. Press Start session when you’re ready.';
  }
  if (has('tired', 'sleepy', 'exhausted', 'moe', 'slaap')) {
    return pick(['Stand up, stretch, drink a glass of water. Then do five more minutes.', 'Try two slow breaths: in for 4, hold for 7, out for 8. Then one small step.', 'Fresh air or cold water on your face helps more than you’d think.']);
  }
  if (has('bored', 'boring', 'saai')) {
    return pick(['Make it smaller: what’s the next five-minute step?', 'Set a mini target: how many questions before the next five-minute mark?', 'Explain it out loud as if teaching someone. It forces you to engage.']);
  }
  if (has('stress', 'anxious', 'panic', 'overwhelm', 'scared', 'nervous', 'bang')) {
    return pick(['Write down the three smallest next steps, then do only the first one.', 'Breathe in for 4, out for 6, a few times. You only need to handle the next step.', 'Overwhelm usually means the task is too big. Shrink it to ten minutes of one thing.']);
  }
  if (has('focus', 'distract', 'concentr', 'phone', 'gsm', 'telefoon')) {
    return pick(['Put your phone in another room. Out of sight works better than willpower.', 'Distraction is normal. Notice it, let it go, come back. Every return counts.', 'Commit to one line, one sum or one flashcard. Momentum does the rest.']);
  }
  if (has('quit', 'give up', 'stop', "can't", 'cant', 'stoppen', 'opgeven')) {
    return left != null
      ? `${left} minute${left === 1 ? '' : 's'} left. Finish this round, then decide.`
      : 'Rest is fine. Take five minutes, then try one short round.';
  }
  if (has('joke', 'funny', 'grap', 'mop')) return pick(JOKES);
  if (has('motivat', 'inspire', 'quote', 'motiveer')) return pick(QUOTES);
  if (has('break', 'pauze', 'rest')) {
    return ctx.phase && ctx.phase !== 'focus' ? 'Use the break properly: move, drink water, look away from the screen.' : 'Your break comes after this round.';
  }
  if (has('thank', 'thx', 'bedankt', 'merci', 'dank')) return pick(['Anytime.', 'You’re welcome. Back to it.', 'Glad to help.']);
  if (has('who are you', 'your name', 'wie ben')) return `I’m ${botName}. I keep time, keep distractions out and help when you’re stuck.`;
  if (has('help', 'how do', 'hoe ')) return 'Write what you’re working on, pick a length and press Start session. For real explanations, add a Claude API key on the Assistant page.';
  if (m.includes('?')) return pick([`My offline brain can’t answer that properly. Add a Claude API key on the Assistant page and I can explain things. Meanwhile: ${pick(QUOTES)}`, 'I can’t answer that offline. Try your notes or an allowed site, then tell me what you found.']);
  return pick([...QUOTES, 'Noted. Back to it.', 'You’re doing better than you think.']);
}

module.exports = { Brain, MODELS, offlineReply, QUOTES };
