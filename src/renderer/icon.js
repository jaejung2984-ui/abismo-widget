const whale = document.getElementById('whale');
const pill = document.getElementById('pill');
const arc = document.getElementById('arc');
const GOAL_MS = 3 * 60 * 60 * 1000; // 링: 하루 3시간을 한 바퀴로

const hms = (ms) => { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

function render(s) {
  const w = s.work || { status: 'idle' };
  document.body.classList.toggle('working', w.status !== 'idle');
  document.body.classList.toggle('news', !!s.hasNews);
  pill.classList.toggle('paused', w.status === 'paused');
  pill.textContent = (w.status === 'paused' ? '일시정지 ' : '') + hms(w.elapsed || 0);
  const ratio = Math.min(1, (w.today || 0) / GOAL_MS);
  arc.setAttribute('stroke-dasharray', `${(176 * ratio).toFixed(1)} 176`);
}

whale.addEventListener('mouseenter', () => window.api.iconHover(true));
whale.addEventListener('mouseleave', () => window.api.iconHover(false));
pill.addEventListener('mouseenter', () => window.api.iconHover(true));
pill.addEventListener('mouseleave', () => window.api.iconHover(false));
whale.addEventListener('click', () => window.api.togglePopup());
pill.addEventListener('click', () => window.api.togglePopup());

window.api.onState(render);
window.api.state().then(render);
