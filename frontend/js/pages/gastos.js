import { api } from '../api.js';
import {
  confirmDialog,
  emptyState,
  formModal,
  icon,
  infoBanner,
  toast,
  toastError,
} from '../ui.js';
import {
  ALL_EXPENSE_TYPES,
  MANUAL_TYPES,
  PAYMENT_METHODS,
  PAYMENT_LABEL,
  TYPE_LABEL,
  esc,
  formatDate,
  isoToday,
  money,
  num,
} from '../utils.js';

const ORIGIN_LABEL = {
  manual: 'Gasto general',
  compra_material: 'Pago de material',
  pago_mano_obra: 'Pago de mano de obra',
};

const DEFAULT_CATEGORY = {
  transporte: 'Transporte',
  herramienta: 'Herramientas',
  imprevisto: 'Imprevistos',
  otro: 'Otros',
};

function methodOptions(selected = 'transferencia') {
  return PAYMENT_METHODS.map((method) => `<option value="${method.value}" ${method.value === selected ? 'selected' : ''}>${method.label}</option>`).join('');
}

function manualTypeOptions(selected = 'transporte') {
  return MANUAL_TYPES.map((type) => `<option value="${type.value}" ${type.value === selected ? 'selected' : ''}>${type.label}</option>`).join('');
}

function openExpenseModal(expense, ctx, activities, suppliers) {
  const editing = Boolean(expense);
  const allowedSuppliers = suppliers.filter((supplier) => supplier.activo || (editing && Number(supplier.id) === Number(expense.proveedor_id)));
  formModal({
    title: editing ? 'Editar gasto general' : 'Registrar gasto general',
    subtitle: 'Para transporte, herramientas, imprevistos u otros conceptos ya pagados. Materiales y mano de obra se registran en sus módulos.',
    size: 'lg',
    body: `
      <div class="form-grid">
        <label class="field"><span>Fecha de pago</span><input name="fecha" type="date" value="${esc(expense?.fecha || isoToday())}" required /></label>
        <label class="field"><span>Tipo de gasto</span><select name="tipo" required>${manualTypeOptions(expense?.tipo || 'transporte')}</select></label>
        <label class="field span-2"><span>Descripción</span><input name="descripcion" type="text" maxlength="255" value="${esc(expense?.descripcion || '')}" placeholder="Ej. Flete de arena y gravilla" required /></label>
        <label class="field"><span>Categoría</span><input name="categoria" type="text" maxlength="80" list="category-suggestions" value="${esc(expense?.categoria || 'Transporte')}" placeholder="Categoría del gasto" required /><datalist id="category-suggestions"><option value="Transporte"></option><option value="Herramientas"></option><option value="Imprevistos"></option><option value="Otros"></option><option value="Fletes"></option><option value="Alquiler de equipos"></option></datalist></label>
        <label class="field"><span>Valor pagado</span><div class="input-group"><span class="input-prefix">$</span><input name="valor" type="number" min="0.01" step="0.01" value="${esc(expense?.valor ?? '')}" required /><span class="input-suffix">COP</span></div></label>
        <label class="field"><span>Actividad relacionada</span><select name="actividadId"><option value="">Sin actividad específica</option>${activities.map((activity) => `<option value="${activity.id}" ${Number(activity.id) === Number(expense?.actividad_id) ? 'selected' : ''}>${esc(activity.codigo)} · ${esc(activity.nombre)}</option>`).join('')}</select></label>
        <label class="field"><span>Proveedor registrado</span><select name="proveedorId"><option value="">Sin proveedor registrado</option>${allowedSuppliers.map((supplier) => `<option value="${supplier.id}" ${Number(supplier.id) === Number(expense?.proveedor_id) ? 'selected' : ''}>${esc(supplier.nombre)}${supplier.activo ? '' : ' (inactivo)'}</option>`).join('')}</select></label>
        <label class="field"><span>Beneficiario</span><input name="beneficiario" type="text" maxlength="160" value="${esc(expense?.beneficiario || '')}" placeholder="Nombre si no hay proveedor registrado" /><small>Indica un proveedor registrado o un beneficiario.</small></label>
        <label class="field"><span>Método de pago</span><select name="metodoPago">${methodOptions(expense?.metodo_pago || 'transferencia')}</select></label>
        <label class="field"><span>Número de factura o comprobante</span><input name="numeroComprobante" type="text" maxlength="80" value="${esc(expense?.numero_comprobante || '')}" placeholder="Opcional" /></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Opcional">${esc(expense?.observaciones || '')}</textarea></label>
      </div>`,
    submitLabel: editing ? 'Guardar cambios' : 'Registrar gasto',
    onMount: ({ form }) => {
      const type = form.querySelector('[name="tipo"]');
      const category = form.querySelector('[name="categoria"]');
      if (!category.value) category.value = DEFAULT_CATEGORY[type.value] || 'Otros';
      type.addEventListener('change', () => {
        const previousDefaults = Object.values(DEFAULT_CATEGORY);
        if (!category.value.trim() || previousDefaults.includes(category.value.trim())) {
          category.value = DEFAULT_CATEGORY[type.value] || '';
        }
      });
    },
    onSubmit: async (formData) => {
      const payload = {
        fecha: formData.get('fecha'),
        descripcion: String(formData.get('descripcion') || '').trim(),
        categoria: String(formData.get('categoria') || '').trim(),
        tipo: formData.get('tipo'),
        actividadId: formData.get('actividadId') ? Number(formData.get('actividadId')) : null,
        valor: Number(formData.get('valor')),
        proveedorId: formData.get('proveedorId') ? Number(formData.get('proveedorId')) : null,
        beneficiario: String(formData.get('beneficiario') || '').trim() || null,
        metodoPago: formData.get('metodoPago'),
        numeroComprobante: String(formData.get('numeroComprobante') || '').trim() || null,
        observaciones: String(formData.get('observaciones') || '').trim() || null,
      };
      if (!payload.descripcion) throw new Error('La descripción es obligatoria.');
      if (!payload.categoria) throw new Error('La categoría es obligatoria.');
      if (!Number.isFinite(payload.valor) || payload.valor <= 0) throw new Error('El valor pagado debe ser mayor que cero.');
      if (!payload.proveedorId && !payload.beneficiario) throw new Error('Selecciona un proveedor o escribe un beneficiario.');
      if (editing) {
        await api.patch(`/gastos/${expense.id}`, payload);
        toast('Gasto actualizado.');
      } else {
        await api.post(`/proyectos/${ctx.projectId}/gastos`, payload);
        toast('Gasto registrado como pagado.');
      }
      ctx.reload();
    },
  });
}

function openAnnulModal(expense, ctx) {
  formModal({
    title: 'Anular gasto',
    subtitle: `${expense.descripcion} · ${money(expense.valor)}`,
    size: 'sm',
    body: `
      <p class="small muted">El gasto seguirá visible con estado anulado y dejará de sumar a los informes financieros. Si es un pago de compra o mano de obra, el saldo pendiente se recalcula automáticamente.</p>
      <label class="field mt-2"><span>Motivo de anulación</span><textarea name="motivo" rows="2" maxlength="300" placeholder="Opcional"></textarea></label>`,
    submitLabel: 'Anular gasto',
    danger: true,
    onSubmit: async (formData) => {
      await api.post(`/gastos/${expense.id}/anular`, { motivo: formData.get('motivo') || null });
      toast('Gasto anulado. El historial se conserva.');
      ctx.reload();
    },
  });
}

function openDocumentModal(expense, ctx) {
  formModal({
    title: 'Adjuntar soporte del gasto',
    subtitle: `${formatDate(expense.fecha)} · ${money(expense.valor)}`,
    size: 'sm',
    body: `
      <div class="stack">
        <label class="field"><span>Archivo</span><input name="archivo" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required /><small>Factura, recibo o fotografía. Máximo 5 MB.</small></label>
        <label class="field"><span>Descripción</span><input name="descripcion" type="text" maxlength="255" placeholder="Ej. Comprobante de transferencia" /></label>
      </div>`,
    submitLabel: 'Adjuntar archivo',
    onSubmit: async (formData) => {
      const file = formData.get('archivo');
      if (!file || !file.name || file.size === 0) throw new Error('Selecciona un archivo.');
      const upload = new FormData();
      upload.append('archivo', file);
      upload.append('proyectoId', String(ctx.projectId));
      upload.append('gastoId', String(expense.id));
      upload.append('descripcion', formData.get('descripcion') || '');
      await api.upload('/documentos', upload);
      toast('Soporte adjuntado al gasto.');
      ctx.reload();
    },
  });
}

export default async function render(root, ctx) {
  let expenses;
  let activities;
  let suppliers;
  try {
    [expenses, activities, suppliers] = await Promise.all([
      api.get(`/proyectos/${ctx.projectId}/gastos`),
      api.get(`/proyectos/${ctx.projectId}/actividades`),
      api.get(`/proyectos/${ctx.projectId}/proveedores?incluirInactivos=true`),
    ]);
  } catch (error) {
    toastError(error);
    throw error;
  }

  const valid = expenses.filter((expense) => !expense.anulado_en);
  const totals = valid.reduce(
    (acc, expense) => {
      acc.total += num(expense.valor);
      if (expense.origen === 'compra_material') acc.material += num(expense.valor);
      else if (expense.origen === 'pago_mano_obra') acc.labor += num(expense.valor);
      else acc.other += num(expense.valor);
      return acc;
    },
    { total: 0, material: 0, labor: 0, other: 0 },
  );

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Gastos pagados</h2>
        <p>Libro único de desembolsos. Aquí se consultan todos los pagos y se registran los gastos generales ya pagados; los materiales y la mano de obra se originan en sus módulos.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button" data-add-expense>${icon('plus')} Registrar gasto general</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card featured"><div class="kpi-top"><span class="kpi-label">Total pagado vigente</span><span class="kpi-icon">${icon('wallet')}</span></div><div class="kpi-value">${money(totals.total)}</div><div class="kpi-foot">${valid.length} gasto(s) vigente(s); ${expenses.length - valid.length} anulado(s)</div></div>
      <div class="kpi-card info"><div class="kpi-top"><span class="kpi-label">Pagos de materiales</span><span class="kpi-icon">${icon('materials')}</span></div><div class="kpi-value">${money(totals.material)}</div><div class="kpi-foot">Originados en compras de materiales</div></div>
      <div class="kpi-card ok"><div class="kpi-top"><span class="kpi-label">Pagos de mano de obra</span><span class="kpi-icon">${icon('labor')}</span></div><div class="kpi-value">${money(totals.labor)}</div><div class="kpi-foot">Originados en pagos a contratistas</div></div>
      <div class="kpi-card purple"><div class="kpi-top"><span class="kpi-label">Otros gastos pagados</span><span class="kpi-icon">${icon('expenses')}</span></div><div class="kpi-value">${money(totals.other)}</div><div class="kpi-foot">Transporte, herramientas, imprevistos y otros</div></div>
    </div>

    ${infoBanner('Los pagos de materiales y mano de obra se crean en sus módulos de origen para evitar duplicados. Desde aquí puedes consultarlos, adjuntar soportes y anularlos. Solo se registran como pagados los desembolsos reales; las compras y contratos pendientes no aparecen en esta lista.')}

    <div class="filter-bar">
      <label class="field search"><span>Buscar</span><div class="search-wrap">${icon('search')}<input type="text" data-q placeholder="Descripción, categoría, comprobante o beneficiario..." autocomplete="off" /></div></label>
      <label class="field"><span>Tipo</span><select data-type><option value="">Todos</option>${ALL_EXPENSE_TYPES.map((type) => `<option value="${type.value}">${type.label}</option>`).join('')}</select></label>
      <label class="field"><span>Origen</span><select data-origin><option value="">Todos</option><option value="manual">Gasto general</option><option value="compra_material">Pago de material</option><option value="pago_mano_obra">Pago de mano de obra</option></select></label>
      <label class="field"><span>Estado</span><select data-state><option value="">Todos</option><option value="vigente">Vigentes</option><option value="anulado">Anulados</option></select></label>
      <label class="field"><span>Desde</span><input type="date" data-from /></label>
      <label class="field"><span>Hasta</span><input type="date" data-to /></label>
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Fecha</th><th>Gasto</th><th>Tipo / origen</th><th>Actividad</th><th>Proveedor / beneficiario</th><th>Método / comprobante</th><th class="num">Valor</th><th>Estado</th><th class="actions">Acciones</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span data-count></span><span data-sum></span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');
  const elements = {
    q: root.querySelector('[data-q]'),
    type: root.querySelector('[data-type]'),
    origin: root.querySelector('[data-origin]'),
    state: root.querySelector('[data-state]'),
    from: root.querySelector('[data-from]'),
    to: root.querySelector('[data-to]'),
    count: root.querySelector('[data-count]'),
    sum: root.querySelector('[data-sum]'),
  };

  function filteredRows() {
    const term = elements.q.value.trim().toLowerCase();
    return expenses.filter((expense) => {
      if (elements.type.value && expense.tipo !== elements.type.value) return false;
      if (elements.origin.value && expense.origen !== elements.origin.value) return false;
      if (elements.state.value === 'vigente' && expense.anulado_en) return false;
      if (elements.state.value === 'anulado' && !expense.anulado_en) return false;
      if (elements.from.value && expense.fecha < elements.from.value) return false;
      if (elements.to.value && expense.fecha > elements.to.value) return false;
      if (term) {
        const text = `${expense.descripcion} ${expense.categoria} ${expense.numero_comprobante || ''} ${expense.beneficiario || ''} ${expense.actividad_nombre || ''} ${expense.proveedor_nombre || ''}`.toLowerCase();
        if (!text.includes(term)) return false;
      }
      return true;
    });
  }

  function paint() {
    const rows = filteredRows();
    const visibleSum = rows.filter((expense) => !expense.anulado_en).reduce((sum, expense) => sum + num(expense.valor), 0);
    elements.count.textContent = `Mostrando ${rows.length} de ${expenses.length} gastos.`;
    elements.sum.textContent = `Total vigente filtrado: ${money(visibleSum)}`;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="9">${emptyState({
        iconName: 'expenses',
        title: expenses.length ? 'No hay gastos con estos filtros' : 'Aún no hay gastos pagados',
        text: expenses.length ? 'Ajusta la búsqueda, el tipo, el origen o el rango de fechas.' : 'Cuando registres compras con pago, pagos de mano de obra o gastos generales, aparecerán aquí.',
        action: expenses.length ? '' : '<button class="btn btn-primary" type="button" data-add-empty>Registrar primer gasto</button>',
      })}</td></tr>`;
      tbody.querySelector('[data-add-empty]')?.addEventListener('click', () => openExpenseModal(null, ctx, activities, suppliers));
      return;
    }
    tbody.innerHTML = rows
      .map(
        (expense) => `<tr class="${expense.anulado_en ? 'row-annulled row-muted' : ''}">
          <td class="nowrap"><div class="cell-title">${formatDate(expense.fecha)}</div>${expense.soporte_id ? `<a class="cell-sub link-btn" href="/api/v1/documentos/${expense.soporte_id}/archivo" target="_blank" rel="noopener">Ver soporte</a>` : '<div class="cell-sub">Sin soporte</div>'}</td>
          <td><div class="cell-title">${esc(expense.descripcion)}</div><div class="cell-sub">${esc(expense.categoria)}${expense.observaciones ? ` · ${esc(expense.observaciones)}` : ''}</div></td>
          <td><span class="badge no-dot">${esc(TYPE_LABEL[expense.tipo] || expense.tipo)}</span><div class="cell-sub">${esc(ORIGIN_LABEL[expense.origen] || expense.origen)}</div></td>
          <td>${expense.actividad_nombre ? `<a class="link-btn" href="#/actividad/${expense.actividad_id}">${esc(expense.actividad_codigo ? `${expense.actividad_codigo} · ` : '')}${esc(expense.actividad_nombre)}</a>` : '<span class="muted">General</span>'}</td>
          <td><div class="cell-title">${esc(expense.proveedor_nombre || expense.beneficiario || '—')}</div>${expense.proveedor_nombre && expense.beneficiario ? `<div class="cell-sub">${esc(expense.beneficiario)}</div>` : ''}</td>
          <td><div class="cell-title">${esc(PAYMENT_LABEL[expense.metodo_pago] || expense.metodo_pago)}</div><div class="cell-sub">${esc(expense.numero_comprobante || 'Sin comprobante')}</div></td>
          <td class="num"><strong>${money(expense.valor)}</strong></td>
          <td>${expense.anulado_en ? '<span class="badge danger">Anulado</span>' : '<span class="badge ok">Vigente</span>'}</td>
          <td class="actions"><div class="table-actions">
            ${expense.anulado_en ? '' : `<button class="btn btn-ghost btn-icon btn-sm" type="button" data-doc="${expense.id}" title="Adjuntar soporte">${icon('paperclip')}</button>`}
            ${expense.origen === 'manual' && !expense.anulado_en ? `<button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit="${expense.id}" title="Editar gasto">${icon('edit')}</button>` : ''}
            ${expense.anulado_en ? '' : `<button class="btn btn-ghost btn-icon btn-sm text-danger" type="button" data-annul="${expense.id}" title="Anular gasto">${icon('trash')}</button>`}
          </div></td>
        </tr>`,
      )
      .join('');
  }

  tbody.addEventListener('click', async (event) => {
    const docId = event.target.closest('[data-doc]')?.dataset.doc;
    const editId = event.target.closest('[data-edit]')?.dataset.edit;
    const annulId = event.target.closest('[data-annul]')?.dataset.annul;
    const expense = expenses.find((item) => Number(item.id) === Number(docId || editId || annulId));
    if (!expense) return;
    if (docId) openDocumentModal(expense, ctx);
    else if (editId) openExpenseModal(expense, ctx, activities, suppliers);
    else if (annulId) openAnnulModal(expense, ctx);
  });

  [elements.q, elements.type, elements.origin, elements.state, elements.from, elements.to].forEach((control) => {
    control.addEventListener(control === elements.q ? 'input' : 'change', paint);
  });
  root.querySelector('[data-add-expense]').addEventListener('click', () => openExpenseModal(null, ctx, activities, suppliers));
  paint();
}
