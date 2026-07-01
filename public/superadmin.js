document.addEventListener('DOMContentLoaded', () => {
    // Verificar sesión al cargar
    checkSession();
    
    // Cargar lista de sub-administradores
    loadSubadmins();

    // Configurar manejadores de eventos
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
    document.getElementById('subadmin-logo').addEventListener('change', handleLogoPreview);
    document.getElementById('subadmin-form').addEventListener('submit', handleFormSubmit);
    document.getElementById('cancel-edit-btn').addEventListener('click', resetForm);
});

// Variable global para almacenar los sub-admins cargados
let allSubadmins = [];

// Verificar sesión de usuario
async function checkSession() {
    try {
        const response = await fetch('/api/auth/session');
        const session = await response.json();
        
        if (!response.ok || session.role !== 'superadmin') {
            window.location.href = '/';
            return;
        }
        
        document.getElementById('superadmin-display-name').textContent = `${session.first_name} ${session.last_name}`;
    } catch (error) {
        window.location.href = '/';
    }
}

// Cerrar sesión
async function handleLogout() {
    try {
        const response = await fetch('/api/auth/logout', { method: 'POST' });
        if (response.ok) {
            showToast('Sesión cerrada correctamente.', 'success');
            setTimeout(() => {
                window.location.href = '/';
            }, 1000);
        } else {
            showToast('Error al cerrar sesión.', 'error');
        }
    } catch (error) {
        showToast('Error de conexión al cerrar sesión.', 'error');
    }
}

// Cargar y mostrar sub-administradores
async function loadSubadmins() {
    const tableBody = document.getElementById('companies-table-body');
    tableBody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--text-secondary); padding: 2rem;">Cargando empresas...</td></tr>';
    
    try {
        const response = await fetch('/api/superadmin/subadmins');
        if (!response.ok) {
            throw new Error('No se pudo obtener la lista de empresas.');
        }
        
        allSubadmins = await response.json();
        renderSubadmins(allSubadmins);
        updateMetrics(allSubadmins);
    } catch (error) {
        showToast(error.message, 'error');
        tableBody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--danger); padding: 2rem;">Error al cargar las empresas.</td></tr>';
    }
}

// Mostrar los datos en la tabla
function renderSubadmins(subadmins) {
    const tableBody = document.getElementById('companies-table-body');
    tableBody.innerHTML = '';
    
    if (subadmins.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--text-secondary); padding: 2rem;">No hay empresas registradas aún.</td></tr>';
        return;
    }
    
    subadmins.forEach(sub => {
        const tr = document.createElement('tr');
        
        // Logo
        const logoHtml = sub.company_logo 
            ? `<img src="${sub.company_logo}" class="company-logo-thumbnail" alt="Logo ${sub.company_name}">`
            : `<div class="company-logo-thumbnail" style="display:flex;align-items:center;justify-content:center;color:var(--text-secondary);">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="9" y1="21" x2="9" y2="9"></line>
                    <line x1="15" y1="21" x2="15" y2="9"></line>
                    <line x1="3" y1="9" x2="21" y2="9"></line>
                </svg>
               </div>`;
               
        // Límite de colaboradores con barra visual
        const percentage = Math.min((sub.worker_count / sub.max_workers) * 100, 100);
        let pillClass = 'safe';
        if (percentage >= 100) pillClass = 'full';
        else if (percentage >= 80) pillClass = 'warning';
        
        const limitHtml = `
            <div style="display: flex; flex-direction: column; gap: 0.25rem;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span class="limit-pill ${pillClass}">${sub.worker_count} / ${sub.max_workers}</span>
                    <span style="font-size: 0.75rem; color: var(--text-secondary); font-weight: 500;">${Math.round(percentage)}%</span>
                </div>
                <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden; border: 1px solid rgba(255,255,255,0.05);">
                    <div style="width: ${percentage}%; height: 100%; background: ${percentage >= 100 ? 'var(--danger)' : percentage >= 80 ? 'var(--warning)' : 'var(--success)'}; transition: width 0.3s;"></div>
                </div>
            </div>
        `;
        
        tr.innerHTML = `
            <td>${logoHtml}</td>
            <td style="font-weight: 600; color: var(--text-primary);">${sub.company_name}</td>
            <td>
                <div style="font-weight: 500;">${sub.first_name} ${sub.last_name}</div>
            </td>
            <td style="font-family: monospace; font-size: 0.9rem; color: var(--text-secondary);">${sub.username}</td>
            <td>${limitHtml}</td>
            <td style="text-align: center;">
                <div style="display: flex; gap: 0.5rem; justify-content: center;">
                    <button class="btn btn-secondary btn-edit" data-id="${sub.id}" style="padding: 0.4rem 0.6rem; font-size: 0.85rem;" title="Editar Empresa">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                            <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4z"></path>
                        </svg>
                    </button>
                    <button class="btn btn-danger btn-delete" data-id="${sub.id}" style="padding: 0.4rem 0.6rem; font-size: 0.85rem; background-color: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger);" title="Eliminar Empresa">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                    </button>
                </div>
            </td>
        `;
        
        // Asignar listeners a los botones
        tr.querySelector('.btn-edit').addEventListener('click', () => populateEditForm(sub));
        tr.querySelector('.btn-delete').addEventListener('click', () => handleDeleteSubadmin(sub));
        
        tableBody.appendChild(tr);
    });
}

// Calcular y actualizar tarjetas de métricas
function updateMetrics(subadmins) {
    const totalAdmins = subadmins.length;
    const totalWorkers = subadmins.reduce((sum, sub) => sum + sub.worker_count, 0);
    const totalLimit = subadmins.reduce((sum, sub) => sum + sub.max_workers, 0);
    
    document.getElementById('metric-total-admins').textContent = totalAdmins;
    document.getElementById('metric-total-workers').textContent = totalWorkers;
    document.getElementById('metric-total-limit').textContent = totalLimit;
}

// Vista previa de logotipo seleccionado
function handleLogoPreview(event) {
    const file = event.target.files[0];
    const previewContainer = document.getElementById('logo-preview-container');
    const previewPlaceholder = document.getElementById('logo-preview-placeholder');
    const previewImg = document.getElementById('logo-preview-img');
    
    if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            previewImg.src = e.target.result;
            previewImg.style.display = 'block';
            previewPlaceholder.style.display = 'none';
        };
        reader.readAsDataURL(file);
    } else {
        previewImg.src = '';
        previewImg.style.display = 'none';
        previewPlaceholder.style.display = 'block';
    }
}

// Enviar formulario (Crear / Editar)
async function handleFormSubmit(event) {
    event.preventDefault();
    
    const id = document.getElementById('subadmin-id').value;
    const isEdit = id !== '';
    
    const form = document.getElementById('subadmin-form');
    const formData = new FormData(form);
    
    // Obtener campos de texto para validación manual rápida
    const username = document.getElementById('subadmin-username').value.trim();
    const company = document.getElementById('subadmin-company').value.trim();
    const firstname = document.getElementById('subadmin-firstname').value.trim();
    const lastname = document.getElementById('subadmin-lastname').value.trim();
    const limit = document.getElementById('subadmin-limit').value;
    const password = document.getElementById('subadmin-password').value;
    
    if (!username || !company || !firstname || !lastname || !limit) {
        showToast('Por favor, rellene todos los campos requeridos.', 'error');
        return;
    }
    
    if (!isEdit && !password) {
        showToast('La contraseña es requerida para un nuevo sub-administrador.', 'error');
        return;
    }

    const submitBtn = document.getElementById('submit-btn');
    const originalHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = 'Procesando...';
    
    const url = isEdit ? `/api/superadmin/subadmins/${id}` : '/api/superadmin/subadmins';
    
    try {
        const response = await fetch(url, {
            method: 'POST', // Usamos POST para simplificar la subida de FormData multipart
            body: formData
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showToast(isEdit ? 'Empresa actualizada con éxito.' : 'Empresa registrada con éxito.', 'success');
            resetForm();
            loadSubadmins();
        } else {
            showToast(result.message || 'Ocurrió un error al procesar la solicitud.', 'error');
        }
    } catch (error) {
        showToast('Error de conexión con el servidor.', 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalHtml;
    }
}

// Rellenar formulario para edición
function populateEditForm(sub) {
    document.getElementById('form-title').textContent = 'Editar Empresa';
    document.getElementById('subadmin-id').value = sub.id;
    document.getElementById('subadmin-company').value = sub.company_name;
    document.getElementById('subadmin-username').value = sub.username;
    document.getElementById('subadmin-firstname').value = sub.first_name;
    document.getElementById('subadmin-lastname').value = sub.last_name;
    document.getElementById('subadmin-limit').value = sub.max_workers;
    
    // Contraseña opcional en edición
    const passwordInput = document.getElementById('subadmin-password');
    passwordInput.required = false;
    passwordInput.placeholder = '••••••••';
    document.getElementById('password-help').style.display = 'block';
    
    // Vista previa del logo actual
    const previewContainer = document.getElementById('logo-preview-container');
    const previewPlaceholder = document.getElementById('logo-preview-placeholder');
    const previewImg = document.getElementById('logo-preview-img');
    
    if (sub.company_logo) {
        previewImg.src = sub.company_logo;
        previewImg.style.display = 'block';
        previewPlaceholder.style.display = 'none';
    } else {
        previewImg.src = '';
        previewImg.style.display = 'none';
        previewPlaceholder.style.display = 'block';
    }
    
    // Cambiar aspecto del botón submit
    const submitBtn = document.getElementById('submit-btn');
    submitBtn.className = 'btn btn-primary'; // color estándar en edición o mantener
    submitBtn.querySelector('span').textContent = 'Guardar Cambios';
    submitBtn.querySelector('svg').innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
    `;
    
    document.getElementById('cancel-edit-btn').style.display = 'block';
    
    // Scroll suave hasta el formulario
    document.getElementById('form-title').scrollIntoView({ behavior: 'smooth' });
}

// Cancelar edición y limpiar formulario
function resetForm() {
    document.getElementById('form-title').textContent = 'Registrar Nueva Empresa';
    document.getElementById('subadmin-id').value = '';
    document.getElementById('subadmin-form').reset();
    
    const passwordInput = document.getElementById('subadmin-password');
    passwordInput.required = true;
    passwordInput.placeholder = 'Contraseña';
    document.getElementById('password-help').style.display = 'none';
    
    // Limpiar vista previa de logotipo
    const previewPlaceholder = document.getElementById('logo-preview-placeholder');
    const previewImg = document.getElementById('logo-preview-img');
    previewImg.src = '';
    previewImg.style.display = 'none';
    previewPlaceholder.style.display = 'block';
    
    // Restaurar botón principal
    const submitBtn = document.getElementById('submit-btn');
    submitBtn.className = 'btn btn-super';
    submitBtn.querySelector('span').textContent = 'Crear Sub-Administrador';
    submitBtn.querySelector('svg').innerHTML = `
        <line x1="12" y1="5" x2="12" y2="19"></line>
        <line x1="5" y1="12" x2="19" y2="12"></line>
    `;
    
    document.getElementById('cancel-edit-btn').style.display = 'none';
}

// Eliminar un sub-administrador
async function handleDeleteSubadmin(sub) {
    const confirmation = confirm(`¿Está absolutamente seguro de eliminar la empresa "${sub.company_name}"? \n\nEsta acción eliminará al administrador, todos sus empleados registrados y todo el historial de asistencias de forma permanente e irreversible.`);
    
    if (!confirmation) return;
    
    try {
        const response = await fetch(`/api/superadmin/subadmins/${sub.id}`, {
            method: 'DELETE'
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showToast('Empresa y datos asociados eliminados correctamente.', 'success');
            loadSubadmins();
            
            // Si estábamos editando esta misma empresa, limpiar el formulario
            if (document.getElementById('subadmin-id').value == sub.id) {
                resetForm();
            }
        } else {
            showToast(result.message || 'Error al eliminar la empresa.', 'error');
        }
    } catch (error) {
        showToast('Error de comunicación con el servidor.', 'error');
    }
}
