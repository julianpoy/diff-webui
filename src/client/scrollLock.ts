let locks = 0;

export function lockScroll(): () => void {
  locks++;
  document.body.classList.add('no-scroll');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks--;
    if (locks === 0) document.body.classList.remove('no-scroll');
  };
}
