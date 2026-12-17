let timer;
export function toast(text, ms = 3200) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.hidden = false;
  el.style.animation = 'none';
  void el.offsetWidth; // restart the pop
  el.style.animation = '';
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), ms);
}
