const icon = document.querySelector('link[rel="icon"]');
const awake = icon.href;

document.addEventListener('visibilitychange', () => {
  icon.href = document.hidden ? icon.dataset.asleep : awake;
});
