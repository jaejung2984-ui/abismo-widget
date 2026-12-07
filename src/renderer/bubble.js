const b = document.getElementById('b');
window.api.onBubble((text) => {
  b.textContent = text;
  b.classList.remove('show');
  requestAnimationFrame(() => b.classList.add('show'));
});
