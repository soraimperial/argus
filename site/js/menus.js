// The small menus of the buttons on the map's edge: one open at a time.

/** pairs: [{ button, menu }]. Returns { close }: closes whatever is open and says whether something was. */
export function createMenus(pairs, doc = document) {
  const set = ({ button, menu }, open) => {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  const close = () => {
    const open = pairs.filter((p) => !p.menu.hidden);
    for (const p of open) set(p, false);
    return open.length > 0;
  };
  for (const p of pairs) {
    set(p, false);
    p.button.addEventListener('click', () => {
      const open = p.menu.hidden;
      close();
      set(p, open);
    });
  }
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const p = pairs.find((x) => !x.menu.hidden);
    if (p && close()) p.button.focus();
  });
  return { close };
}
