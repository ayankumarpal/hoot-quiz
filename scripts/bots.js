// Load test / demo: spawns N bot players that answer randomly.
// Usage: node scripts/bots.js [count=50] [url=http://localhost:3000]
const { io } = require('socket.io-client');
const N = Number(process.argv[2] || 50);
const URL = process.argv[3] || 'http://localhost:3000';
const FIRST = ['Ava', 'Liam', 'Mia', 'Noah', 'Zoe', 'Ethan', 'Isla', 'Leo', 'Aria', 'Kai', 'Nora', 'Omar', 'Priya', 'Ravi', 'Sofia', 'Tariq', 'Uma', 'Vik', 'Wren', 'Yuki'];
const WORDS = ['Pacific', 'pacific', 'Atlantic', 'Tokyo', 'tokio', 'green', 'Saturn', 'awesome', 'fun', 'epic', 'chaotic', 'lit', 'cozy', 'loud', 'amazing', 'pepperoni', 'mushroom', 'pineapple', 'cheese', 'olives'];

for (let i = 0; i < N; i++) {
  setTimeout(() => {
    const s = io(URL, { transports: ['websocket'] });
    const skill = Math.random(); // better bots answer correctly and faster
    s.on('connect', () => s.emit('player:join', { name: `${FIRST[i % FIRST.length]}${i >= FIRST.length ? ' ' + String.fromCharCode(65 + Math.floor(i / FIRST.length)) : ''}` }, () => {}));
    let answeredQ = -1;
    s.on('player:state', (v) => {
      if (v.phase !== 'question' || v.answered || answeredQ === v.qIndex || !v.question) return;
      answeredQ = v.qIndex;
      const q = v.question;
      const delay = 800 + Math.random() * (q.time * 1000 * (1.1 - skill) * 0.8);
      setTimeout(() => {
        const answer = q.type === 'choice' ? Math.floor(Math.random() * q.choices.length) : WORDS[Math.floor(Math.random() * WORDS.length)];
        s.emit('player:answer', { qIndex: v.qIndex, answer }, () => {});
      }, delay);
    });
  }, i * 40);
}
console.log(`Spawning ${N} bots against ${URL}. Ctrl+C to stop.`);
