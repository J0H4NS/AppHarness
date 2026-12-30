import { api } from './api.js';
import {
  closeModal,
  confirmDialog,
  debounceValue,
  errorPanel,
  formModal,
  hydrateNavIcons,
  icon,
  loadingPage,
  toast,
  toastError,
} from './ui.js';
import { errorMessage, esc, formatDate, initials, isoToday } from './utils.js';

const storageKey = 'appharness:project';

const routes = [
  { pattern: /^#\/dashboard$/, title: 'Dashboard', eyebrow: 'Resumen general', nav: 'dashboard', load: () => import('./pages/dashboard.js') },
  { pattern: /^#\/obra$/, title: 'Actividades', eyebrow: 'Control de obra', nav: 'obra', load: () => import('./pages/obra.js') },
  { pattern: /^#\/cronograma$/, title: 'Cronograma', eyebrow: 'Control de obra', nav: 'cronograma', load: () => import('./pages/cronograma.js') },
  { pattern: /^#\/materiales$/, title: 'Materiales', eyebrow: 'Control financiero', nav: 'materiales', load: () => import('./pages/materiales.js') },
  { pattern: /^#\/mano-obra$/, title: 'Mano de obra', eyebrow: 'Control financiero', nav: 'mano-obra', load: () => import('./pages/mano-obra.js') },
  { pattern: /^#\/gastos$/, title: 'Gastos', eyebrow: 'Control financiero', nav: 'gastos', load: () => import('./pages/gastos.js') },
  { pattern: /^#\/presupuesto$/, title: 'Presupuesto', eyebrow: 'Control financiero', nav: 'presupuesto', load: () => import('./pages/presupuesto.js') },
  { pattern: /^#\/catalogo-materiales$/, title: 'Catálogo de materiales', eyebrow: 'Catálogos', nav: 'catalogo-materiales', load: () => import('./pages/catalogo-materiales.js') },
  { pattern: /^#\/proveedores$/, title: 'Proveedores', eyebrow: 'Catálogos', nav: 'proveedores', load: () => import('./pages/proveedores.js') },
  {
    pattern: /^#\/actividad\/(\d+)(?:\/(materiales|mano-obra|historial))?$/,
    title: 'Detalle de actividad',
    eyebrow: 'Control de obra',
    nav: 'obra',
    load: () => import('./pages/actividad.js'),
  },
  {
    pattern: /^#\/material\/(\d+)$/,
    title: 'Material y compras',
    eyebrow: 'Control financiero',
    nav: 'materiales',
    load: () => import('./pages/material.js'),
  },
];

const state = {
  user: null,
  projects: [],
  projectId: null,
  charts: [],
  currentHash: null,
  loggedIn: false,
};

const els = {};
let renderSequence = 0;

function cacheElements() {
  const ids = [
    'login-screen',
    'login-form',
    'login-email',
    'login-password',
    'login-error',
    'login-submit',
    'shell',
    'sidebar',
    'nav',
    'sidebar-backdrop',
    'sidebar-close',
    'menu-btn',
    'project-select',
    'new-project-btn',
    'page',
    'page-title',
    'page-eyebrow',
    'topbar-date',
    'user-avatar',
    'user-name',
    'user-email',
    'logout-btn',
    'change-password-btn',
  ];
  ids.forEach((id) => {
    els[id] = document.getElementById(id);
  });
}

function project() {
  return state.projects.find((item) => Number(item.id) === Number(state.projectId)) || null;
}

function destroyCharts() {
  state.charts.forEach((chart) => {
    try {
      chart.destroy();
    } catch {
      // La instancia ya fue destruida por un re-render anterior.
    }
  });
  state.charts = [];
}

function navigate(hash) {
  if (window.location.hash === hash) {
    renderCurrent(true);
  } else {
    window.location.hash = hash;
  }
}

function markActiveNav(nav) {
  document.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === nav);
  });
}

function updateDateChip() {
  if (!els['topbar-date']) return;
  els['topbar-date'].textContent = new Intl.DateTimeFormat('es-CO', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());
}

async function loadProjects(selectId = null) {
  state.projects = await api.get('/proyectos');
  if (!state.projects.length) {
    state.projectId = null;
    els['project-select'].innerHTML = '<option value="">Sin proyectos</option>';
    return;
  }
  const stored = Number(localStorage.getItem(storageKey));
  const preferred = selectId ?? stored;
  const exists = state.projects.some((item) => Number(item.id) === preferred);
  state.projectId = exists ? Number(preferred) : Number(state.projects[0].id);
  localStorage.setItem(storageKey, String(state.projectId));
  els['project-select'].innerHTML = state.projects
    .map(
      (item) =>
        `<option value="${item.id}" ${Number(item.id) === state.projectId ? 'selected' : ''}>${esc(item.nombre)}</option>`,
    )
    .join('');
}

function closeSidebar() {
  els.shell?.classList.remove('sidebar-open');
}

function showLogin(message = '') {
  state.loggedIn = false;
  destroyCharts();
  closeModal();
  closeSidebar();
  els.shell?.classList.add('hidden');
  els['login-screen']?.classList.remove('hidden');
  if (els['login-error']) {
    els['login-error'].textContent = message;
    els['login-error'].classList.toggle('hidden', !message);
  }
  if (els['login-email']) {
    const lastEmail = localStorage.getItem('appharness:email');
    if (lastEmail) els['login-email'].value = lastEmail;
    (lastEmail ? els['login-password'] : els['login-email'])?.focus();
  }
}

function showShell() {
  els['login-screen']?.classList.add('hidden');
  els.shell?.classList.remove('hidden');
}

function createContext(route) {
  return {
    state,
    projectId: Number(state.projectId),
    project: project(),
    navigate,
    reload: debounceValue(() => renderCurrent(true), 20),
    refreshProjects: async (selectId = state.projectId) => {
      await loadProjects(selectId);
      renderCurrent(true);
    },
    trackChart: (chart) => {
      state.charts.push(chart);
      return chart;
    },
    toast,
    icon,
    route,
  };
}

async function renderCurrent(force = false) {
  if (!state.loggedIn) return;
  let hash = window.location.hash || '#/dashboard';
  if (hash === '#' || hash === '#/') hash = '#/dashboard';
  if (!force && hash === state.currentHash) return;
  if (force && hash === state.currentHash) {
    // permitir recargar la vista actual
  }
  state.currentHash = hash;
  closeSidebar();
  destroyCharts();

  const sequence = ++renderSequence;
  const route = routes.find((item) => item.pattern.test(hash));
  if (!route) {
    markActiveNav('');
    els['page-title'].textContent = 'Página no encontrada';
    els['page-eyebrow'].textContent = 'AppHarness';
    document.title = 'No encontrada · AppHarness';
    els.page.innerHTML = errorPanel('La dirección solicitada no existe.', false);
    return;
  }

  const match = hash.match(route.pattern);
  const params = { id: match?.[1] ? Number(match[1]) : null, tab: match?.[2] || null };
  markActiveNav(route.nav);
  els['page-title'].textContent = route.title;
  els['page-eyebrow'].textContent = route.eyebrow;
  document.title = `${route.title} · AppHarness`;
  els.page.innerHTML = loadingPage();

  try {
    const module = await route.load();
    if (sequence !== renderSequence) return;
    if (!state.projectId) {
      els.page.innerHTML = errorPanel('No hay proyectos disponibles. Crea un proyecto para comenzar.', false);
      return;
    }
    await module.default(els.page, { ...createContext(route), params });
  } catch (error) {
    if (sequence !== renderSequence) return;
    if (error?.status === 401) return;
    console.error(error);
    els.page.innerHTML = errorPanel(errorMessage(error));
    els.page.querySelector('[data-retry]')?.addEventListener('click', () => renderCurrent(true));
  }
}

function openNewProjectModal() {
  formModal({
    title: 'Nuevo proyecto',
    subtitle: 'Crea un proyecto independiente con su propio cronograma y finanzas.',
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Nombre del proyecto</span><input name="nombre" type="text" maxlength="150" required placeholder="Ej. Casa campo" /></label>
        <label class="field"><span>Fecha de inicio</span><input name="fechaInicio" type="date" /></label>
        <label class="field"><span>Fecha fin estimada</span><input name="fechaFinEstimada" type="date" /></label>
        <label class="field span-2"><span>Ubicación</span><input name="ubicacion" type="text" maxlength="255" placeholder="Opcional" /></label>
        <label class="field span-2"><span>Descripción</span><textarea name="descripcion" rows="2" maxlength="5000" placeholder="Opcional"></textarea></label>
      </div>`,
    submitLabel: 'Crear proyecto',
    onSubmit: async (formData) => {
      const payload = {
        nombre: String(formData.get('nombre') || '').trim(),
        fechaInicio: formData.get('fechaInicio') || null,
        fechaFinEstimada: formData.get('fechaFinEstimada') || null,
        ubicacion: formData.get('ubicacion') || null,
        descripcion: formData.get('descripcion') || null,
      };
      if (!payload.nombre) throw new Error('El nombre del proyecto es obligatorio.');
      const created = await api.post('/proyectos', payload);
      await loadProjects(created.id);
      toast('Proyecto creado.');
      renderCurrent(true);
    },
  });
}

function openChangePasswordModal() {
  formModal({
    title: 'Cambiar contraseña',
    subtitle: 'Las demás sesiones abiertas se cerrarán por seguridad.',
    size: 'sm',
    body: `
      <div class="stack">
        <label class="field"><span>Contraseña actual</span><input name="actual" type="password" autocomplete="current-password" required /></label>
        <label class="field"><span>Nueva contraseña</span><input name="nueva" type="password" autocomplete="new-password" minlength="10" required /><small>Mínimo 10 caracteres.</small></label>
        <label class="field"><span>Confirmar nueva contraseña</span><input name="confirmar" type="password" autocomplete="new-password" minlength="10" required /></label>
      </div>`,
    submitLabel: 'Actualizar contraseña',
    onSubmit: async (formData) => {
      const actual = String(formData.get('actual') || '');
      const nueva = String(formData.get('nueva') || '');
      const confirmar = String(formData.get('confirmar') || '');
      if (nueva.length < 10) throw new Error('La nueva contraseña debe tener al menos 10 caracteres.');
      if (nueva !== confirmar) throw new Error('La nueva contraseña y su confirmación no coinciden.');
      await api.post('/auth/change-password', { actual, nueva });
      toast('Contraseña actualizada.');
    },
  });
}

function attachShellEvents() {
  els['menu-btn'].addEventListener('click', () => els.shell.classList.add('sidebar-open'));
  els['sidebar-close'].addEventListener('click', closeSidebar);
  els['sidebar-backdrop'].addEventListener('click', closeSidebar);
  els.nav?.addEventListener('click', (event) => {
    if (event.target.closest('.nav-link')) closeSidebar();
  });
  els['project-select'].addEventListener('change', (event) => {
    state.projectId = Number(event.target.value);
    localStorage.setItem(storageKey, String(state.projectId));
    renderCurrent(true);
  });
  els['new-project-btn'].addEventListener('click', openNewProjectModal);
  els['change-password-btn'].addEventListener('click', openChangePasswordModal);
  els['logout-btn'].addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: 'Cerrar sesión',
      message: '<p>¿Deseas cerrar la sesión en este dispositivo?</p>',
      confirmLabel: 'Cerrar sesión',
      danger: false,
    });
    if (!confirmed) return;
    try {
      await api.logout();
      showLogin();
    } catch (error) {
      toastError(error);
    }
  });
}

function attachLoginEvents() {
  els['login-form'].addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = els['login-email'].value.trim();
    const password = els['login-password'].value;
    els['login-error'].classList.add('hidden');
    if (!email || !password) {
      els['login-error'].textContent = 'Ingresa tu correo y contraseña.';
      els['login-error'].classList.remove('hidden');
      return;
    }
    const button = els['login-submit'];
    const original = button.textContent;
    button.disabled = true;
    button.textContent = 'Ingresando...';
    try {
      const user = await api.login(email, password);
      state.user = user;
      state.loggedIn = true;
      localStorage.setItem('appharness:email', email);
      els['login-password'].value = '';
      await enterApplication();
    } catch (error) {
      els['login-error'].textContent = errorMessage(error);
      els['login-error'].classList.remove('hidden');
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });
}

function updateUserUi() {
  if (!state.user) return;
  els['user-name'].textContent = state.user.nombre;
  els['user-email'].textContent = state.user.email;
  els['user-avatar'].textContent = initials(state.user.nombre);
}

async function enterApplication() {
  updateUserUi();
  showShell();
  await loadProjects();
  if (!window.location.hash || window.location.hash === '#') {
    window.location.hash = '#/dashboard';
  }
  await renderCurrent(true);
}

async function bootstrap() {
  cacheElements();
  hydrateNavIcons();
  updateDateChip();
  attachLoginEvents();
  attachShellEvents();

  window.addEventListener('hashchange', () => renderCurrent());
  window.addEventListener('appharness:unauthorized', () => {
    if (state.loggedIn) {
      state.loggedIn = false;
      showLogin('La sesión venció. Inicia sesión nuevamente.');
    }
  });

  try {
    const user = await api.me();
    state.user = user;
    state.loggedIn = true;
    await enterApplication();
  } catch {
    showLogin();
  }
}

bootstrap();
