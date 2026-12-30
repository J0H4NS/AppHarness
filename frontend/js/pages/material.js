import { api } from '../api.js';
import { openEditMaterialModal } from './actividad.js';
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
  PAYMENT_METHODS,
  PAYMENT_LABEL,
  errorMessage,
  esc,
  formatDate,
  isoToday,
  money,
  num,
  qty,
} from '../utils.js';

const fieldValue = (value) => esc(value ?? '');

function supplierOptions(suppliers, selectedId, { includeInactive = false } = {}) {
  return suppliers
    .filter((supplier) => includeInactive || supplier.activo)
    .map(
      (supplier) =>
        `<option value="${supplier.id}" ${Number(supplier.id) === Number(selectedId) ? 'selected' : ''}>${esc(supplier.nombre)}${supplier.activo ? '' : ' (inactivo)'}</option>`,
    )
    .join('');
}

function methodOptions(selected = 'transferencia') {
  return PAYMENT_METHODS.map((method) => `<option value="${method.value}" ${method.value === selected ? 'selected' : ''}>${method.label}</option>`).join('');
}

function openAddPurchaseModal(line, suppliers, ctx) {
  const activeSuppliers = suppliers.filter((supplier) => supplier.activo);
  if (!activeSuppliers.length) {
    toast('Primero registra al menos un proveedor activo.', 'warning');
    ctx.navigate('#/proveedores');
    return;
  }
  formModal({
    title: 'Registrar compra de material',
    subtitle: `${line.material_nombre} · ${line.actividad_codigo} ${line.actividad_nombre}`,
    size: 'lg',
    body: `
      <div class="form-grid">
        <div class="form-section-title span-2">Datos de la compra</div>
        <label class="field"><span>Fecha de compra</span><input name="fechaCompra" type="date" value="${isoToday()}" required /></label>
        <label class="field"><span>Proveedor</span><select name="proveedorId" required>${supplierOptions(suppliers, '', { includeInactive: false })}</select></label>
        <label class="field"><span>Cantidad real adquirida</span><div class="input-group"><input name="cantidad" type="number" min="0.001" step="0.001" placeholder="0" required /><span class="input-suffix">${esc(line.unidad_medida)}</span></div></label>
        <label class="field"><span>Precio unitario real</span><div class="input-group"><span class="input-prefix">$</span><input name="precioUnitario" type="number" min="0" step="0.01" value="${fieldValue(line.precio_unitario_presupuestado)}" required /><span class="input-suffix">COP</span></div></label>
        <label class="field"><span>Número de factura o comprobante</span><input name="numeroFactura" type="text" maxlength="80" placeholder="Opcional" /></label>
        <label class="field"><span>Observaciones</span><input name="observaciones" type="text" maxlength="5000" placeholder="Opcional" /></label>
        <div class="span-2"><div class="divider" style="margin:4px 0;"></div></div>
        <div class="span-2">
          <label class="checkbox"><input type="checkbox" name="pagoAhora" /> Registrar pago ahora (opcional)</label>
          <small class="field-hint">Si no lo marcas, la compra queda como compromiso pendiente de pago. Podrás registrar pagos parciales después.</small>
        </div>
        <div class="span-2 hidden" data-payment-fields>
          <div class="form-grid">
            <label class="field"><span>Fecha de pago</span><input name="fechaPago" type="date" value="${isoToday()}" /></label>
            <label class="field"><span>Valor pagado</span><div class="input-group"><span class="input-prefix">$</span><input name="valorPago" type="number" min="0.01" step="0.01" placeholder="Valor total o pago parcial" /><span class="input-suffix">COP</span></div></label>
            <label class="field"><span>Método de pago</span><select name="metodoPago">${methodOptions()}</select></label>
            <label class="field"><span>Comprobante de pago</span><input name="numeroComprobante" type="text" maxlength="80" placeholder="Opcional" /></label>
            <label class="field span-2"><span>Observaciones del pago</span><input name="observacionesPago" type="text" maxlength="5000" placeholder="Opcional" /></label>
          </div>
        </div>
      </div>`,
    submitLabel: 'Registrar compra',
    onMount: ({ form }) => {
      const checkbox = form.querySelector('[name="pagoAhora"]');
      const fields = form.querySelector('[data-payment-fields]');
      checkbox.addEventListener('change', () => fields.classList.toggle('hidden', !checkbox.checked));
    },
    onSubmit: async (formData) => {
      const cantidad = Number(formData.get('cantidad'));
      const precioUnitario = Number(formData.get('precioUnitario'));
      const proveedorId = Number(formData.get('proveedorId'));
      if (!proveedorId) throw new Error('Selecciona un proveedor.');
      if (!Number.isFinite(cantidad) || cantidad <= 0) throw new Error('La cantidad debe ser mayor que cero.');
      if (!Number.isFinite(precioUnitario) || precioUnitario < 0) throw new Error('El precio unitario es obligatorio.');

      const payload = {
        fechaCompra: formData.get('fechaCompra'),
        cantidad,
        precioUnitario,
        proveedorId,
        numeroFactura: formData.get('numeroFactura') || null,
        observaciones: formData.get('observaciones') || null,
      };
      if (formData.get('pagoAhora')) {
        const valor = Number(formData.get('valorPago'));
        const total = Math.round(cantidad * precioUnitario * 100) / 100;
        if (!Number.isFinite(valor) || valor <= 0) throw new Error('Indica un valor de pago mayor que cero.');
        if (valor > total) throw new Error('El pago inicial no puede superar el valor total de la compra.');
        payload.pago = {
          fecha: formData.get('fechaPago') || isoToday(),
          valor,
          metodoPago: formData.get('metodoPago'),
          numeroComprobante: formData.get('numeroComprobante') || null,
          observaciones: formData.get('observacionesPago') || null,
        };
      }
      await api.post(`/actividad-materiales/${line.id}/compras`, payload);
      toast(payload.pago ? 'Compra y pago registrados.' : 'Compra registrada como compromiso pendiente de pago.');
      ctx.reload();
    },
  });
}

function openEditPurchaseModal(purchase, suppliers, ctx) {
  formModal({
    title: 'Editar compra',
    subtitle: `${purchase.material_nombre} · ${purchase.actividad_codigo} ${purchase.actividad_nombre}`,
    size: 'md',
    body: `
      <div class="form-grid">
        <label class="field"><span>Fecha de compra</span><input name="fechaCompra" type="date" value="${fieldValue(purchase.fecha_compra)}" required /></label>
        <label class="field"><span>Proveedor</span><select name="proveedorId" required>${supplierOptions(suppliers, purchase.proveedor_id, { includeInactive: true })}</select></label>
        <label class="field"><span>Cantidad real adquirida</span><input name="cantidad" type="number" min="0.001" step="0.001" value="${fieldValue(purchase.cantidad)}" required /></label>
        <label class="field"><span>Precio unitario real</span><div class="input-group"><span class="input-prefix">$</span><input name="precioUnitario" type="number" min="0" step="0.01" value="${fieldValue(purchase.precio_unitario)}" required /></div></label>
        <label class="field"><span>Número de factura</span><input name="numeroFactura" type="text" maxlength="80" value="${fieldValue(purchase.numero_factura)}" /></label>
        <label class="field"><span>Observaciones</span><input name="observaciones" type="text" maxlength="5000" value="${fieldValue(purchase.observaciones)}" /></label>
      </div>
      <p class="small muted mt-1">El nuevo total no puede ser menor que los pagos vigentes (${money(purchase.pagado)}).</p>`,
    submitLabel: 'Guardar cambios',
    onSubmit: async (formData) => {
      await api.patch(`/compras-materiales/${purchase.id}`, {
        fechaCompra: formData.get('fechaCompra'),
        proveedorId: Number(formData.get('proveedorId')),
        cantidad: Number(formData.get('cantidad')),
        precioUnitario: Number(formData.get('precioUnitario')),
        numeroFactura: formData.get('numeroFactura') || null,
        observaciones: formData.get('observaciones') || null,
      });
      toast('Compra actualizada.');
      ctx.reload();
    },
  });
}

function openAddPurchasePaymentModal(purchase, ctx) {
  const pendiente = Math.max(0, num(purchase.por_pagar));
  formModal({
    title: 'Registrar pago de compra',
    subtitle: `${purchase.material_nombre} · Factura ${purchase.numero_factura || 'sin número'}`,
    size: 'sm',
    body: `
      <div class="form-grid">
        <label class="field"><span>Fecha de pago</span><input name="fecha" type="date" value="${isoToday()}" required /></label>
        <label class="field"><span>Valor</span><div class="input-group"><span class="input-prefix">$</span><input name="valor" type="number" min="0.01" max="${pendiente}" step="0.01" value="${pendiente}" required /></div><small>Saldo por pagar: ${money(pendiente)}</small></label>
        <label class="field span-2"><span>Método de pago</span><select name="metodoPago">${methodOptions()}</select></label>
        <label class="field span-2"><span>Comprobante de pago</span><input name="numeroComprobante" type="text" maxlength="80" placeholder="Opcional" /></label>
        <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Opcional"></textarea></label>
      </div>`,
    submitLabel: 'Registrar pago',
    onSubmit: async (formData) => {
      const valor = Number(formData.get('valor'));
      if (!Number.isFinite(valor) || valor <= 0) throw new Error('El valor del pago debe ser mayor que cero.');
      if (valor > pendiente + 0.005) throw new Error('El pago supera el saldo pendiente de la compra.');
      await api.post(`/compras-materiales/${purchase.id}/pagos`, {
        fecha: formData.get('fecha'),
        valor,
        metodoPago: formData.get('metodoPago'),
        numeroComprobante: formData.get('numeroComprobante') || null,
        observaciones: formData.get('observaciones') || null,
      });
      toast('Pago registrado.');
      ctx.reload();
    },
  });
}

function openAnnulPurchaseModal(purchase, ctx) {
  formModal({
    title: 'Anular compra',
    subtitle: `${purchase.material_nombre} · ${money(purchase.valor_total)}`,
    size: 'sm',
    body: `
      <p class="small muted">La compra se conserva en el historial, pero dejará de contar como compromiso y costo real. Si tiene pagos vigentes, anúlalos primero.</p>
      <label class="field mt-2"><span>Motivo de anulación</span><textarea name="motivo" rows="2" maxlength="300" placeholder="Opcional"></textarea></label>`,
    submitLabel: 'Anular compra',
    danger: true,
    onSubmit: async (formData) => {
      await api.post(`/compras-materiales/${purchase.id}/anular`, { motivo: formData.get('motivo') || null });
      toast('Compra anulada. El historial se conserva.');
      ctx.reload();
    },
  });
}

function openAnnulPaymentModal(payment, ctx) {
  formModal({
    title: 'Anular pago',
    subtitle: `${money(payment.valor)} · ${formatDate(payment.fecha)}`,
    size: 'sm',
    body: `
      <p class="small muted">El pago seguirá visible con estado anulado y dejará de sumar al total pagado.</p>
      <label class="field mt-2"><span>Motivo de anulación</span><textarea name="motivo" rows="2" maxlength="300" placeholder="Opcional"></textarea></label>`,
    submitLabel: 'Anular pago',
    danger: true,
    onSubmit: async (formData) => {
      await api.post(`/gastos/${payment.id}/anular`, { motivo: formData.get('motivo') || null });
      toast('Pago anulado.');
      ctx.reload();
    },
  });
}

function openPurchaseDocumentModal(purchase, ctx) {
  formModal({
    title: 'Adjuntar soporte de compra',
    subtitle: `${purchase.material_nombre} · ${formatDate(purchase.fecha_compra)}`,
    size: 'sm',
    body: `
      <div class="stack">
        <label class="field"><span>Archivo</span><input name="archivo" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required /><small>Factura, recibo o fotografía. Máximo 5 MB.</small></label>
        <label class="field"><span>Descripción</span><input name="descripcion" type="text" maxlength="255" placeholder="Ej. Factura de compra" /></label>
      </div>`,
    submitLabel: 'Adjuntar archivo',
    onSubmit: async (formData) => {
      const file = formData.get('archivo');
      if (!file || !file.name || file.size === 0) throw new Error('Selecciona un archivo.');
      const upload = new FormData();
      upload.append('archivo', file);
      upload.append('proyectoId', String(ctx.projectId));
      upload.append('compraMaterialId', String(purchase.id));
      upload.append('descripcion', formData.get('descripcion') || '');
      await api.upload('/documentos', upload);
      toast('Soporte adjuntado a la compra.');
      ctx.reload();
    },
  });
}

function purchaseCard(purchase) {
  const activePayments = (purchase.pagos || []).filter((pago) => !pago.anulado_en);
  const canPay = !purchase.anulada_en && num(purchase.por_pagar) > 0;
  return `<article class="purchase-card ${purchase.anulada_en ? 'row-muted' : ''}">
    <div class="purchase-head">
      <div>
        <h4>Compra del ${formatDate(purchase.fecha_compra)}${purchase.numero_factura ? ` · Factura ${esc(purchase.numero_factura)}` : ''}</h4>
        <div class="purchase-meta">
          <span>Proveedor: <strong>${esc(purchase.proveedor_nombre || '—')}</strong></span>
          <span>${qty(purchase.cantidad)} ${esc(purchase.unidad_medida || '')} × ${money(purchase.precio_unitario)}</span>
          ${purchase.anulada_en ? '<span class="badge danger">Anulada</span>' : ''}
        </div>
        ${purchase.observaciones ? `<div class="cell-sub mt-1">${esc(purchase.observaciones)}</div>` : ''}
      </div>
      <div class="inline-actions">
        ${canPay ? `<button class="btn btn-primary btn-sm" type="button" data-pay-purchase="${purchase.id}">${icon('wallet')} Registrar pago</button>` : ''}
        ${!purchase.anulada_en ? `<button class="btn btn-secondary btn-sm" type="button" data-edit-purchase="${purchase.id}">${icon('edit')} Editar</button>` : ''}
        <button class="btn btn-ghost btn-sm" type="button" data-doc-purchase="${purchase.id}">${icon('paperclip')} Soporte</button>
        ${!purchase.anulada_en ? `<button class="btn btn-ghost btn-sm text-danger" type="button" data-annul-purchase="${purchase.id}">Anular</button>` : ''}
      </div>
    </div>
    <div class="purchase-grid">
      <div class="mini-stat"><span>Valor total</span><strong>${money(purchase.valor_total)}</strong></div>
      <div class="mini-stat"><span>Pagado</span><strong>${money(purchase.pagado)}</strong><small>${activePayments.length} pago(s) vigente(s)</small></div>
      <div class="mini-stat"><span>Por pagar</span><strong class="${num(purchase.por_pagar) > 0 ? 'text-warning' : ''}">${purchase.anulada_en ? '—' : money(purchase.por_pagar)}</strong></div>
      <div class="mini-stat"><span>Soporte</span><strong>${purchase.soporte_id ? `<a class="link-btn" href="/api/v1/documentos/${purchase.soporte_id}/archivo" target="_blank" rel="noopener">Abrir</a>` : '<span class="muted" style="font-size:12px;font-weight:500;">Sin adjunto</span>'}</strong></div>
    </div>
    ${(purchase.pagos || []).length
      ? `<div class="payments-box">
          <div class="section-head" style="margin-bottom:4px;"><div><h4 style="font-size:12px;">Historial de pagos</h4></div></div>
          ${purchase.pagos.map((pago) => `<div class="payment-row ${pago.anulado_en ? 'row-muted' : ''}">
            <div><strong>${money(pago.valor)}</strong> <span class="muted">· ${formatDate(pago.fecha)} · ${esc(PAYMENT_LABEL[pago.metodo_pago] || pago.metodo_pago)}${pago.numero_comprobante ? ` · N.º ${esc(pago.numero_comprobante)}` : ''}</span>${pago.anulado_en ? ' <span class="badge danger">Anulado</span>' : ''}${pago.soporte_id ? ` <a class="link-btn" href="/api/v1/documentos/${pago.soporte_id}/archivo" target="_blank" rel="noopener">soporte</a>` : ''}</div>
            ${pago.anulado_en ? '' : `<button class="btn btn-ghost btn-sm text-danger" type="button" data-annul-payment="${pago.id}">Anular</button>`}
          </div>`).join('')}
        </div>`
      : ''}
  </article>`;
}

export default async function render(root, ctx) {
  const lineId = ctx.params.id;
  let line;
  let suppliers;
  try {
    [line, suppliers] = await Promise.all([
      api.get(`/actividad-materiales/${lineId}`),
      api.get(`/proyectos/${ctx.projectId}/proveedores?incluirInactivos=true`),
    ]);
  } catch (error) {
    toastError(error);
    throw error;
  }

  const realVsBudget = num(line.valor_real) - num(line.valor_presupuestado);
  root.innerHTML = `
    <div class="breadcrumb"><a href="#/obra">Actividades</a><span class="sep">/</span><a href="#/actividad/${line.actividad_id}/materiales">${esc(line.actividad_codigo)} · ${esc(line.actividad_nombre)}</a><span class="sep">/</span><span>${esc(line.material_nombre)}</span></div>
    <div class="detail-hero">
      <div class="detail-hero-top">
        <div class="detail-title-row">
          <span class="supplier-avatar material-avatar" style="width:42px;height:42px;border-radius:12px;">${icon('materials')}</span>
          <div>
            <h2>${esc(line.material_nombre)}</h2>
            <div class="flex flex-wrap gap-sm mt-1">
              <span class="chip">${esc(line.actividad_codigo)} · ${esc(line.actividad_nombre)}</span>
              <span class="chip">${esc(line.etapa_codigo)} · ${esc(line.etapa_nombre)}</span>
              <span class="chip">Unidad: ${esc(line.unidad_medida)}</span>
            </div>
          </div>
        </div>
        <div class="page-actions">
          <a class="btn btn-secondary" href="#/actividad/${line.actividad_id}/materiales">${icon('arrowLeft')} Volver a la actividad</a>
          <button class="btn btn-secondary" type="button" data-edit-budget>${icon('edit')} Editar presupuesto</button>
          <button class="btn btn-primary" type="button" data-add-purchase-top>${icon('plus')} Registrar compra</button>
        </div>
      </div>
      ${line.material_descripcion ? `<p class="small muted mt-2">${esc(line.material_descripcion)}</p>` : ''}
      <div class="detail-stat-row">
        <div class="mini-stat"><span>Presupuestado</span><strong>${money(line.valor_presupuestado)}</strong><small>${qty(line.cantidad_presupuestada)} ${esc(line.unidad_medida)} × ${money(line.precio_unitario_presupuestado)}</small></div>
        <div class="mini-stat"><span>Costo real en compras</span><strong>${money(line.valor_real)}</strong><small>${qty(line.cantidad_comprada)} ${esc(line.unidad_medida)} adquiridas</small></div>
        <div class="mini-stat"><span>Diferencia vs. presupuesto</span><strong class="${realVsBudget > 0 ? 'text-danger' : realVsBudget < 0 ? 'text-ok' : ''}">${money(realVsBudget, { sign: true })}</strong><small>${realVsBudget > 0 ? 'Sobrecosto' : realVsBudget < 0 ? 'Ahorro / menor costo' : 'Sin diferencia'}</small></div>
        <div class="mini-stat"><span>Pagado / por pagar</span><strong>${money(line.pagado)}</strong><small>Por pagar ${money(line.por_pagar)}</small></div>
      </div>
    </div>
    <div class="section-head mt-2">
      <div><h3>Compras del material</h3><p>Historial de compras y pagos. Los pagos son gastos efectivamente desembolsados; las compras sin pagar son compromisos.</p></div>
      <button class="btn btn-primary" type="button" data-add-purchase-top>${icon('plus')} Registrar compra</button>
    </div>
    <div data-purchases>
      ${line.compras.length
        ? line.compras.map(purchaseCard).join('')
        : `<div class="card">${emptyState({
            iconName: 'materials',
            title: 'Aún no hay compras registradas',
            text: 'Registra la primera compra real de este material. Puedes dejar el pago para después o registrar un pago inicial.',
            action: '<button class="btn btn-primary" type="button" data-add-purchase>Registrar primera compra</button>',
          })}</div>`}
    </div>
  `;

  const purchasesRoot = root.querySelector('[data-purchases]');
  const findPurchase = (id) => line.compras.find((purchase) => Number(purchase.id) === Number(id));
  const openAdd = () => openAddPurchaseModal(line, suppliers, ctx);

  root.querySelector('[data-edit-budget]').addEventListener('click', () => openEditMaterialModal(line, ctx));
  root.querySelectorAll('[data-add-purchase-top]').forEach((button) => button.addEventListener('click', openAdd));

  purchasesRoot.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-pay-purchase],[data-edit-purchase],[data-annul-purchase],[data-annul-payment],[data-doc-purchase],[data-add-purchase]');
    if (!target) return;
    if (target.matches('[data-add-purchase]')) {
      openAdd();
      return;
    }
    if (target.dataset.payPurchase) {
      const purchase = findPurchase(target.dataset.payPurchase);
      if (purchase) openAddPurchasePaymentModal(purchase, ctx);
    } else if (target.dataset.editPurchase) {
      const purchase = findPurchase(target.dataset.editPurchase);
      if (purchase) openEditPurchaseModal(purchase, suppliers, ctx);
    } else if (target.dataset.annulPurchase) {
      const purchase = findPurchase(target.dataset.annulPurchase);
      if (purchase) openAnnulPurchaseModal(purchase, ctx);
    } else if (target.dataset.docPurchase) {
      const purchase = findPurchase(target.dataset.docPurchase);
      if (purchase) openPurchaseDocumentModal(purchase, ctx);
    } else if (target.dataset.annulPayment) {
      const payment = line.compras.flatMap((purchase) => purchase.pagos || []).find((pago) => Number(pago.id) === Number(target.dataset.annulPayment));
      if (payment) openAnnulPaymentModal(payment, ctx);
    }
  });
}
