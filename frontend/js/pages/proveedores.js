import { api } from '../api.js';
import { confirmDialog, emptyState, formModal, icon, toast, toastError } from '../ui.js';
import { esc, formatDateTime, initials, money } from '../utils.js';

function openSupplierModal(supplier, ctx) {
  const editing = Boolean(supplier);
  formModal({
    title: editing ? 'Editar proveedor' : 'Nuevo proveedor',
    subtitle: 'Se usa para compras de materiales y gastos con proveedor registrado.',
    size: 'md',
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Nombre o razón social</span><input name="nombre" type="text" maxlength="180" value="${esc(supplier?.nombre || '')}" required /></label>
        <label class="field"><span>NIT</span><input name="nit" type="text" maxlength="40" value="${esc(supplier?.nit || '')}" placeholder="Opcional" /></label>
        <label class="field"><span>Contacto</span><input name="contacto" type="text" maxlength="120" value="${esc(supplier?.contacto || '')}" placeholder="Persona de contacto" /></label>
        <label class="field"><span>Teléfono</span><input name="telefono" type="text" maxlength="50" value="${esc(supplier?.telefono || '')}" /></label>
        <label class="field"><span>Correo</span><input name="email" type="email" maxlength="190" value="${esc(supplier?.email || '')}" /></label>
        <label class="field span-2"><span>Dirección</span><input name="direccion" type="text" maxlength="255" value="${esc(supplier?.direccion || '')}" /></label>
        <label class="field span-2"><span>Notas</span><textarea name="notas" rows="2" maxlength="5000">${esc(supplier?.notas || '')}</textarea></label>
      </div>`,
    submitLabel: editing ? 'Guardar cambios' : 'Crear proveedor',
    onSubmit: async (formData) => {
      const payload = {
        nombre: String(formData.get('nombre') || '').trim(),
        nit: formData.get('nit') || null,
        contacto: formData.get('contacto') || null,
        telefono: formData.get('telefono') || null,
        email: formData.get('email') || null,
        direccion: formData.get('direccion') || null,
        notas: formData.get('notas') || null,
      };
      if (!payload.nombre) throw new Error('El nombre del proveedor es obligatorio.');
      if (editing) {
        await api.patch(`/proveedores/${supplier.id}`, payload);
        toast('Proveedor actualizado.');
      } else {
        await api.post(`/proyectos/${ctx.projectId}/proveedores`, payload);
        toast('Proveedor creado.');
      }
      ctx.reload();
    },
  });
}

export default async function render(root, ctx) {
  let suppliers;
  try {
    suppliers = await api.get(`/proyectos/${ctx.projectId}/proveedores?incluirInactivos=true`);
  } catch (error) {
    toastError(error);
    throw error;
  }

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Proveedores</h2>
        <p>Directorio de proveedores para compras de materiales y gastos. Desactivar un proveedor conserva su historial de compras.</p>
      </div>
      <div class="page-actions"><button class="btn btn-primary" type="button" data-add-supplier>${icon('plus')} Nuevo proveedor</button></div>
    </div>

    <div class="filter-bar">
      <label class="field search"><span>Buscar</span><div class="search-wrap">${icon('search')}<input type="text" data-q placeholder="Nombre, NIT, contacto o correo..." autocomplete="off" /></div></label>
      <label class="field"><span>Estado</span><select data-active><option value="">Todos</option><option value="true">Solo activos</option><option value="false">Solo inactivos</option></select></label>
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Proveedor</th><th>Contacto</th><th class="num">Compras</th><th class="num">Valor comprado</th><th>Estado</th><th class="actions">Acciones</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span data-count></span><span>Valor comprado: compras no anuladas en COP.</span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');
  const countEl = root.querySelector('[data-count]');
  const search = root.querySelector('[data-q]');
  const active = root.querySelector('[data-active]');

  function paint() {
    const term = search.value.trim().toLowerCase();
    const rows = suppliers.filter((supplier) => {
      if (active.value === 'true' && !supplier.activo) return false;
      if (active.value === 'false' && supplier.activo) return false;
      if (term && !`${supplier.nombre} ${supplier.nit || ''} ${supplier.contacto || ''} ${supplier.email || ''} ${supplier.telefono || ''}`.toLowerCase().includes(term)) return false;
      return true;
    });
    countEl.textContent = `Mostrando ${rows.length} de ${suppliers.length} proveedores.`;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="6">${emptyState({
        iconName: 'suppliers',
        title: suppliers.length ? 'No hay proveedores con estos filtros' : 'Aún no hay proveedores',
        text: suppliers.length ? 'Ajusta la búsqueda o el estado.' : 'Registra los proveedores que usarás en compras de materiales.',
        action: suppliers.length ? '' : '<button class="btn btn-primary" type="button" data-add-empty>Crear primer proveedor</button>',
      })}</td></tr>`;
      tbody.querySelector('[data-add-empty]')?.addEventListener('click', () => openSupplierModal(null, ctx));
      return;
    }
    tbody.innerHTML = rows
      .map(
        (supplier) => `<tr class="${supplier.activo ? '' : 'row-muted'}">
          <td><div class="supplier-line"><span class="supplier-avatar">${esc(initials(supplier.nombre))}</span><div><div class="cell-title">${esc(supplier.nombre)}</div><div class="cell-sub">${supplier.nit ? `NIT ${esc(supplier.nit)}` : 'Sin NIT registrado'}</div></div></div></td>
          <td><div class="cell-title">${esc(supplier.contacto || '—')}</div><div class="cell-sub">${esc(supplier.telefono || '')}${supplier.telefono && supplier.email ? ' · ' : ''}${esc(supplier.email || '')}</div></td>
          <td class="num">${supplier.compras}</td>
          <td class="num"><strong>${money(supplier.valor_compras)}</strong></td>
          <td>${supplier.activo ? '<span class="badge ok">Activo</span>' : '<span class="badge neutral">Inactivo</span>'}</td>
          <td class="actions"><div class="table-actions">
            <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit="${supplier.id}" title="Editar">${icon('edit')}</button>
            <button class="btn btn-ghost btn-sm ${supplier.activo ? 'text-danger' : ''}" type="button" data-toggle="${supplier.id}">${supplier.activo ? 'Desactivar' : 'Activar'}</button>
          </div></td>
        </tr>`,
      )
      .join('');
  }

  tbody.addEventListener('click', async (event) => {
    const editId = event.target.closest('[data-edit]')?.dataset.edit;
    const toggleId = event.target.closest('[data-toggle]')?.dataset.toggle;
    if (editId) {
      const supplier = suppliers.find((item) => Number(item.id) === Number(editId));
      if (supplier) openSupplierModal(supplier, ctx);
    } else if (toggleId) {
      const supplier = suppliers.find((item) => Number(item.id) === Number(toggleId));
      if (!supplier) return;
      if (supplier.activo) {
        const ok = await confirmDialog({
          title: 'Desactivar proveedor',
          message: `<p>¿Desactivar <strong>${esc(supplier.nombre)}</strong>?</p><p class="small muted mt-1">No se borrarán sus compras ni gastos anteriores. Solo dejará de estar disponible para nuevas compras.</p>`,
          confirmLabel: 'Desactivar',
        });
        if (!ok) return;
      }
      try {
        await api.patch(`/proveedores/${supplier.id}`, { activo: !supplier.activo });
        toast(supplier.activo ? 'Proveedor desactivado.' : 'Proveedor activado.');
        ctx.reload();
      } catch (error) {
        toastError(error);
      }
    }
  });
  search.addEventListener('input', paint);
  active.addEventListener('change', paint);
  root.querySelector('[data-add-supplier]').addEventListener('click', () => openSupplierModal(null, ctx));
  paint();
}
