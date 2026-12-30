import { api } from '../api.js';
import { confirmDialog, emptyState, formModal, icon, toast, toastError } from '../ui.js';
import { esc, money } from '../utils.js';

function openMaterialModal(material, ctx) {
  const editing = Boolean(material);
  formModal({
    title: editing ? 'Editar material' : 'Nuevo material',
    subtitle: 'El catálogo es propio del proyecto y se reutiliza en las actividades.',
    size: 'sm',
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Nombre del material</span><input name="nombre" type="text" maxlength="180" value="${esc(material?.nombre || '')}" placeholder="Ej. Cemento gris" required /></label>
        <label class="field"><span>Unidad de medida</span><input name="unidadMedida" type="text" maxlength="40" value="${esc(material?.unidad_medida || '')}" placeholder="Ej. bulto, m³, kg" required /></label>
        <label class="field"><span>Descripción</span><textarea name="descripcion" rows="2" maxlength="5000" placeholder="Opcional">${esc(material?.descripcion || '')}</textarea></label>
      </div>`,
    submitLabel: editing ? 'Guardar cambios' : 'Crear material',
    onSubmit: async (formData) => {
      const payload = {
        nombre: String(formData.get('nombre') || '').trim(),
        unidadMedida: String(formData.get('unidadMedida') || '').trim(),
        descripcion: formData.get('descripcion') || null,
      };
      if (!payload.nombre || !payload.unidadMedida) throw new Error('El nombre y la unidad de medida son obligatorios.');
      if (editing) {
        await api.patch(`/materiales/${material.id}`, payload);
        toast('Material actualizado.');
      } else {
        await api.post(`/proyectos/${ctx.projectId}/materiales`, payload);
        toast('Material creado.');
      }
      ctx.reload();
    },
  });
}

export default async function render(root, ctx) {
  let materials;
  try {
    materials = await api.get(`/proyectos/${ctx.projectId}/materiales?incluirInactivos=true`);
  } catch (error) {
    toastError(error);
    throw error;
  }

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Catálogo de materiales</h2>
        <p>Materiales disponibles para presupuestar y comprar en las actividades. Desactivar un material no borra sus líneas ni su historial.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button" data-add-material>${icon('plus')} Nuevo material</button>
      </div>
    </div>

    <div class="filter-bar">
      <label class="field search"><span>Buscar</span><div class="search-wrap">${icon('search')}<input type="text" data-q placeholder="Nombre, unidad o descripción..." autocomplete="off" /></div></label>
      <label class="field"><span>Estado</span><select data-active><option value="">Todos</option><option value="true">Solo activos</option><option value="false">Solo inactivos</option></select></label>
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Material</th><th>Unidad</th><th>Descripción</th><th class="num">Líneas en uso</th><th class="num">Presupuestado</th><th>Estado</th><th class="actions">Acciones</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span data-count></span><span>Los materiales inactivos no se pueden agregar a nuevas líneas.</span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');
  const countEl = root.querySelector('[data-count]');
  const search = root.querySelector('[data-q]');
  const active = root.querySelector('[data-active]');

  function paint() {
    const term = search.value.trim().toLowerCase();
    const rows = materials.filter((material) => {
      if (active.value === 'true' && !material.activo) return false;
      if (active.value === 'false' && material.activo) return false;
      if (term && !`${material.nombre} ${material.unidad_medida} ${material.descripcion || ''}`.toLowerCase().includes(term)) return false;
      return true;
    });
    countEl.textContent = `Mostrando ${rows.length} de ${materials.length} materiales.`;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7">${emptyState({
        iconName: 'catalog',
        title: materials.length ? 'No hay materiales con estos filtros' : 'Tu catálogo está vacío',
        text: materials.length ? 'Ajusta la búsqueda o el estado.' : 'Crea los materiales que usarás en la obra para poder presupuestarlos por actividad.',
        action: materials.length ? '' : '<button class="btn btn-primary" type="button" data-add-empty>Crear primer material</button>',
      })}</td></tr>`;
      tbody.querySelector('[data-add-empty]')?.addEventListener('click', () => openMaterialModal(null, ctx));
      return;
    }
    tbody.innerHTML = rows
      .map(
        (material) => `<tr class="${material.activo ? '' : 'row-muted'}">
          <td><div class="supplier-line"><span class="supplier-avatar material-avatar">${icon('materials')}</span><div class="cell-title">${esc(material.nombre)}</div></div></td>
          <td><span class="chip">${esc(material.unidad_medida)}</span></td>
          <td><div class="cell-sub">${esc(material.descripcion || '—')}</div></td>
          <td class="num">${material.usos}</td>
          <td class="num">${money(material.presupuesto)}</td>
          <td>${material.activo ? '<span class="badge ok">Activo</span>' : '<span class="badge neutral">Inactivo</span>'}</td>
          <td class="actions"><div class="table-actions">
            <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit="${material.id}" title="Editar">${icon('edit')}</button>
            <button class="btn btn-ghost btn-sm ${material.activo ? 'text-danger' : ''}" type="button" data-toggle="${material.id}">${material.activo ? 'Desactivar' : 'Activar'}</button>
          </div></td>
        </tr>`,
      )
      .join('');
  }

  tbody.addEventListener('click', async (event) => {
    const editId = event.target.closest('[data-edit]')?.dataset.edit;
    const toggleId = event.target.closest('[data-toggle]')?.dataset.toggle;
    if (editId) {
      const material = materials.find((item) => Number(item.id) === Number(editId));
      if (material) openMaterialModal(material, ctx);
    } else if (toggleId) {
      const material = materials.find((item) => Number(item.id) === Number(toggleId));
      if (!material) return;
      if (material.activo) {
        const ok = await confirmDialog({
          title: 'Desactivar material',
          message: `<p>¿Desactivar <strong>${esc(material.nombre)}</strong>?</p><p class="small muted mt-1">No se borrarán las líneas presupuestales ni las compras existentes. Solo dejará de estar disponible para nuevas líneas.</p>`,
          confirmLabel: 'Desactivar',
        });
        if (!ok) return;
      }
      try {
        await api.patch(`/materiales/${material.id}`, { activo: !material.activo });
        toast(material.activo ? 'Material desactivado.' : 'Material activado.');
        ctx.reload();
      } catch (error) {
        toastError(error);
      }
    }
  });
  search.addEventListener('input', paint);
  active.addEventListener('change', paint);
  root.querySelector('[data-add-material]').addEventListener('click', () => openMaterialModal(null, ctx));
  paint();
}
