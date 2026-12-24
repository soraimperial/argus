// Runs before the page is drawn: marks a first visit, so that the page is not seen for a moment before the opening screen.
try { if (localStorage.getItem('argus.opened') === null) document.documentElement.dataset.opening = 'first'; } catch { /* no storage: no opening screen */ }
