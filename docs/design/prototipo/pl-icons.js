// Ant Design Icons (outline), carregados da API do Iconify e desenhados inline com currentColor.
(function () {
  const bodies = {};
  const listeners = new Set();
  let pending = new Set(), timer = null;
  function flush() {
    const names = [...pending].filter(n => !(n in bodies)); pending = new Set();
    if (!names.length) return;
    fetch(`https://api.iconify.design/ant-design.json?icons=${names.map(n => n + '-outlined').join(',')}`)
      .then(r => r.json())
      .then(j => { Object.entries(j.icons || {}).forEach(([k, v]) => { bodies[k.replace(/-outlined$/, '')] = v.body; }); listeners.forEach(fn => fn()); window.dispatchEvent(new CustomEvent('pl-icons')); })
      .catch((e) => { console.warn('pl-icons: falha ao carregar ícones', e); });
  }
  const pathCache = {};
  function paths(body) {
    if (!body) return [];
    if (!pathCache[body]) pathCache[body] = [...body.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m, i) => React.createElement('path', { key: i, d: m[1] }));
    return pathCache[body];
  }
  window.PL = {
    icon(name, size = 16, extraStyle = {}) {
      if (!(name in bodies)) { pending.add(name); clearTimeout(timer); timer = setTimeout(flush, 30); }
      return React.createElement('svg', { 'aria-hidden': true, viewBox: '0 0 1024 1024', width: size, height: size, fill: 'currentColor', focusable: 'false', style: { display: 'inline-block', flex: 'none', verticalAlign: '-0.125em', ...extraStyle } }, ...paths(bodies[name] || ''));
    },
    onLoad(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Liga um componente DC: re-renderiza quando ícones chegam (setState, não forceUpdate).
    bind(cmp) { const h = () => cmp.setState({ __icons: Date.now() }); window.addEventListener('pl-icons', h); setTimeout(h, 0); return () => window.removeEventListener('pl-icons', h); },
    spinner(color = '#fff', size = 14) {
      return React.createElement('span', { 'aria-hidden': true, style: { display: 'inline-block', width: size, height: size, border: `2px solid ${color}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'pl-spin .8s linear infinite', opacity: .9 } });
    },
  };
})();
