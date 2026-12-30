import { api } from '../api.js';
import { openActivityModal, openProgressModal } from './obra.js';
import {
  closeModal,
  confirmDialog,
  emptyState,
  formModal,
  icon,
  infoBanner,
  openModal,
  paymentBadge,
  progressCell,
  statusBadge,
  toast,
  toastError,
} from '../ui.js';
import {
  PAYMENT_METHODS,
  PAYMENT_LABEL,
  STATUS,
  errorMessage,
  esc,
  formatDate,
  formatDateTime,
  isoToday,
  money,
  num,
  pct,
  qty,
} from '../utils.js';

function paymentMethodOptions(selected = 'transferencia') {
  return PAYMENT_METHODS.map((method) => `<option value="${method.value}" ${method.value === selected ? 'selected' : ''}>${method.label}</option>`).join('');
}

function openAddMaterialModal(ctx, activityId) {
  api
    .get(`/proyectos/${ctx.projectId}/materiales`)
    .then((materials) => {
      const active = materials.filter((material) => material.activo);
      if (!active.length) {
        toast('Primero crea al menos un material en el catálogo.', 'warning');
        ctx.navigate('#/catalogo-materiales');
        return;
      }
      formModal({
        title: 'Agregar material presupuestado',
        subtitle: 'Registra la cantidad y el precio unitario previstos para esta actividad.',
        size: 'md',
        body: `
          <div class="form-grid">
            <label class="field span-2"><span>Material</span><select name="materialId" required>${active.map((m) => `<option value="${m.id}">${esc(m.nombre)} · ${esc(m.unidad_medida)}</option>`).join('')}</select></label>
            <label class="field"><span>Cantidad presupuestada</span><input name="cantidadPresupuestada" type="number" min="0" step="0.001" required /><small>Se admiten hasta 3 decimales.</small></label>
            <label class="field"><span>Precio unitario presupuestado</span><div class="input-group"><span class="input-prefix">$</span><input name="precioUnitarioPresupuestado" type="number" min="0" step="0.01" required /><span class="input-suffix">COP</span></div></label>
            <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Opcional"></textarea></label>
          </div>`,
        submitLabel: 'Agregar material',
        onSubmit: async (formData) => {
          const payload = {
            materialId: Number(formData.get('materialId')),
            cantidadPresupuestada: Number(formData.get('cantidadPresupuestada')),
            precioUnitarioPresupuestado: Number(formData.get('precioUnitarioPresupuestado')),
            observaciones: formData.get('observaciones') || null,
          };
          if (!payload.materialId) throw new Error('Selecciona un material.');
          if (!Number.isFinite(payload.cantidadPresupuestada) || payload.cantidadPresupuestada < 0) throw new Error('La cantidad presupuestada es obligatoria.');
          if (!Number.isFinite(payload.precioUnitarioPresupuestado) || payload.precioUnitarioPresupuestado < 0) throw new Error('El precio unitario presupuestado es obligatorio.');
          await api.post(`/actividades/${activityId}/materiales`, payload);
          toast('Material agregado al presupuesto de la actividad.');
          ctx.reload();
        },
      });
    })
    .catch((error) => toastError(error));
}

export function openEditMaterialModal(line, ctx) {
  formModal({
    title: 'Editar presupuesto de material',
    subtitle: `${line.material_nombre} · ${line.actividad_codigo} ${line.actividad_nombre}`,
    size: 'sm',
    body: `
      <div class="form-grid">
        <label class="field"><span>Cantidad presupuestada</span><input name="cantidadPresupuestada" type="number" min="0" step="0.001" value="${esc(line.cantidad_presupuestada)}" required /><small>Unidad: ${esc(line.unidad_medida)}</small></label>
        <label class="field"><span>Precio unitario presupuestado</span><div class="input-group"><span class="input-prefix">$</span><input name="precioUnitarioPresupuestado" type="number" min="0" step="0.01" value="${esc(line.precio_unitario_presupuestado)}" required /></div></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000">${esc(line.observaciones || '')}</textarea></label>
      </div>`,
    submitLabel: 'Guardar cambios',
    onSubmit: async (formData) => {
      await api.patch(`/actividad-materiales/${line.id}`, {
        cantidadPresupuestada: Number(formData.get('cantidadPresupuestada')),
        precioUnitarioPresupuestado: Number(formData.get('precioUnitarioPresupuestado')),
        observaciones: formData.get('observaciones') || null,
      });
      toast('Presupuesto de material actualizado.');
      ctx.reload();
    },
  });
}

function openAddLaborModal(ctx, activityId) {
  formModal({
    title: 'Agregar mano de obra',
    subtitle: 'Registra el presupuesto y el valor real comprometido con el contratista o responsable.',
    size: 'md',
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Descripción del trabajo</span><input name="descripcion" type="text" maxlength="255" placeholder="Ej. Vaciado de placa entrepiso" required /></label>
        <label class="field span-2"><span>Responsable o contratista</span><input name="responsable" type="text" maxlength="160" placeholder="Nombre de la persona o empresa" required /></label>
        <label class="field"><span>Valor presupuestado</span><div class="input-group"><span class="input-prefix">$</span><input name="valorPresupuestado" type="number" min="0" step="0.01" required /><span class="input-suffix">COP</span></div></label>
        <label class="field"><span>Valor real comprometido</span><div class="input-group"><span class="input-prefix">$</span><input name="valorComprometido" type="number" min="0" step="0.01" required /><span class="input-suffix">COP</span></div><small>Es la obligación contractual. Los pagos se registran después.</small></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Opcional"></textarea></label>
      </div>`,
    submitLabel: 'Agregar mano de obra',
    onSubmit: async (formData) => {
      const payload = {
        descripcion: String(formData.get('descripcion') || '').trim(),
        responsable: String(formData.get('responsable') || '').trim(),
        valorPresupuestado: Number(formData.get('valorPresupuestado')),
        valorComprometido: Number(formData.get('valorComprometido')),
        observaciones: formData.get('observaciones') || null,
      };
      if (!payload.descripcion || !payload.responsable) throw new Error('La descripción y el responsable son obligatorios.');
      if (payload.valorComprometido < 0 || payload.valorPresupuestado < 0) throw new Error('Los valores no pueden ser negativos.');
      await api.post(`/actividades/${activityId}/mano-obra`, payload);
      toast('Mano de obra registrada.');
      ctx.reload();
    },
  });
}

function openEditLaborModal(labor, ctx) {
  formModal({
    title: 'Editar mano de obra',
    subtitle: `${labor.actividad_codigo} · ${labor.actividad_nombre}`,
    size: 'md',
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Descripción del trabajo</span><input name="descripcion" type="text" maxlength="255" value="${esc(labor.descripcion)}" required /></label>
        <label class="field span-2"><span>Responsable o contratista</span><input name="responsable" type="text" maxlength="160" value="${esc(labor.responsable)}" required /></label>
        <label class="field"><span>Valor presupuestado</span><div class="input-group"><span class="input-prefix">$</span><input name="valorPresupuestado" type="number" min="0" step="0.01" value="${esc(labor.valor_presupuestado)}" required /></div></label>
        <label class="field"><span>Valor real comprometido</span><div class="input-group"><span class="input-prefix">$</span><input name="valorComprometido" type="number" min="0" step="0.01" value="${esc(labor.valor_comprometido)}" required /></div><small>No puede ser menor que lo ya pagado (${money(labor.pagado)}).</small></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000">${esc(labor.observaciones || '')}</textarea></label>
      </div>`,
    submitLabel: 'Guardar cambios',
    onSubmit: async (formData) => {
      await api.patch(`/mano-obra/${labor.id}`, {
        descripcion: String(formData.get('descripcion') || '').trim(),
        responsable: String(formData.get('responsable') || '').trim(),
        valorPresupuestado: Number(formData.get('valorPresupuestado')),
        valorComprometido: Number(formData.get('valorComprometido')),
        observaciones: formData.get('observaciones') || null,
      });
      toast('Registro de mano de obra actualizado.');
      ctx.reload();
    },
  });
}

function openLaborPaymentModal(labor, ctx) {
  const saldo = Math.max(0, num(labor.saldo_pendiente));
  formModal({
    title: 'Registrar pago de mano de obra',
    subtitle: `${labor.descripcion} · ${labor.responsable}`,
    size: 'sm',
    body: `
      <div class="form-grid">
        <label class="field"><span>Fecha de pago</span><input name="fecha" type="date" value="${isoToday()}" required /></label>
        <label class="field"><span>Valor del pago</span><div class="input-group"><span class="input-prefix">$</span><input name="valor" type="number" min="0.01" max="${saldo}" step="0.01" value="${saldo}" required /></div><small>Saldo pendiente: ${money(saldo)}.</small></label>
        <label class="field span-2"><span>Método de pago</span><select name="metodoPago">${paymentMethodOptions()}</select></label>
        <label class="field span-2"><span>Número de comprobante</span><input name="numeroComprobante" type="text" maxlength="80" placeholder="Opcional" /></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Opcional"></textarea></label>
      </div>`,
    submitLabel: 'Registrar pago',
    onSubmit: async (formData) => {
      const valor = Number(formData.get('valor'));
      if (!Number.isFinite(valor) || valor <= 0) throw new Error('El valor del pago debe ser mayor que cero.');
      await api.post(`/mano-obra/${labor.id}/pagos`, {
        fecha: formData.get('fecha'),
        valor,
        metodoPago: formData.get('metodoPago'),
        numeroComprobante: formData.get('numeroComprobante') || null,
        observaciones: formData.get('observaciones') || null,
      });
      toast('Pago registrado. Ya hace parte de los gastos pagados.');
      ctx.reload();
    },
  });
}

function openPaymentsModal(labor) {
  const rows = labor.pagos || [];
  openModal({
    title: `Pagos · ${labor.responsable}`,
    subtitle: `${labor.descripcion} · ${labor.actividad_codigo} ${labor.actividad_nombre}`,
    size: 'lg',
    body: `
      <div class="stat-pair mb-2">
        <div class="stat"><span>Comprometido</span><strong>${money(labor.valor_comprometido)}</strong></div>
        <div class="stat"><span>Pagado vigente</span><strong>${money(labor.pagado)}</strong></div>
      </div>
      ${rows.length
        ? `<div class="table-wrap"><table class="data-table">
            <thead><tr><th>Fecha</th><th>Valor</th><th>Método</th><th>Comprobante</th><th>Estado</th></tr></thead>
            <tbody>${rows.map((pago) => `<tr class="${pago.anulado_en ? 'row-annulled row-muted' : ''}">
              <td>${formatDate(pago.fecha)}</td>
              <td class="num"><strong>${money(pago.valor)}</strong></td>
              <td>${esc(PAYMENT_LABEL[pago.metodo_pago] || pago.metodo_pago)}</td>
              <td>${esc(pago.numero_comprobante || '—')}</td>
              <td>${pago.anulado_en ? '<span class="badge danger">Anulado</span>' : '<span class="badge ok">Vigente</span>'}</td>
            </tr>`).join('')}</tbody>
          </table></div>
          <p class="small muted mt-1">Los pagos anulados se conservan en el historial y no suman al total pagado. Se anulan desde la vista de Gastos.</p>`
        : emptyState({ iconName: 'wallet', title: 'Sin pagos registrados', text: 'Aún no hay desembolsos para este responsable.' })}
      <div class="modal-actions"><button class="btn btn-secondary" type="button" data-modal-close>Cerrar</button></div>`,
  });
}

function openActivityDocumentModal(ctx, activityId) {
  formModal({
    title: 'Adjuntar soporte a la actividad',
    subtitle: 'Imágenes JPG, PNG, WebP o PDF. Tamaño máximo permitido por el servidor.',
    size: 'sm',
    body: `
      <div class="stack">
        <label class="field"><span>Archivo</span><input name="archivo" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required /><small>Máximo 5 MB.</small></label>
        <label class="field"><span>Descripción</span><input name="descripcion" type="text" maxlength="255" placeholder="Ej. Acta de inicio" /></label>
      </div>`,
    submitLabel: 'Adjuntar archivo',
    onSubmit: async (formData) => {
      const file = formData.get('archivo');
      if (!file || !file.name || file.size === 0) throw new Error('Selecciona un archivo.');
      const upload = new FormData();
      upload.append('archivo', file);
      upload.append('proyectoId', String(ctx.projectId));
      upload.append('actividadId', String(activityId));
      upload.append('descripcion', formData.get('descripcion') || '');
      await api.upload('/documentos', upload);
      toast('Soporte adjuntado.');
      ctx.reload();
    },
  });
}

function moneyDelta(value) {
  const amount = num(value);
  return `<span class="${amount > 0 ? 'text-danger' : amount < 0 ? 'text-ok' : 'muted'}">${money(amount, { sign: true })}</span>`;
}

function historyChanges(cambio) {
  const before = cambio.datos_antes || {};
  const after = cambio.datos_despues || {};
  const labels = {
    codigo: 'Código',
    nombre: 'Nombre',
    fecha_inicio: 'Inicio',
    fecha_fin: 'Fin',
    duracion_planificada_dias: 'Duración plan',
    estado: 'Estado',
    porcentaje_avance: 'Avance',
    activa: 'Activa',
  };
  const chips = [];
  Object.entries(labels).forEach(([key, label]) => {
    if (before[key] !== undefined && after[key] !== undefined && String(before[key]) !== String(after[key])) {
      const format = (value) => {
        if (key === 'fecha_inicio' || key === 'fecha_fin') return formatDate(value);
        if (key === 'porcentaje_avance') return `${num(value).toFixed(0)}%`;
        if (key === 'estado') return STATUS[value]?.label || value;
        if (key === 'activa') return value ? 'Sí' : 'No';
        return value ?? '—';
      };
      chips.push(`<span class="change-chip"><b>${label}:</b> ${esc(format(before[key]))} → ${esc(format(after[key]))}</span>`);
    }
  });
  return chips.length ? `<div class="history-changes">${chips.join('')}</div>` : '';
}

function renderMaterialsTab(materiales, actividad, ctx) {
  const materialBudget = materiales.reduce((sum, line) => sum + num(line.valor_presupuestado), 0);
  const materialReal = materiales.reduce((sum, line) => sum + num(line.valor_real), 0);
  const materialPaid = materiales.reduce((sum, line) => sum + num(line.pagado), 0);
  return `
    <div class="tab-panel-head">
      <div><h3>Materiales de la actividad</h3><p>Cada material tiene su propio presupuesto y sus compras reales. Puedes registrar varias compras y pagos parciales.</p></div>
      <div class="page-actions"><a class="btn btn-secondary" href="#/catalogo-materiales">${icon('catalog')} Catálogo</a><button class="btn btn-primary" type="button" data-add-material>${icon('plus')} Agregar material</button></div>
    </div>
    <div class="finance-strip">
      <div class="finance-box"><span>Presupuestado</span><strong>${money(materialBudget)}</strong><small>${materiales.length} materiales</small></div>
      <div class="finance-box"><span>Costo real en compras</span><strong>${money(materialReal)}</strong><small>${materialReal > materialBudget && materialBudget > 0 ? 'Por encima del presupuesto' : 'Compras no anuladas'}</small></div>
      <div class="finance-box"><span>Pagado</span><strong>${money(materialPaid)}</strong><small>Por pagar ${money(Math.max(0, materialReal - materialPaid))}</small></div>
    </div>
    ${materiales.length
      ? `<div class="card card-flush"><div class="table-wrap"><table class="data-table">
          <thead><tr><th>Material</th><th class="num">Presupuesto</th><th class="num">Compra real</th><th class="num">Diferencia</th><th class="num">Pagado / por pagar</th><th class="actions">Acciones</th></tr></thead>
          <tbody>${materiales.map((line) => `<tr>
            <td><div class="supplier-line"><span class="supplier-avatar material-avatar">${icon('materials')}</span><div><div class="cell-title">${esc(line.material_nombre)}</div><div class="cell-sub">${qty(line.cantidad_presupuestada)} ${esc(line.unidad_medida)} × ${money(line.precio_unitario_presupuestado)}</div></div></div></td>
            <td class="num"><strong>${money(line.valor_presupuestado)}</strong></td>
            <td class="num"><strong>${money(line.valor_real)}</strong><div class="cell-sub">${qty(line.cantidad_comprada)} ${esc(line.unidad_medida)}</div></td>
            <td class="num">${moneyDelta(line.diferencia)}</td>
            <td class="num"><strong>${money(line.pagado)}</strong><div class="cell-sub">Por pagar ${money(line.por_pagar)}</div></td>
            <td class="actions"><div class="table-actions">
              <a class="btn btn-soft btn-sm" href="#/material/${line.id}">${icon('materials')} Compras</a>
              <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit-material="${line.id}" title="Editar presupuesto">${icon('edit')}</button>
              <button class="btn btn-ghost btn-icon btn-sm text-danger" type="button" data-delete-material="${line.id}" title="Eliminar línea">${icon('trash')}</button>
            </div></td>
          </tr>`).join('')}</tbody>
        </table></div></div>`
      : emptyState({ iconName: 'materials', title: 'Aún no hay materiales presupuestados', text: 'Agrega los materiales previstos para esta actividad. Después podrás registrar compras reales y sus pagos.', action: '<button class="btn btn-primary" type="button" data-add-material>Agregar primer material</button>' })}
  `;
}

function renderLaborTab(manoObra) {
  const budget = manoObra.reduce((sum, row) => sum + num(row.valor_presupuestado), 0);
  const committed = manoObra.reduce((sum, row) => sum + num(row.valor_comprometido), 0);
  const paid = manoObra.reduce((sum, row) => sum + num(row.pagado), 0);
  return `
    <div class="tab-panel-head">
      <div><h3>Mano de obra de la actividad</h3><p>Contratos, presupuesto, valor comprometido y pagos parciales. El estado de pago se calcula automáticamente.</p></div>
      <div class="page-actions"><button class="btn btn-primary" type="button" data-add-labor>${icon('plus')} Agregar mano de obra</button></div>
    </div>
    <div class="finance-strip">
      <div class="finance-box"><span>Presupuestado</span><strong>${money(budget)}</strong><small>${manoObra.length} registros</small></div>
      <div class="finance-box"><span>Comprometido</span><strong>${money(committed)}</strong><small>Diferencia vs. presupuesto ${money(committed - budget, { sign: true })}</small></div>
      <div class="finance-box"><span>Pagado</span><strong>${money(paid)}</strong><small>Saldo pendiente ${money(Math.max(0, committed - paid))}</small></div>
    </div>
    ${manoObra.length
      ? `<div class="card card-flush"><div class="table-wrap"><table class="data-table">
          <thead><tr><th>Trabajo / responsable</th><th class="num">Presupuestado</th><th class="num">Comprometido</th><th class="num">Pagado</th><th class="num">Saldo</th><th>Estado pago</th><th class="actions">Acciones</th></tr></thead>
          <tbody>${manoObra.map((row) => `<tr>
            <td><div class="cell-title">${esc(row.descripcion)}</div><div class="cell-sub">${esc(row.responsable)}</div></td>
            <td class="num">${money(row.valor_presupuestado)}</td>
            <td class="num"><strong>${money(row.valor_comprometido)}</strong></td>
            <td class="num"><button class="link-btn" type="button" data-payments="${row.id}" title="Ver pagos">${money(row.pagado)}</button><div class="cell-sub">${(row.pagos || []).filter((pago) => !pago.anulado_en).length} pago(s)</div></td>
            <td class="num">${money(row.saldo_pendiente)}</td>
            <td>${paymentBadge(row.estado_pago)}</td>
            <td class="actions"><div class="table-actions">
              ${num(row.saldo_pendiente) > 0 ? `<button class="btn btn-soft btn-sm" type="button" data-pay-labor="${row.id}">${icon('wallet')} Pagar</button>` : ''}
              <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit-labor="${row.id}" title="Editar">${icon('edit')}</button>
              <button class="btn btn-ghost btn-icon btn-sm text-danger" type="button" data-delete-labor="${row.id}" title="Eliminar">${icon('trash')}</button>
            </div></td>
          </tr>`).join('')}</tbody>
        </table></div></div>`
      : emptyState({ iconName: 'labor', title: 'Aún no hay mano de obra registrada', text: 'Registra cada trabajo con su responsable, valor presupuestado y valor comprometido. Luego podrás hacer pagos parciales.', action: '<button class="btn btn-primary" type="button" data-add-labor>Agregar primer registro</button>' })}
  `;
}

function renderHistoryTab(historial, documentos) {
  const avances = historial.avances || [];
  const cambios = historial.cambios || [];
  return `
    <div class="tab-panel-head">
      <div><h3>Historial de modificaciones</h3><p>Cambios de avance, estado y auditoría de la actividad.</p></div>
      <div class="page-actions"><button class="btn btn-secondary" type="button" data-add-document>${icon('paperclip')} Adjuntar soporte</button></div>
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="section-head"><div><h3>Historial de avance</h3><p>${avances.length} registro(s) de progreso.</p></div></div>
        ${avances.length
          ? `<div class="history-list">${avances.map((item) => `<div class="history-item">
              <span class="history-dot">${icon('trend')}</span>
              <div class="history-body">
                <strong>${pct(item.porcentaje_anterior, 0)} ${STATUS[item.estado_anterior]?.label || item.estado_anterior} → ${pct(item.porcentaje_nuevo, 0)} ${STATUS[item.estado_nuevo]?.label || item.estado_nuevo}</strong>
                ${item.observacion ? `<p>${esc(item.observacion)}</p>` : ''}
                <div class="history-meta"><span>${esc(item.usuario_nombre || 'Sistema')}</span><span>${formatDateTime(item.fecha)}</span></div>
              </div>
            </div>`).join('')}</div>`
          : emptyState({ iconName: 'trend', title: 'Sin cambios de avance', text: 'Cuando actualices el porcentaje o el estado, cada cambio quedará registrado aquí.' })}
      </div>
      <div class="card">
        <div class="section-head"><div><h3>Auditoría de la actividad</h3><p>Creación, edición, archivado y activación.</p></div></div>
        ${cambios.length
          ? `<div class="history-list">${cambios.map((cambio) => `<div class="history-item">
              <span class="history-dot">${icon(cambio.accion === 'crear' ? 'plus' : cambio.accion === 'eliminar' ? 'trash' : 'edit')}</span>
              <div class="history-body">
                <strong>${esc(cambio.descripcion || 'Cambio registrado')}</strong>
                ${historyChanges(cambio)}
                <div class="history-meta"><span>${esc(cambio.usuario_nombre || 'Sistema')}</span><span>${formatDateTime(cambio.fecha)}</span></div>
              </div>
            </div>`).join('')}</div>`
          : emptyState({ iconName: 'file', title: 'Sin registros de auditoría', text: 'Las modificaciones de la actividad aparecerán en esta sección.' })}
      </div>
    </div>
    <div class="card mt-2">
      <div class="section-head"><div><h3>Soportes de la actividad</h3><p>Documentos e imágenes adjuntas.</p></div></div>
      ${documentos.length
        ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Documento</th><th>Descripción</th><th>Fecha</th><th></th></tr></thead><tbody>${documentos.map((doc) => `<tr>
            <td><a class="link-btn" href="/api/v1/documentos/${doc.id}/archivo" target="_blank" rel="noopener">${icon('file')} ${esc(doc.nombre_original)}</a></td>
            <td>${esc(doc.descripcion || '—')}</td>
            <td>${formatDateTime(doc.created_at)}</td>
            <td class="actions"><a class="btn btn-ghost btn-sm" href="/api/v1/documentos/${doc.id}/archivo" target="_blank" rel="noopener">Abrir</a></td>
          </tr>`).join('')}</tbody></table></div>`
        : emptyState({ iconName: 'paperclip', title: 'Sin soportes adjuntos', text: 'Puedes adjuntar actas, fotografías o comprobantes relacionados con la actividad.' })}
    </div>`;
}

export default async function render(root, ctx) {
  const activityId = ctx.params.id;
  const tab = ['materiales', 'mano-obra', 'historial'].includes(ctx.params.tab) ? ctx.params.tab : 'materiales';
  let data;
  try {
    data = await api.get(`/actividades/${activityId}`);
  } catch (error) {
    toastError(error);
    throw error;
  }
  const { actividad, materiales, mano_obra: manoObra, historial, documentos } = data;
  const budgetTotal = num(actividad.presupuesto_materiales) + num(actividad.presupuesto_mano_obra);
  const realTotal = num(actividad.costo_materiales) + num(actividad.costo_mano_obra) + num(actividad.otros_gastos);
  const base = `#/actividad/${activityId}`;

  root.innerHTML = `
    <div class="breadcrumb"><a href="#/obra">Actividades</a><span class="sep">/</span><span>${esc(actividad.etapa_codigo)} · ${esc(actividad.etapa_nombre)}</span><span class="sep">/</span><span>${esc(actividad.codigo)}</span></div>
    <div class="detail-hero">
      <div class="detail-hero-top">
        <div class="detail-title-row">
          <span class="stage-code detail-code">${esc(actividad.codigo)}</span>
          <div>
            <h2>${esc(actividad.nombre)}</h2>
            <div class="flex flex-wrap gap-sm mt-1">
              ${statusBadge(actividad.estado)}
              ${actividad.activa ? '<span class="badge ok">Activa</span>' : '<span class="badge neutral">Inactiva</span>'}
              <span class="chip">${esc(actividad.etapa_codigo)} · ${esc(actividad.etapa_nombre)}</span>
            </div>
          </div>
        </div>
        <div class="page-actions">
          <button class="btn btn-secondary" type="button" data-edit-activity>${icon('edit')} Editar</button>
          <button class="btn btn-primary" type="button" data-progress-activity>${icon('trend')} Registrar avance</button>
        </div>
      </div>
      <div class="detail-meta">
        <span>${icon('calendar')} ${formatDate(actividad.fecha_inicio)} → ${formatDate(actividad.fecha_fin)}</span>
        <span><strong>Duración planificada:</strong> ${actividad.duracion_planificada_dias ?? '—'} días</span>
        <span><strong>Días calendario:</strong> ${actividad.duracion_calendario_dias ?? '—'}</span>
        ${actividad.descripcion ? `<span><strong>Descripción:</strong> ${esc(actividad.descripcion)}</span>` : ''}
      </div>
      ${actividad.observaciones ? infoBanner(esc(actividad.observaciones)) : ''}
      <div class="detail-stat-row">
        <div class="mini-stat"><span>Avance</span><strong>${pct(actividad.porcentaje_avance, 1)}</strong><div class="mini-bar mt-1"><span style="width:${Math.min(100, num(actividad.porcentaje_avance))}%;"></span></div></div>
        <div class="mini-stat"><span>Presupuesto materiales</span><strong>${money(actividad.presupuesto_materiales)}</strong></div>
        <div class="mini-stat"><span>Presupuesto mano de obra</span><strong>${money(actividad.presupuesto_mano_obra)}</strong></div>
        <div class="mini-stat"><span>Costo real ejecutado</span><strong class="${realTotal > budgetTotal && budgetTotal > 0 ? 'text-danger' : ''}">${money(realTotal)}</strong></div>
      </div>
      <div class="finance-strip mt-2" style="margin-bottom:0;">
        <div class="finance-box"><span>Presupuesto total de la actividad</span><strong>${money(budgetTotal)}</strong><small>Materiales + mano de obra</small></div>
        <div class="finance-box"><span>Costo real</span><strong>${money(realTotal)}</strong><small>Incluye otros gastos imputados: ${money(actividad.otros_gastos)}</small></div>
        <div class="finance-box"><span>Diferencia vs. presupuesto</span><strong class="${realTotal > budgetTotal ? 'text-danger' : ''}">${money(realTotal - budgetTotal, { sign: true })}</strong><small>${realTotal > budgetTotal ? 'Sobrecosto' : 'Dentro del presupuesto o pendiente de ejecutar'}</small></div>
      </div>
    </div>

    <div class="tabs">
      <a class="tab ${tab === 'materiales' ? 'active' : ''}" href="${base}/materiales">${icon('materials')} Materiales <span class="count">${materiales.length}</span></a>
      <a class="tab ${tab === 'mano-obra' ? 'active' : ''}" href="${base}/mano-obra">${icon('labor')} Mano de obra <span class="count">${manoObra.length}</span></a>
      <a class="tab ${tab === 'historial' ? 'active' : ''}" href="${base}/historial">${icon('clock')} Historial <span class="count">${(historial.avances || []).length + (historial.cambios || []).length}</span></a>
    </div>
    <div class="tab-content">
      ${tab === 'materiales' ? renderMaterialsTab(materiales, actividad, ctx) : tab === 'mano-obra' ? renderLaborTab(manoObra) : renderHistoryTab(historial, documentos)}
    </div>
  `;

  root.querySelector('[data-edit-activity]').addEventListener('click', async () => {
    try {
      const stages = await api.get(`/proyectos/${ctx.projectId}/etapas`);
      openActivityModal({ activity: actividad, stages, ctx });
    } catch (error) {
      toastError(error);
    }
  });
  root.querySelector('[data-progress-activity]').addEventListener('click', () => openProgressModal(actividad, ctx));
  const content = root.querySelector('.tab-content');

  if (tab === 'materiales') {
    root.querySelectorAll('[data-add-material]').forEach((button) => button.addEventListener('click', () => openAddMaterialModal(ctx, activityId)));
    content.addEventListener('click', async (event) => {
      const editId = event.target.closest('[data-edit-material]')?.dataset.editMaterial;
      const deleteId = event.target.closest('[data-delete-material]')?.dataset.deleteMaterial;
      if (editId) {
        const line = materiales.find((item) => Number(item.id) === Number(editId));
        if (line) openEditMaterialModal(line, ctx);
      } else if (deleteId) {
        const line = materiales.find((item) => Number(item.id) === Number(deleteId));
        if (!line) return;
        const ok = await confirmDialog({
          title: 'Eliminar material del presupuesto',
          message: `<p>¿Eliminar <strong>${esc(line.material_nombre)}</strong> del presupuesto de esta actividad?</p><p class="small muted mt-1">Solo se permite si la línea no tiene compras registradas. Las compras existentes nunca se borran en cascada.</p>`,
          confirmLabel: 'Eliminar línea',
        });
        if (!ok) return;
        try {
          await api.delete(`/actividad-materiales/${line.id}`);
          toast('Línea de material eliminada.');
          ctx.reload();
        } catch (error) {
          toastError(error);
        }
      }
    });
  } else if (tab === 'mano-obra') {
    root.querySelector('[data-add-labor]').addEventListener('click', () => openAddLaborModal(ctx, activityId));
    content.addEventListener('click', async (event) => {
      const payId = event.target.closest('[data-pay-labor]')?.dataset.payLabor;
      const editId = event.target.closest('[data-edit-labor]')?.dataset.editLabor;
      const deleteId = event.target.closest('[data-delete-labor]')?.dataset.deleteLabor;
      const paymentsId = event.target.closest('[data-payments]')?.dataset.payments;
      const row = manoObra.find((item) => Number(item.id) === Number(payId || editId || deleteId || paymentsId));
      if (!row) return;
      if (payId) openLaborPaymentModal(row, ctx);
      else if (editId) openEditLaborModal(row, ctx);
      else if (paymentsId) openPaymentsModal(row);
      else if (deleteId) {
        const ok = await confirmDialog({
          title: 'Eliminar mano de obra',
          message: `<p>¿Eliminar <strong>${esc(row.descripcion)}</strong> de ${esc(row.responsable)}?</p><p class="small muted mt-1">Solo se permite si no tiene pagos registrados, para no perder trazabilidad financiera.</p>`,
          confirmLabel: 'Eliminar registro',
        });
        if (!ok) return;
        try {
          await api.delete(`/mano-obra/${row.id}`);
          toast('Registro de mano de obra eliminado.');
          ctx.reload();
        } catch (error) {
          toastError(error);
        }
      }
    });
  } else {
    root.querySelector('[data-add-document]').addEventListener('click', () => openActivityDocumentModal(ctx, activityId));
  }
}
