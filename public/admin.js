// Variables de estado del mapa
let adminMap;
let mapMarkers = [];
let mapCircles = [];
let selectedLat = null;
let selectedLng = null;
let activeLocations = [];
let maxDistance = 5;

// Variables de datos
let staffData = [];
let logsData = [];

// Helper para obtener fecha local YYYY-MM-DD
function getLocalDateString() {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

// Helper para obtener minutos de atraso
function getLatenessMinutes(checkTime, limitTime) {
    if (!checkTime || !limitTime) return 0;
    const [cHour, cMin, cSec] = checkTime.split(':').map(Number);
    const [lHour, lMin] = limitTime.split(':').map(Number);
    
    const checkSeconds = cHour * 3600 + cMin * 60 + (cSec || 0);
    const limitSeconds = lHour * 3600 + lMin * 60;
    
    const diffSeconds = checkSeconds - limitSeconds;
    if (diffSeconds > 0) {
        return Math.floor(diffSeconds / 60);
    }
    return 0;
}

// ==========================================================================
// CARGAR PERFIL DE SESIÓN E INICIALIZACIÓN
// ==========================================================================
async function initSession() {
    try {
        const response = await fetch('/api/auth/session');
        if (!response.ok) {
            window.location.href = '/';
            return;
        }
        const user = await response.json();
        document.getElementById('admin-display-name').textContent = `${user.first_name} ${user.last_name}`;
        
        // Renderizar marca de la empresa
        const logoText = document.getElementById('header-logo-text');
        const logoIcon = document.getElementById('header-logo-icon');
        const logoContainer = document.getElementById('header-logo-container');
        if (logoText && user.company_name) {
            logoText.textContent = user.company_name;
        }
        if (logoContainer && user.company_logo) {
            if (logoIcon) logoIcon.remove();
            let img = logoContainer.querySelector('.company-logo-img');
            if (!img) {
                img = document.createElement('img');
                img.className = 'company-logo-img';
                img.style.height = '32px';
                img.style.maxHeight = '32px';
                img.style.borderRadius = '4px';
                img.style.objectFit = 'contain';
                img.style.marginRight = '0.5rem';
                logoContainer.insertBefore(img, logoText);
            }
            img.src = user.company_logo;
        }
    } catch (error) {
        showToast('Error al conectar con la sesión.', 'error');
    }
}

// ==========================================================================
// CONFIGURACIÓN E INTERACCIÓN DEL MAPA (LEAFLET.JS)
// ==========================================================================
async function initMapAndGeofence() {
    try {
        const response = await fetch('/api/admin/config');
        const config = await response.json();
        maxDistance = parseFloat(config.max_distance) || 5;
        
        // Obtener ubicaciones
        const locRes = await fetch('/api/admin/locations');
        activeLocations = await locRes.json();
        
        // Centro inicial: primera ubicación o Lima por defecto
        let mapCenter = [-12.046374, -77.042793];
        if (activeLocations.length > 0) {
            mapCenter = [activeLocations[0].latitude, activeLocations[0].longitude];
        }
        
        // Inicializar Leaflet Map
        adminMap = L.map('admin-map').setView(mapCenter, 17);
        
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '© OpenStreetMap'
        }).addTo(adminMap);
        
        // Sincronizar al hacer click en cualquier parte del mapa
        adminMap.on('click', function(e) {
            selectedLat = e.latlng.lat;
            selectedLng = e.latlng.lng;
            updateCoordinatesInputs(selectedLat, selectedLng);
            
            if (window.tempMarker) {
                adminMap.removeLayer(window.tempMarker);
            }
            window.tempMarker = L.marker(e.latlng, {
                icon: L.icon({
                    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
                    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
                    iconSize: [25, 41],
                    iconAnchor: [12, 41],
                    popupAnchor: [1, -34],
                    shadowSize: [41, 41]
                })
            }).addTo(adminMap).bindPopup('Ubicación seleccionada').openPopup();
        });
        
        // Cargar y mostrar ubicaciones en el mapa y tabla
        renderLocationsTable();
        renderLocationsOnMap();
        
    } catch (error) {
        showToast('Error al inicializar el mapa de ubicaciones.', 'error');
    }
}

function updateCoordinatesInputs(lat, lng) {
    document.getElementById('config-latitude').value = lat.toFixed(6);
    document.getElementById('config-longitude').value = lng.toFixed(6);
}

function renderLocationsOnMap() {
    if (!adminMap) return;
    
    // Limpiar marcadores y círculos existentes
    mapMarkers.forEach(m => adminMap.removeLayer(m));
    mapCircles.forEach(c => adminMap.removeLayer(c));
    mapMarkers = [];
    mapCircles = [];
    
    activeLocations.forEach(loc => {
        // Marcador para la sede
        const marker = L.marker([loc.latitude, loc.longitude])
            .bindPopup(`<strong>${loc.name}</strong><br>Lat: ${loc.latitude.toFixed(6)}<br>Lng: ${loc.longitude.toFixed(6)}`)
            .addTo(adminMap);
        mapMarkers.push(marker);
        
        // Círculo de geovalla
        const circle = L.circle([loc.latitude, loc.longitude], {
            radius: maxDistance,
            color: '#4f46e5',
            fillColor: '#818cf8',
            fillOpacity: 0.15,
            weight: 2,
            dashArray: '5, 5'
        }).addTo(adminMap);
        mapCircles.push(circle);
    });
}

async function loadLocations() {
    try {
        const response = await fetch('/api/admin/locations');
        activeLocations = await response.json();
        renderLocationsTable();
        renderLocationsOnMap();
    } catch (e) {
        showToast('Error al cargar las sedes.', 'error');
    }
}

function renderLocationsTable() {
    const tbody = document.getElementById('locations-table-body');
    tbody.innerHTML = '';
    
    if (activeLocations.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; color: var(--text-secondary);">No hay sedes registradas.</td></tr>`;
        return;
    }
    
    activeLocations.forEach(loc => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${loc.name}</strong></td>
            <td>Lat: ${loc.latitude.toFixed(4)}<br>Lng: ${loc.longitude.toFixed(4)}</td>
            <td style="text-align: center;">
                <button type="button" class="action-btn delete-btn" title="Eliminar Sede">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                </button>
            </td>
        `;
        
        tr.querySelector('.delete-btn').addEventListener('click', () => deleteLocation(loc.id));
        tbody.appendChild(tr);
    });
}

async function saveLocation() {
    const nameInput = document.getElementById('new-location-name');
    const name = nameInput.value.trim();
    if (!name) {
        showToast('Ingrese un nombre para la ubicación.', 'warning');
        return;
    }
    if (selectedLat === null || selectedLng === null) {
        showToast('Haga click en el mapa u obtenga su ubicación GPS.', 'warning');
        return;
    }
    
    try {
        const response = await fetch('/api/admin/locations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: name,
                latitude: selectedLat,
                longitude: selectedLng
            })
        });
        const resData = await response.json();
        if (response.ok) {
            showToast('Ubicación registrada exitosamente.', 'success');
            nameInput.value = '';
            document.getElementById('config-latitude').value = '';
            document.getElementById('config-longitude').value = '';
            selectedLat = null;
            selectedLng = null;
            if (window.tempMarker) {
                adminMap.removeLayer(window.tempMarker);
                window.tempMarker = null;
            }
            await loadLocations();
        } else {
            showToast(resData.message || 'Error al registrar ubicación.', 'error');
        }
    } catch (e) {
        showToast('Error de red al guardar ubicación.', 'error');
    }
}

async function deleteLocation(id) {
    if (!confirm('¿Está seguro de eliminar esta sede?')) return;
    try {
        const response = await fetch(`/api/admin/locations/${id}`, {
            method: 'DELETE'
        });
        const resData = await response.json();
        if (response.ok) {
            showToast('Sede eliminada.', 'success');
            await loadLocations();
        } else {
            showToast(resData.message || 'Error al eliminar sede.', 'error');
        }
    } catch (e) {
        showToast('Error de red al eliminar sede.', 'error');
    }
}

window.deleteLocation = deleteLocation;

function getDeviceGPS() {
    if (!navigator.geolocation) {
        showToast('La geolocalización no es soportada por este navegador.', 'error');
        return;
    }
    
    showToast('Obteniendo ubicación GPS...', 'info');
    navigator.geolocation.getCurrentPosition(
        (position) => {
            selectedLat = position.coords.latitude;
            selectedLng = position.coords.longitude;
            updateCoordinatesInputs(selectedLat, selectedLng);
            
            const newPos = new L.LatLng(selectedLat, selectedLng);
            adminMap.setView(newPos, 17);
            
            if (window.tempMarker) {
                adminMap.removeLayer(window.tempMarker);
            }
            window.tempMarker = L.marker(newPos, {
                icon: L.icon({
                    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
                    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
                    iconSize: [25, 41],
                    iconAnchor: [12, 41],
                    popupAnchor: [1, -34],
                    shadowSize: [41, 41]
                })
            }).addTo(adminMap).bindPopup('Mi ubicación actual GPS').openPopup();
            
            showToast('Ubicación obtenida con éxito.', 'success');
        },
        (error) => {
            showToast('No se pudo obtener la ubicación GPS.', 'error');
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
    );
}

// ==========================================================================
// CRUD DE COLABORADORES
// ==========================================================================
async function loadStaff() {
    try {
        const response = await fetch('/api/admin/staff');
        staffData = await response.json();
        
        // Actualizar Métrica
        document.getElementById('metric-total-staff').textContent = staffData.length;
        
        renderStaffTable();
    } catch (error) {
        showToast('Error al cargar la nómina de personal.', 'error');
    }
}

function renderStaffTable() {
    const tbody = document.getElementById('staff-table-body');
    tbody.innerHTML = '';
    
    if (staffData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">No hay colaboradores registrados.</td></tr>`;
        return;
    }
    
    staffData.forEach(staff => {
        const tr = document.createElement('tr');
        
        // Formatear horario en base a si tiene segundo turno
        let scheduleHtml = `${staff.work_start_time} - ${staff.work_end_time}`;
        if (staff.work_start_time_2 && staff.work_end_time_2) {
            scheduleHtml += `<br><span style="font-size: 0.8rem; color: var(--text-secondary);">T2: ${staff.work_start_time_2} - ${staff.work_end_time_2}</span>`;
        }
        
        tr.innerHTML = `
            <td>
                <div style="font-weight: 600;">${staff.first_name} ${staff.last_name}</div>
                <div style="font-size: 0.8rem; color: var(--text-secondary);">ID: #${staff.id}</div>
            </td>
            <td>${staff.username}</td>
            <td>${scheduleHtml}</td>
            <td style="font-size: 0.85rem; color: var(--text-secondary); max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                ${staff.work_days || 'Ninguno'}
            </td>
            <td>
                <div class="action-buttons">
                    <a href="/api/admin/export?user_id=${staff.id}" class="btn-icon export-btn" title="Exportar Reporte Excel" style="color: var(--success); display: inline-flex; align-items: center; justify-content: center; text-decoration: none;">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                    </a>
                    <button class="btn-icon edit-btn" data-id="${staff.id}" title="Editar Perfil">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                            <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"></path>
                        </svg>
                    </button>
                    <button class="btn-icon delete delete-btn" data-id="${staff.id}" title="Eliminar">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                            <line x1="10" y1="11" x2="10" y2="17"></line>
                            <line x1="14" y1="11" x2="14" y2="17"></line>
                        </svg>
                    </button>
                </div>
            </td>
        `;
        
        // Evento Editar
        tr.querySelector('.edit-btn').addEventListener('click', () => openEditModal(staff));
        
        // Evento Eliminar
        tr.querySelector('.delete-btn').addEventListener('click', () => deleteStaff(staff.id, `${staff.first_name} ${staff.last_name}`));
        
        tbody.appendChild(tr);
    });
}

// Crear Empleado
document.getElementById('create-staff-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const username = document.getElementById('staff-username').value.trim();
    const password = document.getElementById('staff-password').value;
    const first_name = document.getElementById('staff-firstname').value.trim();
    const last_name = document.getElementById('staff-lastname').value.trim();
    const work_start_time = document.getElementById('staff-starttime').value;
    const work_end_time = document.getElementById('staff-endtime').value;
    
    const isDiscontinuous = document.getElementById('staff-is-discontinuous').checked;
    const work_start_time_2 = isDiscontinuous ? document.getElementById('staff-starttime-2').value : null;
    const work_end_time_2 = isDiscontinuous ? document.getElementById('staff-endtime-2').value : null;
    
    // Obtener días seleccionados
    const checkedDays = Array.from(document.querySelectorAll('#create-staff-form .checkbox-input:checked'))
                            .map(cb => cb.value);
    const work_days = checkedDays.join(',');
    
    const submitBtn = document.getElementById('submit-create-staff');
    submitBtn.disabled = true;
    
    try {
        const response = await fetch('/api/admin/staff', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username, password, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days
            })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showToast('Colaborador registrado con éxito.', 'success');
            document.getElementById('create-staff-form').reset();
            document.getElementById('staff-second-shift-group').style.display = 'none';
            loadStaff();
        } else {
            showToast(result.message || 'Error al registrar personal.', 'error');
        }
    } catch (error) {
        showToast('Error de comunicación con el servidor.', 'error');
    } finally {
        submitBtn.disabled = false;
    }
});

// Eliminar Empleado
async function deleteStaff(id, name) {
    if (!confirm(`¿Está seguro de eliminar a ${name}? Todos sus registros de asistencia se perderán permanentemente.`)) {
        return;
    }
    
    try {
        const response = await fetch(`/api/admin/staff/${id}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            showToast('Colaborador eliminado correctamente.', 'success');
            loadStaff();
            loadLogs(); // Recargar historial por si cambia la métrica
        } else {
            showToast('Error al eliminar colaborador.', 'error');
        }
    } catch (error) {
        showToast('Error de comunicación.', 'error');
    }
}

// Modal Editar: Abrir y Cargar datos
function openEditModal(staff) {
    document.getElementById('edit-staff-id').value = staff.id;
    document.getElementById('edit-staff-username').value = staff.username;
    document.getElementById('edit-staff-firstname').value = staff.first_name;
    document.getElementById('edit-staff-lastname').value = staff.last_name;
    document.getElementById('edit-staff-starttime').value = staff.work_start_time || '09:00';
    document.getElementById('edit-staff-endtime').value = staff.work_end_time || '18:00';
    document.getElementById('edit-staff-password').value = ''; // Limpio
    
    // Horario Discontinuo
    const hasSecondShift = !!(staff.work_start_time_2 && staff.work_end_time_2);
    document.getElementById('edit-staff-is-discontinuous').checked = hasSecondShift;
    document.getElementById('edit-staff-second-shift-group').style.display = hasSecondShift ? 'grid' : 'none';
    document.getElementById('edit-staff-starttime-2').value = staff.work_start_time_2 || '14:00';
    document.getElementById('edit-staff-endtime-2').value = staff.work_end_time_2 || '18:00';
    
    // Desmarcar todos los checkboxes de edición
    const checkboxes = document.querySelectorAll('#edit-days-group .checkbox-input');
    checkboxes.forEach(cb => cb.checked = false);
    
    // Marcar los asignados
    if (staff.work_days) {
        const assignedDays = staff.work_days.split(',');
        checkboxes.forEach(cb => {
            if (assignedDays.includes(cb.value)) {
                cb.checked = true;
            }
        });
    }
    
    document.getElementById('edit-modal').classList.add('active');
}

// Cerrar Modal
function closeEditModal() {
    document.getElementById('edit-modal').classList.remove('active');
}

document.getElementById('close-modal-btn').addEventListener('click', closeEditModal);
document.getElementById('cancel-edit-btn').addEventListener('click', closeEditModal);

// Guardar Cambios Editar
document.getElementById('edit-staff-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const id = document.getElementById('edit-staff-id').value;
    const username = document.getElementById('edit-staff-username').value.trim();
    const password = document.getElementById('edit-staff-password').value;
    const first_name = document.getElementById('edit-staff-firstname').value.trim();
    const last_name = document.getElementById('edit-staff-lastname').value.trim();
    const work_start_time = document.getElementById('edit-staff-starttime').value;
    const work_end_time = document.getElementById('edit-staff-endtime').value;
    
    const isDiscontinuous = document.getElementById('edit-staff-is-discontinuous').checked;
    const work_start_time_2 = isDiscontinuous ? document.getElementById('edit-staff-starttime-2').value : null;
    const work_end_time_2 = isDiscontinuous ? document.getElementById('edit-staff-endtime-2').value : null;
    
    const checkedDays = Array.from(document.querySelectorAll('#edit-days-group .checkbox-input:checked'))
                            .map(cb => cb.value);
    const work_days = checkedDays.join(',');
    
    try {
        const response = await fetch(`/api/admin/staff/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username, password, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days
            })
        });
        
        const result = await response.json();
        if (response.ok) {
            showToast('Perfil actualizado correctamente.', 'success');
            closeEditModal();
            loadStaff();
            loadLogs(); // Recargar historial por si el nombre cambia
        } else {
            showToast(result.message || 'Error al actualizar perfil.', 'error');
        }
    } catch (error) {
        showToast('Error de comunicación.', 'error');
    }
});

// ==========================================================================
// HISTORIAL DE ASISTENCIAS (LOGS)
// ==========================================================================
async function loadLogs() {
    try {
        const response = await fetch('/api/admin/logs');
        logsData = await response.json();
        
        // Calcular métricas hoy
        const todayStr = getLocalDateString();
        let workingNowCount = 0;
        let lateTodayCount = 0;
        const activeTodayUsers = new Set();
        
        logsData.forEach(log => {
            if (log.date === todayStr) {
                if (log.check_in) {
                    activeTodayUsers.add(log.user_id);
                }
                
                // Personal trabajando ahora
                const isWorking1 = log.check_in && !log.check_out;
                const isWorking2 = log.check_in_2 && !log.check_out_2;
                if (isWorking1 || isWorking2) {
                    workingNowCount++;
                }
                
                // Atrasos hoy
                let isLate = false;
                if (log.check_in && log.work_start_time) {
                    if (getLatenessMinutes(log.check_in, log.work_start_time) > 0) {
                        isLate = true;
                    }
                }
                if (log.check_in_2 && log.work_start_time_2) {
                    if (getLatenessMinutes(log.check_in_2, log.work_start_time_2) > 0) {
                        isLate = true;
                    }
                }
                if (isLate) {
                    lateTodayCount++;
                }
            }
        });
        
        document.getElementById('metric-active-today').textContent = activeTodayUsers.size;
        document.getElementById('metric-active-working').textContent = workingNowCount;
        document.getElementById('metric-lates-today').textContent = lateTodayCount;
        
        renderLogsTable();
    } catch (error) {
        showToast('Error al cargar historial de asistencia.', 'error');
    }
}

function renderLogsTable() {
    const tbody = document.getElementById('logs-table-body');
    tbody.innerHTML = '';
    
    if (logsData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-secondary);">No hay registros de marcación en el historial.</td></tr>`;
        return;
    }
    
    logsData.forEach(log => {
        const tr = document.createElement('tr');
        
        // Coordenadas formateadas
        const inCoords = log.check_in_lat ? `${log.check_in_lat.toFixed(4)}, ${log.check_in_lng.toFixed(4)}` : '-';
        const outCoords = log.check_out_lat ? `${log.check_out_lat.toFixed(4)}, ${log.check_out_lng.toFixed(4)}` : '-';
        
        let coordsHtml = `<div><strong>T1-E:</strong> ${inCoords}</div><div><strong>T1-S:</strong> ${outCoords}</div>`;
        if (log.check_in_2 || log.check_out_2) {
            const in2Coords = log.check_in_lat_2 ? `${log.check_in_lat_2.toFixed(4)}, ${log.check_in_lng_2.toFixed(4)}` : '-';
            const out2Coords = log.check_out_lat_2 ? `${log.check_out_lat_2.toFixed(4)}, ${log.check_out_lng_2.toFixed(4)}` : '-';
            coordsHtml += `<div><strong>T2-E:</strong> ${in2Coords}</div><div><strong>T2-S:</strong> ${out2Coords}</div>`;
        }
        
        // Agregar información de atraso en las celdas
        let checkIn1Html = log.check_in || '--:--:--';
        if (log.check_in && log.work_start_time) {
            const lateMin1 = getLatenessMinutes(log.check_in, log.work_start_time);
            if (lateMin1 > 0) {
                checkIn1Html += `<br><span style="font-size: 0.7rem; color: var(--danger); font-weight: 600;">(Atraso: ${lateMin1} min)</span>`;
            }
        }
        
        let checkIn2Html = log.check_in_2 || '--:--:--';
        if (log.check_in_2 && log.work_start_time_2) {
            const lateMin2 = getLatenessMinutes(log.check_in_2, log.work_start_time_2);
            if (lateMin2 > 0) {
                checkIn2Html += `<br><span style="font-size: 0.7rem; color: var(--danger); font-weight: 600;">(Atraso: ${lateMin2} min)</span>`;
            }
        }
        
        tr.innerHTML = `
            <td><div style="font-weight: 600;">${formatDateString(log.date)}</div></td>
            <td>
                <div style="font-weight: 600;">${log.first_name} ${log.last_name}</div>
                <div style="font-size: 0.8rem; color: var(--text-secondary);">@${log.username}</div>
            </td>
            <td>
                <span class="role-badge staff" style="padding: 0.15rem 0.5rem; font-size: 0.75rem; text-align: center; display: inline-block;">
                    ${checkIn1Html}
                </span>
            </td>
            <td>
                <span class="role-badge" style="padding: 0.15rem 0.5rem; font-size: 0.75rem; background-color: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger); text-align: center; display: inline-block;">
                    ${log.check_out || '--:--:--'}
                </span>
            </td>
            <td>
                <span class="role-badge staff" style="padding: 0.15rem 0.5rem; font-size: 0.75rem; text-align: center; display: inline-block;">
                    ${checkIn2Html}
                </span>
            </td>
            <td>
                <span class="role-badge" style="padding: 0.15rem 0.5rem; font-size: 0.75rem; background-color: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger); text-align: center; display: inline-block;">
                    ${log.check_out_2 || '--:--:--'}
                </span>
            </td>
            <td style="font-size: 0.8rem; color: var(--text-secondary); line-height: 1.3;">
                ${coordsHtml}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function formatDateString(dateStr) {
    // Convierte YYYY-MM-DD a DD/MM/YYYY
    const parts = dateStr.split('-');
    if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
}

// Logout
document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
        const response = await fetch('/api/auth/logout', { method: 'POST' });
        if (response.ok) {
            showToast('Sesión cerrada.', 'info');
            setTimeout(() => { window.location.href = '/'; }, 800);
        }
    } catch (e) {
        window.location.href = '/';
    }
});

// Inicialización de la Página
document.addEventListener('DOMContentLoaded', () => {
    // Escuchas para mostrar/ocultar campos de horario discontinuo
    const discontinuousCb = document.getElementById('staff-is-discontinuous');
    if (discontinuousCb) {
        discontinuousCb.addEventListener('change', (e) => {
            document.getElementById('staff-second-shift-group').style.display = e.target.checked ? 'grid' : 'none';
        });
    }
    
    const editDiscontinuousCb = document.getElementById('edit-staff-is-discontinuous');
    if (editDiscontinuousCb) {
        editDiscontinuousCb.addEventListener('change', (e) => {
            document.getElementById('edit-staff-second-shift-group').style.display = e.target.checked ? 'grid' : 'none';
        });
    }

    initSession();
    initMapAndGeofence();
    loadStaff();
    loadLogs();
    
    // Escuchas para los botones de geolocalización de sedes
    const getGpsBtn = document.getElementById('get-gps-btn');
    if (getGpsBtn) {
        getGpsBtn.addEventListener('click', getDeviceGPS);
    }
    
    const saveLocationBtn = document.getElementById('save-location-btn');
    if (saveLocationBtn) {
        saveLocationBtn.addEventListener('click', saveLocation);
    }
});
