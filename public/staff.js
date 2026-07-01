// Variables de ubicación y mapa
let staffMap;
let userMarker;
let mapMarkers = [];
let mapCircles = [];
let activeLocations = [];
let maxDistance = 5; // 5 metros por defecto

// Posición actual del usuario
let currentUserLat = null;
let currentUserLng = null;

// Estado de asistencia de hoy
let currentCheckPhase = 'in_1'; // 'in_1', 'out_1', 'in_2', 'out_2', 'done'

// ==========================================================================
// RELOJ DIGITAL EN TIEMPO REAL
// ==========================================================================
function startClock() {
    const clockEl = document.getElementById('digital-clock');
    const dateEl = document.getElementById('digital-date');
    
    function updateClock() {
        const now = new Date();
        
        // Hora
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        clockEl.textContent = `${hours}:${minutes}:${seconds}`;
        
        // Fecha formateada en español
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        dateEl.textContent = now.toLocaleDateString('es-ES', options);
    }
    
    updateClock();
    setInterval(updateClock, 1000);
}

// ==========================================================================
// DATOS DE SESIÓN Y ASISTENCIA
// ==========================================================================
async function initStaffSession() {
    try {
        // Sesión
        const sessionRes = await fetch('/api/auth/session');
        if (!sessionRes.ok) {
            window.location.href = '/';
            return;
        }
        const user = await sessionRes.json();
        document.getElementById('staff-display-name').textContent = `${user.first_name} ${user.last_name}`;
        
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
        
        // Cargar configuración de geovalla
        const configRes = await fetch('/api/admin/config');
        const config = await configRes.json();
        maxDistance = parseFloat(config.max_distance) || 5;
        
        // Cargar todas las ubicaciones de trabajo
        const locRes = await fetch('/api/admin/locations');
        activeLocations = await locRes.json();
        
        // Cargar estado de hoy e historial
        await updateAttendanceStatus();
        
        // Inicializar mapa
        initMap();
        
        // Empezar a rastrear GPS
        startLocationTracking();
        
    } catch (error) {
        showToast('Error al inicializar el panel.', 'error');
    }
}

async function updateAttendanceStatus() {
    try {
        const res = await fetch('/api/staff/status');
        const data = await res.json();
        
        const isDiscontinuous = data.is_discontinuous;
        
        // Determinar fase actual de marcación
        if (!data.checked_in) {
            currentCheckPhase = 'in_1';
        } else if (data.checked_in && !data.checked_out) {
            currentCheckPhase = 'out_1';
        } else if (data.checked_in && data.checked_out) {
            if (isDiscontinuous) {
                if (!data.checked_in_2) {
                    currentCheckPhase = 'in_2';
                } else if (data.checked_in_2 && !data.checked_out_2) {
                    currentCheckPhase = 'out_2';
                } else {
                    currentCheckPhase = 'done';
                }
            } else {
                currentCheckPhase = 'done';
            }
        }
        
        const inBtn = document.getElementById('check-in-btn');
        const outBtn = document.getElementById('check-out-btn');
        
        // Resetear visuales primero
        inBtn.disabled = true;
        outBtn.disabled = true;
        inBtn.style.opacity = '0.7';
        outBtn.style.opacity = '0.7';
        
        // Actualizar visual de botones según la fase
        if (currentCheckPhase === 'in_1') {
            inBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                    <polyline points="22 4 12 14.01 9 11.01"></polyline>
                </svg>
                Marcar Ingreso 1
            `;
            outBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="9" y1="9" x2="15" y2="15"></line>
                    <line x1="15" y1="9" x2="9" y2="15"></line>
                </svg>
                Marcar Salida 1
            `;
        } else if (currentCheckPhase === 'out_1') {
            inBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                Ingreso 1: ${data.check_in_time}
            `;
            outBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="9" y1="9" x2="15" y2="15"></line>
                    <line x1="15" y1="9" x2="9" y2="15"></line>
                </svg>
                Marcar Salida 1
            `;
        } else if (currentCheckPhase === 'in_2') {
            inBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                    <polyline points="22 4 12 14.01 9 11.01"></polyline>
                </svg>
                Marcar Ingreso 2
            `;
            outBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                </svg>
                Salida 1: ${data.check_out_time}
            `;
        } else if (currentCheckPhase === 'out_2') {
            inBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                Ingreso 2: ${data.check_in_2_time}
            `;
            outBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="9" y1="9" x2="15" y2="15"></line>
                    <line x1="15" y1="9" x2="9" y2="15"></line>
                </svg>
                Marcar Salida 2
            `;
        } else if (currentCheckPhase === 'done') {
            if (isDiscontinuous) {
                inBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    Ingreso 2: ${data.check_in_2_time}
                `;
                outBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    Salida 2: ${data.check_out_2_time}
                `;
            } else {
                inBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    Ingreso: ${data.check_in_time}
                `;
                outBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    Salida: ${data.check_out_time}
                `;
            }
        }
        
        // Renderizar historial personal
        renderPersonalHistory(data.history);
        
        // Volver a evaluar botones en base a ubicación si ya la tenemos
        if (currentUserLat !== null) {
            evaluateProximityAndButtons();
        }
    } catch (e) {
        showToast('Error al actualizar estado de marcación.', 'error');
    }
}

function renderPersonalHistory(history) {
    const tbody = document.getElementById('personal-history-body');
    tbody.innerHTML = '';
    
    if (history.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">No registras asistencias previas.</td></tr>`;
        return;
    }
    
    history.forEach(log => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${formatDate(log.date)}</strong></td>
            <td><span class="role-badge staff" style="padding: 0.15rem 0.5rem; font-size: 0.75rem;">${log.check_in || '--:--'}</span></td>
            <td><span class="role-badge" style="padding: 0.15rem 0.5rem; font-size: 0.75rem; background-color: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger);">${log.check_out || '--:--'}</span></td>
            <td><span class="role-badge staff" style="padding: 0.15rem 0.5rem; font-size: 0.75rem;">${log.check_in_2 || '--:--'}</span></td>
            <td><span class="role-badge" style="padding: 0.15rem 0.5rem; font-size: 0.75rem; background-color: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger);">${log.check_out_2 || '--:--'}</span></td>
        `;
        tbody.appendChild(tr);
    });
}

function formatDate(dateStr) {
    const parts = dateStr.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
}

// ==========================================================================
// MAPAS Y GEOLOCALIZACIÓN
// ==========================================================================
function initMap() {
    let mapCenter = [-12.046374, -77.042793];
    if (activeLocations.length > 0) {
        mapCenter = [activeLocations[0].latitude, activeLocations[0].longitude];
    }
    
    staffMap = L.map('staff-map').setView(mapCenter, 18);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
    }).addTo(staffMap);
    
    // Dibujar marcadores y geocercas para todas las sedes
    activeLocations.forEach(loc => {
        const officeIcon = L.divIcon({
            className: 'custom-div-icon',
            html: `<div style="background-color: #4f46e5; width: 12px; height: 12px; border-radius: 50%; border: 2px solid #ffffff;"></div>`,
            iconSize: [12, 12],
            iconAnchor: [6, 6]
        });
        
        const marker = L.marker([loc.latitude, loc.longitude], { icon: officeIcon }).addTo(staffMap)
            .bindPopup(`<strong>${loc.name}</strong>`);
        mapMarkers.push(marker);
        
        // Círculo de la geocerca (Rango permitido de 5m, inicialmente rojo)
        const circle = L.circle([loc.latitude, loc.longitude], {
            radius: maxDistance,
            color: '#ef4444',
            fillColor: '#f87171',
            fillOpacity: 0.15,
            weight: 1.5,
            dashArray: '4, 4'
        }).addTo(staffMap);
        mapCircles.push(circle);
    });
}

function startLocationTracking() {
    if (!("geolocation" in navigator)) {
        updateGeofenceUI('error', 'Su navegador no soporta geolocalización.');
        return;
    }
    
    // Vigilar la posición GPS de forma continua para máxima precisión
    navigator.geolocation.watchPosition(
        (position) => {
            currentUserLat = position.coords.latitude;
            currentUserLng = position.coords.longitude;
            
            // Actualizar marcador de usuario
            if (!userMarker) {
                userMarker = L.marker([currentUserLat, currentUserLng]).addTo(staffMap)
                    .bindPopup('Tu ubicación actual');
            } else {
                userMarker.setLatLng([currentUserLat, currentUserLng]);
            }
            
            // Ajustar mapa para mostrar todos los puntos de marcación y el usuario
            const points = [[currentUserLat, currentUserLng]];
            activeLocations.forEach(loc => {
                points.push([loc.latitude, loc.longitude]);
            });
            const bounds = L.latLngBounds(points);
            staffMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
            
            // Evaluar cercanía
            evaluateProximityAndButtons();
        },
        (error) => {
            let msg = 'Error de ubicación.';
            if (error.code === error.PERMISSION_DENIED) {
                msg = 'GPS bloqueado: Por favor habilite los permisos de ubicación en su navegador.';
            } else if (error.code === error.POSITION_UNAVAILABLE) {
                msg = 'Señal GPS no disponible. Asegúrese de estar en un área abierta.';
            } else if (error.code === error.TIMEOUT) {
                msg = 'Tiempo de espera de GPS agotado.';
            }
            updateGeofenceUI('error', msg);
            showToast(msg, 'error');
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
        }
    );
}

// FÓRMULA HAVERSINE EN JS
function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000.0; // Metros
    const phi1 = lat1 * Math.PI / 180;
    const phi2 = lat2 * Math.PI / 180;
    const deltaPhi = (lat2 - lat1) * Math.PI / 180;
    const deltaLambda = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
              Math.cos(phi1) * Math.cos(phi2) *
              Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

function evaluateProximityAndButtons() {
    if (currentUserLat === null || currentUserLng === null || activeLocations.length === 0) return;
    
    const inBtn = document.getElementById('check-in-btn');
    const outBtn = document.getElementById('check-out-btn');
    
    // Resetear estados primero
    inBtn.disabled = true;
    outBtn.disabled = true;
    inBtn.style.opacity = '0.7';
    outBtn.style.opacity = '0.7';
    
    let inRange = false;
    let closestDistance = Infinity;
    
    activeLocations.forEach((loc, index) => {
        const dist = getDistance(currentUserLat, currentUserLng, loc.latitude, loc.longitude);
        
        const circle = mapCircles[index];
        if (dist <= maxDistance) {
            inRange = true;
            if (circle) {
                circle.setStyle({
                    color: '#10b981',
                    fillColor: '#34d399'
                });
            }
        } else {
            if (circle) {
                circle.setStyle({
                    color: '#ef4444',
                    fillColor: '#f87171'
                });
            }
        }
        
        if (dist < closestDistance) {
            closestDistance = dist;
        }
    });
    
    if (inRange) {
        // En rango (Permitido)
        updateGeofenceUI('in-range', `Estás dentro del rango permitido (a ${closestDistance.toFixed(2)} metros del punto más cercano).`);
        
        // Habilitar botones en base a la fase activa
        if (currentCheckPhase === 'in_1' || currentCheckPhase === 'in_2') {
            inBtn.disabled = false;
            inBtn.style.opacity = '1';
        } else if (currentCheckPhase === 'out_1' || currentCheckPhase === 'out_2') {
            outBtn.disabled = false;
            outBtn.style.opacity = '1';
        }
    } else {
        // Fuera de rango (Bloqueado)
        updateGeofenceUI('out-of-range', `Estás fuera del rango (a ${closestDistance.toFixed(2)} metros del punto más cercano). Acércate a menos de ${maxDistance}m para marcar.`);
    }
}

function updateGeofenceUI(status, message) {
    const indicator = document.getElementById('geofence-status-indicator');
    indicator.className = `geofence-status-card ${status}`;
    
    let icon = '';
    let titleText = '';
    
    if (status === 'in-range') {
        titleText = 'Ubicación autorizada';
        icon = `
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
        `;
    } else if (status === 'out-of-range') {
        titleText = 'Ubicación no permitida';
        icon = `
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
        `;
    } else {
        titleText = 'Problema de Geolocalización';
        icon = `
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
        `;
    }
    
    indicator.innerHTML = `
        <div class="geofence-status-title">
            ${icon}
            <span>${titleText}</span>
        </div>
        <div class="geofence-status-desc">${message}</div>
    `;
}

// ==========================================================================
// REGISTRO DE MARCACIÓN (PETICIÓN POST AL SERVIDOR)
// ==========================================================================
async function submitCheck(type) {
    if (currentUserLat === null || currentUserLng === null) {
        showToast('No se puede marcar asistencia. Falta señal GPS.', 'error');
        return;
    }
    
    const btn = type === 'in' ? document.getElementById('check-in-btn') : document.getElementById('check-out-btn');
    btn.disabled = true;
    
    try {
        const response = await fetch('/api/staff/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                type: type,
                latitude: currentUserLat,
                longitude: currentUserLng
            })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showToast(`Registro de ${type === 'in' ? 'Ingreso' : 'Salida'} exitoso a las ${result.time}.`, 'success');
            await updateAttendanceStatus();
        } else {
            showToast(result.message || 'Error en la marcación.', 'error');
            btn.disabled = false;
        }
    } catch (error) {
        showToast('Error de red al marcar asistencia.', 'error');
        btn.disabled = false;
    }
}

document.getElementById('check-in-btn').addEventListener('click', () => submitCheck('in'));
document.getElementById('check-out-btn').addEventListener('click', () => submitCheck('out'));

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
    startClock();
    initStaffSession();
});
