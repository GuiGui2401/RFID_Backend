// NFC Access Control Dashboard Application

// Check authentication on load
if (!Auth.isAuthenticated()) {
    window.location.href = '/';
}

// Global state
let currentPage = {
    personnel: 1,
    logs: 1
};
let campusList = [];
let personnelList = [];
let accessChart = null;
let hourlyChart = null;

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    initUser();
    initNavigation();
    loadDashboard();
    loadCampusList();
});

// Initialize user display
function initUser() {
    const user = Auth.getUser();
    if (user) {
        document.getElementById('userName').textContent = user.username;
        document.getElementById('userRole').textContent = user.role === 'admin' ? 'Administrateur' : 'Opérateur';
        document.getElementById('userAvatar').textContent = user.username.charAt(0).toUpperCase();
    }
}

// Navigation
function initNavigation() {
    document.querySelectorAll('[data-section]').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const section = item.dataset.section;
            showSection(section);
        });
    });
}

function showSection(sectionName) {
    // Update nav
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.section === sectionName) {
            item.classList.add('active');
        }
    });

    // Show section
    document.querySelectorAll('.section').forEach(section => {
        section.classList.remove('active');
    });
    document.getElementById(sectionName + 'Section').classList.add('active');

    // Load section data
    switch (sectionName) {
        case 'dashboard':
            loadDashboard();
            break;
        case 'personnel':
            loadPersonnel();
            break;
        case 'badges':
            loadPendingBadges();
            break;
        case 'devices':
            loadDevices();
            break;
        case 'campus':
            loadCampus();
            break;
        case 'logs':
            loadLogs();
            break;
    }
}

// ===== Dashboard =====
async function loadDashboard() {
    try {
        console.log('Loading dashboard...');
        console.log('Token:', Auth.getToken()?.substring(0, 50) + '...');

        const [statsData, recentData] = await Promise.all([
            Auth.get('/api/dashboard/stats'),
            Auth.get('/api/logs/recent?limit=10')
        ]);

        console.log('Stats response:', statsData);

        if (statsData.success) {
            const stats = statsData.data.summary;
            document.getElementById('statPersonnel').textContent = stats.total_personnel;
            document.getElementById('statAccessToday').textContent = stats.access_today;
            document.getElementById('statOnlineDevices').textContent = stats.online_devices;
            document.getElementById('statTotalDevices').textContent = stats.total_devices;
            document.getElementById('statDeniedToday').textContent = stats.denied_today;
            document.getElementById('pendingBadgeCount').textContent = stats.pending_badges;

            // Update charts
            updateAccessChart(statsData.data.daily_access || []);
            updateHourlyChart(statsData.data.hourly_access || []);
        } else {
            showToast(statsData.message || 'Erreur de chargement des statistiques', 'error');
        }

        if (recentData.success) {
            renderRecentAccess(recentData.data);
        }
    } catch (error) {
        console.error('Dashboard error:', error);
        // Show persistent error message
        showPersistentError(error.message || 'Erreur de chargement du dashboard');
    }
}

// Show a persistent error that doesn't disappear
function showPersistentError(message) {
    // Remove any existing error banner
    const existing = document.getElementById('persistentError');
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = 'persistentError';
    banner.style.cssText = 'position:fixed;top:0;left:260px;right:0;background:#ef4444;color:white;padding:20px;z-index:9999;font-size:16px;';
    banner.innerHTML = `
        <strong>Erreur:</strong> ${message}
        <button onclick="this.parentElement.remove()" style="float:right;background:none;border:none;color:white;cursor:pointer;font-size:20px;">&times;</button>
        <br><small>Vérifiez la console (F12) et le fichier logs/app.log sur le serveur</small>
    `;
    document.body.prepend(banner);
}

function renderRecentAccess(logs) {
    const tbody = document.getElementById('recentAccessTable');

    if (logs.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-state"><i class="fas fa-inbox"></i><p>Aucun accès récent</p></td></tr>';
        return;
    }

    tbody.innerHTML = logs.map(log => `
        <tr>
            <td>${formatDateTime(log.timestamp)}</td>
            <td>${log.person_name || 'Inconnu'}</td>
            <td>${log.device_name || '-'}</td>
            <td>${formatAccessType(log.access_type)}</td>
            <td><span class="status status-${log.access_result}">${formatResult(log.access_result)}</span></td>
        </tr>
    `).join('');
}

function updateAccessChart(data) {
    const ctx = document.getElementById('accessChart').getContext('2d');

    const labels = data.map(d => formatDate(d.date));
    const granted = data.map(d => d.granted);
    const denied = data.map(d => d.denied);

    if (accessChart) {
        accessChart.destroy();
    }

    accessChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [
                {
                    label: 'Accordés',
                    data: granted,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    fill: true,
                    tension: 0.4
                },
                {
                    label: 'Refusés',
                    data: denied,
                    borderColor: '#ef4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: '#a0a0b8' }
                }
            },
            scales: {
                x: {
                    ticks: { color: '#6c6c8a' },
                    grid: { color: '#2d2d4a' }
                },
                y: {
                    ticks: { color: '#6c6c8a' },
                    grid: { color: '#2d2d4a' }
                }
            }
        }
    });
}

function updateHourlyChart(data) {
    const ctx = document.getElementById('hourlyChart').getContext('2d');

    // Create full 24 hours array
    const hours = Array.from({ length: 24 }, (_, i) => i);
    const counts = hours.map(h => {
        const found = data.find(d => d.hour === h);
        return found ? found.count : 0;
    });

    if (hourlyChart) {
        hourlyChart.destroy();
    }

    hourlyChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: hours.map(h => `${h}h`),
            datasets: [{
                label: 'Accès',
                data: counts,
                backgroundColor: 'rgba(99, 102, 241, 0.6)',
                borderColor: '#6366f1',
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    ticks: { color: '#6c6c8a' },
                    grid: { display: false }
                },
                y: {
                    ticks: { color: '#6c6c8a' },
                    grid: { color: '#2d2d4a' }
                }
            }
        }
    });
}

// ===== Campus =====
async function loadCampusList() {
    try {
        const response = await Auth.get('/api/campus');
        if (response.success) {
            campusList = response.data;
            updateCampusSelects();
        }
    } catch (error) {
        console.error('Error loading campus list:', error);
    }
}

function updateCampusSelects() {
    const selects = ['personnelCampus', 'deviceCampus', 'personnelCampusFilter'];
    selects.forEach(id => {
        const select = document.getElementById(id);
        if (select) {
            const currentValue = select.value;
            select.innerHTML = '<option value="">Sélectionner...</option>' +
                campusList.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
            select.value = currentValue;
        }
    });
}

async function loadCampus() {
    try {
        const response = await Auth.get('/api/campus');
        if (response.success) {
            renderCampusTable(response.data);
        }
    } catch (error) {
        showToast('Erreur de chargement des campus', 'error');
    }
}

function renderCampusTable(data) {
    const tbody = document.getElementById('campusTable');

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state"><i class="fas fa-building"></i><p>Aucun campus</p></td></tr>';
        return;
    }

    tbody.innerHTML = data.map(c => `
        <tr>
            <td><strong>${c.code}</strong></td>
            <td>${c.name}</td>
            <td>${c.city || '-'}</td>
            <td>${c.personnel_count || 0}</td>
            <td>${c.device_count || 0}</td>
            <td class="actions">
                <button onclick="editCampus(${c.id})" title="Modifier"><i class="fas fa-edit"></i></button>
                <button class="delete" onclick="deleteCampus(${c.id})" title="Supprimer"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
    `).join('');
}

function showCampusModal(campus = null) {
    document.getElementById('campusModalTitle').textContent = campus ? 'Modifier Campus' : 'Ajouter Campus';
    document.getElementById('campusId').value = campus?.id || '';
    document.getElementById('campusName').value = campus?.name || '';
    document.getElementById('campusCode').value = campus?.code || '';
    document.getElementById('campusAddress').value = campus?.address || '';
    document.getElementById('campusCity').value = campus?.city || '';
    openModal('campusModal');
}

async function editCampus(id) {
    try {
        const response = await Auth.get(`/api/campus/${id}`);
        if (response.success) {
            showCampusModal(response.data);
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function saveCampus() {
    const id = document.getElementById('campusId').value;
    const data = {
        name: document.getElementById('campusName').value,
        code: document.getElementById('campusCode').value,
        address: document.getElementById('campusAddress').value,
        city: document.getElementById('campusCity').value
    };

    try {
        const response = id
            ? await Auth.put(`/api/campus/${id}`, data)
            : await Auth.post('/api/campus', data);

        if (response.success) {
            closeModal('campusModal');
            loadCampus();
            loadCampusList();
            showToast('Campus enregistré', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function deleteCampus(id) {
    if (!confirm('Supprimer ce campus ?')) return;

    try {
        const response = await Auth.delete(`/api/campus/${id}`);
        if (response.success) {
            loadCampus();
            loadCampusList();
            showToast('Campus supprimé', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

// ===== Personnel =====
async function loadPersonnel(page = 1) {
    currentPage.personnel = page;
    const search = document.getElementById('personnelSearch')?.value || '';
    const campus = document.getElementById('personnelCampusFilter')?.value || '';

    try {
        let url = `/api/personnel?page=${page}&limit=20`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        if (campus) url += `&campus_id=${campus}`;

        const response = await Auth.get(url);
        if (response.success) {
            personnelList = response.data;
            renderPersonnelTable(response.data);
            renderPagination('personnelPagination', response.pagination, loadPersonnel);
        }
    } catch (error) {
        showToast('Erreur de chargement', 'error');
    }
}

function searchPersonnel() {
    clearTimeout(window.searchTimeout);
    window.searchTimeout = setTimeout(() => loadPersonnel(1), 300);
}

function renderPersonnelTable(data) {
    const tbody = document.getElementById('personnelTable');

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="empty-state"><i class="fas fa-users"></i><p>Aucun personnel</p></td></tr>';
        return;
    }

    tbody.innerHTML = data.map(p => `
        <tr>
            <td>${p.employee_id || p.id}</td>
            <td><strong>${p.first_name} ${p.last_name}</strong></td>
            <td>${p.email || '-'}</td>
            <td>${p.department || '-'}</td>
            <td>${p.badge_uid || '<span class="text-muted">Non assigné</span>'}</td>
            <td>${formatAccessLevel(p.access_level)}</td>
            <td><span class="status ${p.is_active ? 'status-granted' : 'status-denied'}">${p.is_active ? 'Actif' : 'Inactif'}</span></td>
            <td class="actions">
                <button onclick="editPersonnel(${p.id})" title="Modifier"><i class="fas fa-edit"></i></button>
                <button class="delete" onclick="deletePersonnel(${p.id})" title="Supprimer"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
    `).join('');
}

function showPersonnelModal(personnel = null) {
    document.getElementById('personnelModalTitle').textContent = personnel ? 'Modifier Personnel' : 'Ajouter Personnel';
    document.getElementById('personnelId').value = personnel?.id || '';
    document.getElementById('personnelFirstName').value = personnel?.first_name || '';
    document.getElementById('personnelLastName').value = personnel?.last_name || '';
    document.getElementById('personnelEmail').value = personnel?.email || '';
    document.getElementById('personnelEmployeeId').value = personnel?.employee_id || '';
    document.getElementById('personnelDepartment').value = personnel?.department || '';
    document.getElementById('personnelCampus').value = personnel?.campus_id || '';
    document.getElementById('personnelAccessLevel').value = personnel?.access_level || 'restricted';
    openModal('personnelModal');
}

async function editPersonnel(id) {
    try {
        const response = await Auth.get(`/api/personnel/${id}`);
        if (response.success) {
            showPersonnelModal(response.data);
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function savePersonnel() {
    const id = document.getElementById('personnelId').value;
    const data = {
        first_name: document.getElementById('personnelFirstName').value,
        last_name: document.getElementById('personnelLastName').value,
        email: document.getElementById('personnelEmail').value,
        employee_id: document.getElementById('personnelEmployeeId').value,
        department: document.getElementById('personnelDepartment').value,
        campus_id: document.getElementById('personnelCampus').value || null,
        access_level: document.getElementById('personnelAccessLevel').value
    };

    try {
        const response = id
            ? await Auth.put(`/api/personnel/${id}`, data)
            : await Auth.post('/api/personnel', data);

        if (response.success) {
            closeModal('personnelModal');
            loadPersonnel();
            showToast('Personnel enregistré', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function deletePersonnel(id) {
    if (!confirm('Supprimer cette personne ?')) return;

    try {
        const response = await Auth.delete(`/api/personnel/${id}`);
        if (response.success) {
            loadPersonnel();
            showToast('Personnel supprimé', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

// ===== Devices =====
async function loadDevices() {
    try {
        const response = await Auth.get('/api/devices');
        if (response.success) {
            renderDevicesTable(response.data);
        }
    } catch (error) {
        showToast('Erreur de chargement', 'error');
    }
}

function renderDevicesTable(data) {
    const tbody = document.getElementById('devicesTable');

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="empty-state"><i class="fas fa-microchip"></i><p>Aucun lecteur</p></td></tr>';
        return;
    }

    tbody.innerHTML = data.map(d => `
        <tr>
            <td><code>${d.device_id}</code></td>
            <td><strong>${d.name}</strong></td>
            <td>${d.campus_name || '-'}</td>
            <td>${d.location || '-'}</td>
            <td>${formatDeviceType(d.device_type)}</td>
            <td><span class="status ${d.is_online ? 'status-online' : 'status-offline'}">${d.is_online ? 'En ligne' : 'Hors ligne'}</span></td>
            <td>${d.last_heartbeat ? formatDateTime(d.last_heartbeat) : 'Jamais'}</td>
            <td class="actions">
                <button onclick="editDevice(${d.id})" title="Modifier"><i class="fas fa-edit"></i></button>
                <button class="delete" onclick="deleteDevice(${d.id})" title="Supprimer"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
    `).join('');
}

function showDeviceModal(device = null) {
    document.getElementById('deviceModalTitle').textContent = device ? 'Modifier Lecteur' : 'Ajouter Lecteur';
    document.getElementById('deviceId').value = device?.id || '';
    document.getElementById('deviceDeviceId').value = device?.device_id || '';
    document.getElementById('deviceName').value = device?.name || '';
    document.getElementById('deviceCampus').value = device?.campus_id || '';
    document.getElementById('deviceLocation').value = device?.location || '';
    document.getElementById('deviceType').value = device?.device_type || 'both';
    openModal('deviceModal');
}

async function editDevice(id) {
    try {
        const response = await Auth.get(`/api/devices/${id}`);
        if (response.success) {
            showDeviceModal(response.data);
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function saveDevice() {
    const id = document.getElementById('deviceId').value;
    const data = {
        device_id: document.getElementById('deviceDeviceId').value,
        name: document.getElementById('deviceName').value,
        campus_id: document.getElementById('deviceCampus').value || null,
        location: document.getElementById('deviceLocation').value,
        device_type: document.getElementById('deviceType').value
    };

    try {
        const response = id
            ? await Auth.put(`/api/devices/${id}`, data)
            : await Auth.post('/api/devices', data);

        if (response.success) {
            closeModal('deviceModal');
            loadDevices();
            showToast('Lecteur enregistré', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function deleteDevice(id) {
    if (!confirm('Supprimer ce lecteur ?')) return;

    try {
        const response = await Auth.delete(`/api/devices/${id}`);
        if (response.success) {
            loadDevices();
            showToast('Lecteur supprimé', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

// ===== Badges =====
async function loadPendingBadges() {
    try {
        const response = await Auth.get('/api/badges/pending');
        if (response.success) {
            renderPendingBadges(response.data);
            document.getElementById('pendingBadgeCount').textContent = response.data.length;
        }
    } catch (error) {
        showToast('Erreur de chargement', 'error');
    }
}

function renderPendingBadges(data) {
    const tbody = document.getElementById('pendingBadgesTable');

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-state"><i class="fas fa-id-badge"></i><p>Aucun badge en attente</p></td></tr>';
        return;
    }

    tbody.innerHTML = data.map(b => `
        <tr>
            <td><code>${b.badge_uid}</code></td>
            <td>${b.device_name || '-'} ${b.device_location ? `(${b.device_location})` : ''}</td>
            <td>${formatDateTime(b.scanned_at)}</td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="showAssociateBadgeModal(${b.id}, '${b.badge_uid}')">
                    <i class="fas fa-link"></i> Associer
                </button>
                <button class="btn btn-sm btn-danger" onclick="rejectBadge(${b.id})">
                    <i class="fas fa-times"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

async function showAssociateBadgeModal(enrollmentId, badgeUid) {
    document.getElementById('associateEnrollmentId').value = enrollmentId;
    document.getElementById('associateBadgeUid').textContent = badgeUid;

    // Load personnel without badges
    try {
        const response = await Auth.get('/api/personnel?limit=1000');
        if (response.success) {
            const select = document.getElementById('associatePersonnel');
            const noBadge = response.data.filter(p => !p.badge_uid);
            select.innerHTML = '<option value="">Sélectionner...</option>' +
                noBadge.map(p => `<option value="${p.id}">${p.first_name} ${p.last_name} (${p.employee_id || 'ID:' + p.id})</option>`).join('');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }

    openModal('associateBadgeModal');
}

async function associateBadge() {
    const enrollmentId = document.getElementById('associateEnrollmentId').value;
    const personnelId = document.getElementById('associatePersonnel').value;

    if (!personnelId) {
        showToast('Sélectionnez une personne', 'warning');
        return;
    }

    try {
        const response = await Auth.post('/api/badges/associate', {
            enrollment_id: enrollmentId,
            personnel_id: personnelId
        });

        if (response.success) {
            closeModal('associateBadgeModal');
            loadPendingBadges();
            showToast('Badge associé', 'success');
        } else {
            showToast(response.message, 'error');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

async function rejectBadge(id) {
    if (!confirm('Rejeter ce badge ?')) return;

    try {
        const response = await Auth.delete(`/api/badges/reject/${id}`);
        if (response.success) {
            loadPendingBadges();
            showToast('Badge rejeté', 'success');
        }
    } catch (error) {
        showToast('Erreur', 'error');
    }
}

// ===== Logs =====
async function loadLogs(page = 1) {
    currentPage.logs = page;
    const dateFrom = document.getElementById('logsDateFrom')?.value || '';
    const dateTo = document.getElementById('logsDateTo')?.value || '';
    const result = document.getElementById('logsResultFilter')?.value || '';

    try {
        let url = `/api/logs?page=${page}&limit=50`;
        if (dateFrom) url += `&date_from=${dateFrom}`;
        if (dateTo) url += `&date_to=${dateTo}`;
        if (result) url += `&access_result=${result}`;

        const response = await Auth.get(url);
        if (response.success) {
            renderLogsTable(response.data);
            renderPagination('logsPagination', response.pagination, loadLogs);
        }
    } catch (error) {
        showToast('Erreur de chargement', 'error');
    }
}

function renderLogsTable(data) {
    const tbody = document.getElementById('logsTable');

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-state"><i class="fas fa-clock-rotate-left"></i><p>Aucun log</p></td></tr>';
        return;
    }

    tbody.innerHTML = data.map(l => `
        <tr>
            <td>${formatDateTime(l.timestamp)}</td>
            <td>${l.first_name ? `${l.first_name} ${l.last_name}` : 'Inconnu'}</td>
            <td><code>${l.badge_uid}</code></td>
            <td>${l.device_name || '-'}</td>
            <td>${formatAccessType(l.access_type)}</td>
            <td><span class="status status-${l.access_result}">${formatResult(l.access_result)}</span></td>
            <td>${l.denial_reason || '-'}</td>
        </tr>
    `).join('');
}

function exportLogs() {
    showToast('Export en cours...', 'info');
    // In a real app, this would trigger a CSV/Excel download
}

// ===== Utility Functions =====
function formatDateTime(date) {
    if (!date) return '-';
    return new Date(date).toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function formatDate(date) {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit'
    });
}

function formatAccessType(type) {
    const types = {
        'entry': 'Entrée',
        'exit': 'Sortie',
        'denied': 'Refusé',
        'unknown': 'Inconnu'
    };
    return types[type] || type;
}

function formatResult(result) {
    const results = {
        'granted': 'Accordé',
        'denied': 'Refusé',
        'error': 'Erreur'
    };
    return results[result] || result;
}

function formatAccessLevel(level) {
    const levels = {
        'full': 'Complet',
        'restricted': 'Restreint',
        'temporary': 'Temporaire',
        'none': 'Aucun'
    };
    return levels[level] || level;
}

function formatDeviceType(type) {
    const types = {
        'entry': 'Entrée',
        'exit': 'Sortie',
        'both': 'Entrée/Sortie'
    };
    return types[type] || type;
}

// Modal functions
function openModal(id) {
    document.getElementById(id).classList.add('active');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

// Close modal on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            overlay.classList.remove('active');
        }
    });
});

// Pagination renderer
function renderPagination(containerId, pagination, callback) {
    const container = document.getElementById(containerId);
    if (!pagination || pagination.pages <= 1) {
        container.innerHTML = '';
        return;
    }

    container.innerHTML = `
        <button ${pagination.page <= 1 ? 'disabled' : ''} onclick="${callback.name}(${pagination.page - 1})">
            <i class="fas fa-chevron-left"></i>
        </button>
        <span class="page-info">Page ${pagination.page} / ${pagination.pages}</span>
        <button ${pagination.page >= pagination.pages ? 'disabled' : ''} onclick="${callback.name}(${pagination.page + 1})">
            <i class="fas fa-chevron-right"></i>
        </button>
    `;
}

// Toast notifications
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
        <span>${message}</span>
    `;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.animation = 'slideIn 0.3s ease reverse';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}
