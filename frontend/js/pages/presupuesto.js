import { api } from '../api.js';
import { confirmDialog, emptyState, formModal, icon, toast, toastError } from '../ui.js';
import { MANUAL_TYPES, TYPE_LABEL, esc, money, num } from '../utils.js';

function budgetTypeOptions(selected = 'otro') {
  return MANUAL_TYPES.map((item) => `<option value="${item.value}" ${item.value === selected ? 'selected' : ''}>${item.label}</option>`).join('');
}

function openBudgetItemModal(item, ctx) {
  const editing = Boolean(item);
  formModal({
    title: editing ? 'Editar partida presupuestal' : 'Nueva partida presupuestal',
    subtitle: 'Presupuesto para transporte, herramientas, imprevistos u otros conceptos que no se cargan por actividad.',
    size: 'md',
    body: `
      <div class="form-grid">
        <label class="field"><span>Tipo</span><select name="tipo" required>${budgetTypeOptions(item?.tipo || 'otro')}</select></label>
        <label class="field"><span>Categoría</span><input name="categoria" type="text" maxlength="80" value="${esc(item?.categoria || '')}" placeholder="Ej. Fletes, alquiler de mezcladora" required /></label>
        <label class="field span-2"><span>Descripción</span><input name="descripcion" type="text" maxlength="255" value="${esc(item?.descripcion || '')}" placeholder="Concepto del presupuesto" required /></label>
        <label class="field"><span>Valor presupuestado</span><div class="input-group"><span class="input-prefix">$</span><input name="valorPresupuestado" type="number" min="0" step="0.01" value="${esc(item?.valor_presupuestado ?? '')}" required /><span class="input-suffix">COP</span></div></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Opcional">${esc(item?.observaciones || '')}</textarea></label>
      </div>`,
    submitLabel: editing ? 'Guardar cambios' : 'Crear partida',
    onSubmit: async (formData) => {
      const payload = {
        tipo: formData.get('tipo'),
        categoria: String(formData.get('categoria') || '').trim(),
        descripcion: String(formData.get('descripcion') || '').trim(),
        valorPresupuestado: Number(formData.get('valorPresupuestado')),
        observaciones: formData.get('observaciones') || null,
      };
      if (!payload.categoria || !payload.descripcion) throw new Error('La categoría y la descripción son obligatorias.');
      if (!Number.isFinite(payload.valorPresupuestado) || payload.valorPresupuestado < 0) throw new Error('El valor presupuestado no es válido.');
      if (editing) {
        await api.patch(`/presupuesto-partidas/${item.id}`, payload);
        toast('Partida presupuestal actualizada.');
      } else {
        await api.post(`/proyectos/${ctx.projectId}/presupuesto-partidas`, payload);
        toast('Partida presupuestal creada.');
      }
      ctx.reload();
    },
  });
}

export default async function render(root, ctx) {
  let dashboard;
  let items;
  try {
    [dashboard, items] = await Promise.all([
      api.get(`/proyectos/${ctx.projectId}/dashboard`),
      api.get(`/proyectos/${ctx.projectId}/presupuesto-partidas`),
    ]);
  } catch (error) {
    toastError(error);
    throw error;
  }
  const f = dashboard.finanzas;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Presupuesto del proyecto</h2>
        <p>El presupuesto total reúne los materiales y la mano de obra presupuestados en las actividades, más las partidas de otros conceptos registradas aquí.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button" data-add-item>${icon('plus')} Nueva partida</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card featured"><div class="kpi-top"><span class="kpi-label">Presupuesto total</span><span class="kpi-icon">${icon('wallet')}</span></div><div class="kpi-value">${money(f.presupuestoTotal)}</div><div class="kpi-foot">Materiales + mano de obra + otros conceptos</div></div>
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Materiales</span><span class="kpi-icon">${icon('materials')}</span></div><div class="kpi-value">${money(f.presupuestoMateriales)}</div><div class="kpi-foot">Presupuestado por actividad</div></div>
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Mano de obra</span><span class="kpi-icon">${icon('labor')}</span></div><div class="kpi-value">${money(f.presupuestoManoObra)}</div><div class="kpi-foot">Presupuestado por actividad</div></div>
      <div class="kpi-card ok"><div class="kpi-top"><span class="kpi-label">Otros conceptos</span><span class="kpi-icon">${icon('budget')}</span></div><div class="kpi-value">${money(f.presupuestoOtros)}</div><div class="kpi-foot">Partidas de este módulo</div></div>
    </div>

    <div class="card mb-2">
      <div class="section-head"><div><h3>Ejecución frente al presupuesto</h3><p>El costo real de materiales y mano de obra corresponde a lo comprometido; otros gastos corresponde a lo pagado.</p></div></div>
      <div class="finance-strip" style="margin-bottom:0;">
        <div class="finance-box"><span>Presupuesto total</span><strong>${money(f.presupuestoTotal)}</strong><small>Base de comparación</small></div>
        <div class="finance-box"><span>Costo real ejecutado</span><strong>${money(f.totalEjecutado)}</strong><small>${f.porcentajeEjecutado.toLocaleString('es-CO', { maximumFractionDigits: 1 })} % ejecutado</small></div>
        <div class="finance-box"><span>Saldo disponible</span><strong class="${num(f.saldoDisponible) < 0 ? 'text-danger' : ''}">${money(f.saldoDisponible)}</strong><small>Variación ${money(f.variacionPresupuestal, { sign: true })}</small></div>
      </div>
      <div class="flex flex-wrap gap-sm mt-2">
        <span class="chip">${icon('clock')} Por pagar <strong>${money(f.porPagar)}</strong></span>
        <span class="chip">Pagado <strong>${money(f.totalPagado)}</strong></span>
        <span class="chip">Comprometido <strong>${money(f.totalComprometido)}</strong></span>
      </div>
    </div>

    <div class="info-banner">${icon('info')}<div><strong>¿Dónde se registra cada presupuesto?</strong> Los materiales y la mano de obra se presupuestan dentro de cada actividad (vista <a class="link-btn" href="#/obra">Actividades</a>). Las partidas de este módulo cubren transporte, herramientas, imprevistos y otros conceptos generales.</div></div>

    <div class="section-head">
      <div><h3>Partidas de otros conceptos</h3><p>Presupuesto general del proyecto que no depende de una actividad específica.</p></div>
    </div>
    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Partida</th><th>Tipo</th><th>Categoría</th><th class="num">Valor presupuestado</th><th>Estado</th><th class="actions">Acciones</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span>${items.length} partida(s) en el historial.</span><span>Las partidas anuladas no suman al presupuesto vigente.</span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');

  function paint() {
    if (!items.length) {
      tbody.innerHTML = `<tr><td colspan="6">${emptyState({
        iconName: 'budget',
        title: 'Aún no hay partidas de otros conceptos',
        text: 'Agrega un presupuesto para transporte, herramientas, imprevistos u otros gastos generales. Si no los necesitas, el presupuesto de actividades ya suma al total.',
        action: '<button class="btn btn-primary" type="button" data-add-empty>Crear primera partida</button>',
      })}</td></tr>`;
      tbody.querySelector('[data-add-empty]')?.addEventListener('click', () => openBudgetItemModal(null, ctx));
      return;
    }
    tbody.innerHTML = items
      .map(
        (item) => `<tr class="${item.activo ? '' : 'row-muted'}">
          <td><div class="cell-title">${esc(item.descripcion)}</div>${item.observaciones ? `<div class="cell-sub">${esc(item.observaciones)}</div>` : ''}</td>
          <td><span class="badge no-dot">${esc(TYPE_LABEL[item.tipo] || item.tipo)}</span></td>
          <td>${esc(item.categoria)}</td>
          <td class="num"><strong>${money(item.valor_presupuestado)}</strong></td>
          <td>${item.activo ? '<span class="badge ok">Vigente</span>' : '<span class="badge neutral">Anulada</span>'}</td>
          <td class="actions"><div class="table-actions">
            <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit="${item.id}" title="Editar">${icon('edit')}</button>
            <button class="btn btn-ghost btn-sm ${item.activo ? 'text-danger' : ''}" type="button" data-toggle="${item.id}">${item.activo ? 'Anular' : 'Reactivar'}</button>
          </div></td>
        </tr>`,
      )
      .join('');
  }

  tbody.addEventListener('click', async (event) => {
    const editId = event.target.closest('[data-edit]')?.dataset.edit;
    const toggleId = event.target.closest('[data-toggle]')?.dataset.toggle;
    if (editId) {
      const item = items.find((row) => Number(row.id) === Number(editId));
      if (item) openBudgetItemModal(item, ctx);
    } else if (toggleId) {
      const item = items.find((row) => Number(row.id) === Number(toggleId));
      if (!item) return;
      if (item.activo) {
        const ok = await confirmDialog({
          title: 'Anular partida presupuestal',
          message: `<p>¿Anular <strong>${esc(item.descripcion)}</strong> por ${money(item.valor_presupuestado)}?</p><p class="small muted mt-1">Dejará de sumar al presupuesto vigente. Se conserva en el historial y puedes reactivarla.</p>`,
          confirmLabel: 'Anular partida',
        });
        if (!ok) return;
      }
      try {
        if (item.activo) await api.delete(`/presupuesto-partidas/${item.id}`);
        else await api.patch(`/presupuesto-partidas/${item.id}`, { activo: true });
        toast(item.activo ? 'Partida anulada. El historial se conserva.' : 'Partida reactivada.');
        ctx.reload();
      } catch (error) {
        toastError(error);
      }
    }
  });
  root.querySelector('[data-add-item]').addEventListener('click', () => openBudgetItemModal(null, ctx));
  paint();
}
