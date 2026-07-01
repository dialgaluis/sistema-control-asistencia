import math
from flask import Flask, request, jsonify, session, send_from_directory, redirect, url_for, send_file
from database import get_db, init_db
from excel_generator import generate_attendance_excel
from functools import wraps
from datetime import datetime
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
import os

app = Flask(__name__, static_folder='public', static_url_path='/public')
app.secret_key = 'control_de_asistencia_secret_key_2026_xYz'

# Inicializar la base de datos al importar (necesario para Vercel/WSGI)
init_db()


# -------------------------------------------------------------
# FÓRMULA DE HAVERSINE (Cálculo de Distancia Terrestre)
# -------------------------------------------------------------
def calculate_distance(lat1, lon1, lat2, lon2):
    R = 6371000.0  # Radio de la Tierra en metros
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    
    a = (math.sin(delta_phi / 2.0) ** 2) + \
        math.cos(phi1) * math.cos(phi2) * \
        (math.sin(delta_lambda / 2.0) ** 2)
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return R * c

# -------------------------------------------------------------
# DECORADORES DE SEGURIDAD
# -------------------------------------------------------------
def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({"success": False, "message": "Inicie sesión para continuar."}), 401
        return f(*args, **kwargs)
    return decorated_function

def superadmin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session or session.get('role') != 'superadmin':
            return jsonify({"success": False, "message": "Acceso denegado. Se requieren permisos de Administrador Principal."}), 403
        return f(*args, **kwargs)
    return decorated_function

def admin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session or session.get('role') != 'admin':
            return jsonify({"success": False, "message": "Acceso denegado. Se requieren permisos de administrador."}), 403
        return f(*args, **kwargs)
    return decorated_function

def staff_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session or session.get('role') != 'staff':
            return jsonify({"success": False, "message": "Acceso denegado. Se requiere cuenta de personal."}), 403
        return f(*args, **kwargs)
    return decorated_function

# -------------------------------------------------------------
# RUTAS DE NAVEGACIÓN Y VISTAS PROTEGIDAS
# -------------------------------------------------------------
@app.route('/')
def home():
    if 'user_id' in session:
        role = session.get('role')
        if role == 'superadmin':
            return redirect(url_for('superadmin_view'))
        elif role == 'admin':
            return redirect(url_for('admin_view'))
        return redirect(url_for('staff_view'))
    return send_from_directory('views', 'login.html')

@app.route('/superadmin')
def superadmin_view():
    if 'user_id' not in session or session.get('role') != 'superadmin':
        return redirect(url_for('home'))
    return send_from_directory('views', 'superadmin.html')

@app.route('/admin')
def admin_view():
    if 'user_id' not in session or session.get('role') != 'admin':
        return redirect(url_for('home'))
    return send_from_directory('views', 'admin.html')

@app.route('/staff')
def staff_view():
    if 'user_id' not in session or session.get('role') != 'staff':
        return redirect(url_for('home'))
    return send_from_directory('views', 'staff.html')

# -------------------------------------------------------------
# API: AUTENTICACIÓN
# -------------------------------------------------------------
@app.route('/api/auth/login', methods=['POST'])
def api_login():
    data = request.json
    username = data.get('username')
    password = data.get('password')
    
    if not username or not password:
        return jsonify({"success": False, "message": "Falta usuario y/o contraseña."}), 400
        
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM users WHERE username = ?', (username,))
    user = cursor.fetchone()
    conn.close()
    
    if user and check_password_hash(user['password'], password):
        session['user_id'] = user['id']
        session['username'] = user['username']
        session['role'] = user['role']
        session['first_name'] = user['first_name']
        session['last_name'] = user['last_name']
        return jsonify({"success": True, "role": user['role']})
        
    return jsonify({"success": False, "message": "Usuario o contraseña incorrectos."}), 401

@app.route('/api/auth/logout', methods=['POST'])
def api_logout():
    session.clear()
    return jsonify({"success": True})

@app.route('/api/auth/session', methods=['GET'])
@login_required
def api_session():
    user_id = session.get('user_id')
    role = session.get('role')
    
    conn = get_db()
    cursor = conn.cursor()
    
    company_name = None
    company_logo = None
    
    if role == 'admin':
        cursor.execute('SELECT company_name, company_logo FROM users WHERE id = ?', (user_id,))
        row = cursor.fetchone()
        if row:
            company_name = row['company_name']
            company_logo = row['company_logo']
    elif role == 'staff':
        cursor.execute('''
            SELECT admin.company_name, admin.company_logo 
            FROM users staff
            LEFT JOIN users admin ON staff.admin_id = admin.id
            WHERE staff.id = ?
        ''', (user_id,))
        row = cursor.fetchone()
        if row:
            company_name = row['company_name']
            company_logo = row['company_logo']
    elif role == 'superadmin':
        company_name = 'Panel de Administración Principal'
        
    conn.close()
    
    return jsonify({
        "id": user_id,
        "username": session.get('username'),
        "role": role,
        "first_name": session.get('first_name'),
        "last_name": session.get('last_name'),
        "company_name": company_name,
        "company_logo": company_logo
    })

# -------------------------------------------------------------
# API: SUPER ADMINISTRADOR - GESTIÓN DE SUB-ADMINS
# -------------------------------------------------------------
@app.route('/api/superadmin/subadmins', methods=['GET'])
@superadmin_required
def get_subadmins():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT u.id, u.username, u.first_name, u.last_name, u.company_name, u.company_logo, u.max_workers,
               (SELECT COUNT(*) FROM users s WHERE s.role = 'staff' AND s.admin_id = u.id) as worker_count
        FROM users u
        WHERE u.role = 'admin'
        ORDER BY u.id DESC
    ''')
    subadmins = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(subadmins)

@app.route('/api/superadmin/subadmins', methods=['POST'])
@superadmin_required
def add_subadmin():
    username = request.form.get('username')
    password = request.form.get('password')
    first_name = request.form.get('first_name')
    last_name = request.form.get('last_name')
    company_name = request.form.get('company_name')
    
    try:
        max_workers = int(request.form.get('max_workers', 10))
    except (ValueError, TypeError):
        max_workers = 10
        
    if not username or not password or not first_name or not last_name or not company_name:
        return jsonify({"success": False, "message": "Todos los campos son requeridos."}), 400
        
    hashed_password = generate_password_hash(password)
    
    # Manejar subida de logotipo
    logo_file = request.files.get('company_logo')
    logo_path = None
    if logo_file and logo_file.filename != '':
        os.makedirs(os.path.join(app.static_folder, 'logos'), exist_ok=True)
        filename = f"{int(datetime.now().timestamp())}_{secure_filename(logo_file.filename)}"
        logo_file.save(os.path.join(app.static_folder, 'logos', filename))
        logo_path = f"/public/logos/{filename}"
        
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute('''
            INSERT INTO users (username, password, role, first_name, last_name, company_name, company_logo, max_workers)
            VALUES (?, ?, 'admin', ?, ?, ?, ?, ?)
        ''', (username, hashed_password, first_name, last_name, company_name, logo_path, max_workers))
        conn.commit()
        new_id = cursor.lastrowid
        conn.close()
        return jsonify({"success": True, "id": new_id})
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"success": False, "message": "El nombre de usuario ya está registrado."}), 400

@app.route('/api/superadmin/subadmins/<int:subadmin_id>', methods=['POST', 'PUT'])
@superadmin_required
def update_subadmin(subadmin_id):
    username = request.form.get('username')
    first_name = request.form.get('first_name')
    last_name = request.form.get('last_name')
    company_name = request.form.get('company_name')
    password = request.form.get('password')
    
    try:
        max_workers = int(request.form.get('max_workers', 10))
    except (ValueError, TypeError):
        max_workers = 10
        
    if not username or not first_name or not last_name or not company_name:
        return jsonify({"success": False, "message": "Los campos Usuario, Nombre, Apellido y Empresa son requeridos."}), 400
        
    conn = get_db()
    cursor = conn.cursor()
    
    # Obtener el logotipo actual
    cursor.execute("SELECT company_logo FROM users WHERE id = ?", (subadmin_id,))
    sub_row = cursor.fetchone()
    if not sub_row:
        conn.close()
        return jsonify({"success": False, "message": "Sub-administrador no encontrado."}), 404
        
    logo_path = sub_row['company_logo']
    
    # Manejar nueva subida de logotipo
    logo_file = request.files.get('company_logo')
    if logo_file and logo_file.filename != '':
        os.makedirs(os.path.join(app.static_folder, 'logos'), exist_ok=True)
        filename = f"{int(datetime.now().timestamp())}_{secure_filename(logo_file.filename)}"
        logo_file.save(os.path.join(app.static_folder, 'logos', filename))
        
        # Eliminar el logo anterior si existía
        if logo_path:
            old_file_path = os.path.join(app.static_folder, 'logos', os.path.basename(logo_path))
            if os.path.exists(old_file_path):
                try:
                    os.remove(old_file_path)
                except Exception:
                    pass
                    
        logo_path = f"/public/logos/{filename}"
        
    try:
        if password and password.strip() != '':
            hashed_password = generate_password_hash(password)
            cursor.execute('''
                UPDATE users 
                SET username = ?, password = ?, first_name = ?, last_name = ?, company_name = ?, company_logo = ?, max_workers = ?
                WHERE id = ? AND role = 'admin'
            ''', (username, hashed_password, first_name, last_name, company_name, logo_path, max_workers, subadmin_id))
        else:
            cursor.execute('''
                UPDATE users 
                SET username = ?, first_name = ?, last_name = ?, company_name = ?, company_logo = ?, max_workers = ?
                WHERE id = ? AND role = 'admin'
            ''', (username, first_name, last_name, company_name, logo_path, max_workers, subadmin_id))
            
        conn.commit()
        conn.close()
        return jsonify({"success": True})
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"success": False, "message": "El nombre de usuario ya está en uso por otro registro."}), 400

@app.route('/api/superadmin/subadmins/<int:subadmin_id>', methods=['DELETE'])
@superadmin_required
def delete_subadmin(subadmin_id):
    conn = get_db()
    cursor = conn.cursor()
    
    # Obtener el logotipo para eliminar el archivo
    cursor.execute("SELECT company_logo FROM users WHERE id = ?", (subadmin_id,))
    row = cursor.fetchone()
    if row and row['company_logo']:
        old_file_path = os.path.join(app.static_folder, 'logos', os.path.basename(row['company_logo']))
        if os.path.exists(old_file_path):
            try:
                os.remove(old_file_path)
            except Exception:
                pass
                
    cursor.execute("DELETE FROM users WHERE id = ? AND role = 'admin'", (subadmin_id,))
    conn.commit()
    conn.close()
    return jsonify({"success": True})

# -------------------------------------------------------------
# API: ADMINISTRADOR - GESTIÓN DE PERSONAL (CRUD)
# -------------------------------------------------------------
@app.route('/api/admin/staff', methods=['GET'])
@admin_required
def get_staff():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT id, username, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days 
        FROM users WHERE role = 'staff' AND admin_id = ? ORDER BY last_name ASC, first_name ASC
    ''', (session['user_id'],))
    staff = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(staff)

@app.route('/api/admin/staff', methods=['POST'])
@admin_required
def add_staff():
    data = request.json
    username = data.get('username')
    password = data.get('password')
    first_name = data.get('first_name')
    last_name = data.get('last_name')
    work_start_time = data.get('work_start_time')
    work_end_time = data.get('work_end_time')
    work_start_time_2 = data.get('work_start_time_2')
    work_end_time_2 = data.get('work_end_time_2')
    work_days = data.get('work_days')
    
    if not username or not password or not first_name or not last_name:
        return jsonify({"success": False, "message": "Los campos Usuario, Contraseña, Nombre y Apellido son requeridos."}), 400
        
    admin_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    # Verificar límite de colaboradores
    cursor.execute('SELECT max_workers FROM users WHERE id = ?', (admin_id,))
    admin_row = cursor.fetchone()
    max_workers = admin_row['max_workers'] if admin_row else 10
    
    cursor.execute('SELECT COUNT(*) as count FROM users WHERE role = \'staff\' AND admin_id = ?', (admin_id,))
    current_workers = cursor.fetchone()['count']
    
    if max_workers is not None and current_workers >= max_workers:
        conn.close()
        return jsonify({"success": False, "message": f"Límite de colaboradores alcanzado (Máximo: {max_workers}). No puede registrar más personal."}), 400
        
    hashed_password = generate_password_hash(password)
    
    try:
        cursor.execute('''
            INSERT INTO users (username, password, role, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days, admin_id)
            VALUES (?, ?, 'staff', ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (username, hashed_password, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days, admin_id))
        conn.commit()
        new_id = cursor.lastrowid
        conn.close()
        return jsonify({"success": True, "id": new_id})
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"success": False, "message": "El nombre de usuario ya está registrado."}), 400

@app.route('/api/admin/staff/<int:user_id>', methods=['PUT'])
@admin_required
def update_staff(user_id):
    data = request.json
    username = data.get('username')
    first_name = data.get('first_name')
    last_name = data.get('last_name')
    work_start_time = data.get('work_start_time')
    work_end_time = data.get('work_end_time')
    work_start_time_2 = data.get('work_start_time_2')
    work_end_time_2 = data.get('work_end_time_2')
    work_days = data.get('work_days')
    password = data.get('password')
    
    if not username or not first_name or not last_name:
        return jsonify({"success": False, "message": "Los campos Usuario, Nombre y Apellido son requeridos."}), 400
        
    conn = get_db()
    cursor = conn.cursor()
    try:
        if password:
            hashed_password = generate_password_hash(password)
            cursor.execute('''
                UPDATE users 
                SET username = ?, password = ?, first_name = ?, last_name = ?, work_start_time = ?, work_end_time = ?, work_start_time_2 = ?, work_end_time_2 = ?, work_days = ?
                WHERE id = ? AND role = 'staff' AND admin_id = ?
            ''', (username, hashed_password, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days, user_id, session['user_id']))
        else:
            cursor.execute('''
                UPDATE users 
                SET username = ?, first_name = ?, last_name = ?, work_start_time = ?, work_end_time = ?, work_start_time_2 = ?, work_end_time_2 = ?, work_days = ?
                WHERE id = ? AND role = 'staff' AND admin_id = ?
            ''', (username, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days, user_id, session['user_id']))
        
        conn.commit()
        conn.close()
        return jsonify({"success": True})
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"success": False, "message": "El nombre de usuario ya está en uso por otro registro."}), 400

@app.route('/api/admin/staff/<int:user_id>', methods=['DELETE'])
@admin_required
def delete_staff(user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM users WHERE id = ? AND role = 'staff' AND admin_id = ?", (user_id, session['user_id']))
    conn.commit()
    conn.close()
    return jsonify({"success": True})

# -------------------------------------------------------------
# API: ADMINISTRADOR - CONFIGURACIÓN DE GEOVALLA
# -------------------------------------------------------------
@app.route('/api/admin/config', methods=['GET'])
@login_required
def get_config():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM config')
    rows = cursor.fetchall()
    conn.close()
    
    config = {}
    for row in rows:
        config[row['key']] = row['value']
    return jsonify(config)

@app.route('/api/admin/config', methods=['POST'])
@admin_required
def update_config():
    data = request.json
    allowed_latitude = data.get('allowed_latitude')
    allowed_longitude = data.get('allowed_longitude')
    max_distance = data.get('max_distance', '5')
    
    if allowed_latitude is None or allowed_longitude is None:
        return jsonify({"success": False, "message": "Coordenadas latitud y longitud son requeridas."}), 400
        
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("INSERT OR REPLACE INTO config (key, value) VALUES ('allowed_latitude', ?)", (str(allowed_latitude),))
    cursor.execute("INSERT OR REPLACE INTO config (key, value) VALUES ('allowed_longitude', ?)", (str(allowed_longitude),))
    cursor.execute("INSERT OR REPLACE INTO config (key, value) VALUES ('max_distance', ?)", (str(max_distance),))
    conn.commit()
    conn.close()
    return jsonify({"success": True})

# -------------------------------------------------------------
# API: ADMINISTRADOR - GESTIÓN DE UBICACIONES MÚLTIPLES
# -------------------------------------------------------------
@app.route('/api/admin/locations', methods=['GET'])
@login_required
def get_locations():
    conn = get_db()
    cursor = conn.cursor()
    role = session.get('role')
    if role == 'staff':
        # Obtener admin_id de este staff
        cursor.execute('SELECT admin_id FROM users WHERE id = ?', (session['user_id'],))
        row = cursor.fetchone()
        admin_id = row['admin_id'] if row else None
        cursor.execute('SELECT * FROM locations WHERE admin_id = ? ORDER BY id ASC', (admin_id,))
    elif role == 'admin':
        cursor.execute('SELECT * FROM locations WHERE admin_id = ? ORDER BY id ASC', (session['user_id'],))
    else:
        cursor.execute('SELECT * FROM locations ORDER BY id ASC')
    locations = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(locations)

@app.route('/api/admin/locations', methods=['POST'])
@admin_required
def add_location():
    data = request.json
    name = data.get('name')
    try:
        latitude = float(data.get('latitude'))
        longitude = float(data.get('longitude'))
    except (TypeError, ValueError):
        return jsonify({"success": False, "message": "Latitud y Longitud son requeridas y deben ser números."}), 400
        
    if not name or not name.strip():
        return jsonify({"success": False, "message": "El nombre de la ubicación es requerido."}), 400
        
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('INSERT INTO locations (name, latitude, longitude, admin_id) VALUES (?, ?, ?, ?)', (name.strip(), latitude, longitude, session['user_id']))
    conn.commit()
    new_id = cursor.lastrowid
    conn.close()
    return jsonify({"success": True, "id": new_id})

@app.route('/api/admin/locations/<int:loc_id>', methods=['DELETE'])
@admin_required
def delete_location(loc_id):
    conn = get_db()
    cursor = conn.cursor()
    
    # Evitar dejar el sistema sin ninguna ubicación para este admin
    cursor.execute('SELECT COUNT(*) as count FROM locations WHERE admin_id = ?', (session['user_id'],))
    count = cursor.fetchone()['count']
    if count <= 1:
        conn.close()
        return jsonify({"success": False, "message": "Debe haber al menos una ubicación registrada para que el personal pueda marcar."}), 400
        
    cursor.execute('DELETE FROM locations WHERE id = ? AND admin_id = ?', (loc_id, session['user_id']))
    conn.commit()
    conn.close()
    return jsonify({"success": True})

# -------------------------------------------------------------
# API: ADMINISTRADOR - HISTORIAL Y EXPORTACIÓN EXCEL
# -------------------------------------------------------------
@app.route('/api/admin/logs', methods=['GET'])
@admin_required
def get_logs():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT l.id, l.user_id, l.date, l.check_in, l.check_out, 
               l.check_in_lat, l.check_in_lng, l.check_out_lat, l.check_out_lng,
               l.check_in_2, l.check_out_2, l.check_in_lat_2, l.check_in_lng_2, l.check_out_lat_2, l.check_out_lng_2,
               u.username, u.first_name, u.last_name, u.work_start_time, u.work_end_time, u.work_start_time_2, u.work_end_time_2
        FROM logs l
        JOIN users u ON l.user_id = u.id
        WHERE u.admin_id = ?
        ORDER BY l.date DESC, l.check_in DESC
    ''', (session['user_id'],))
    logs = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(logs)

@app.route('/api/admin/export', methods=['GET'])
@admin_required
def export_excel():
    user_id = request.args.get('user_id', type=int)
    conn = get_db()
    cursor = conn.cursor()
    
    # Obtener personal (general o individual)
    if user_id:
        cursor.execute('''
            SELECT id, username, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days 
            FROM users WHERE id = ? AND role = 'staff' AND admin_id = ?
        ''', (user_id, session['user_id']))
    else:
        cursor.execute('''
            SELECT id, username, first_name, last_name, work_start_time, work_end_time, work_start_time_2, work_end_time_2, work_days 
            FROM users WHERE role = 'staff' AND admin_id = ? ORDER BY id ASC
        ''', (session['user_id'],))
    staff_list = [dict(row) for row in cursor.fetchall()]
    
    # Obtener logs (general o individual)
    if user_id:
        cursor.execute('''
            SELECT l.date, l.check_in, l.check_out, l.check_in_2, l.check_out_2, u.username, u.first_name, u.last_name
            FROM logs l
            JOIN users u ON l.user_id = u.id
            WHERE l.user_id = ? AND u.admin_id = ?
            ORDER BY l.date ASC
        ''', (user_id, session['user_id']))
    else:
        cursor.execute('''
            SELECT l.date, l.check_in, l.check_out, l.check_in_2, l.check_out_2, u.username, u.first_name, u.last_name
            FROM logs l
            JOIN users u ON l.user_id = u.id
            WHERE u.admin_id = ?
            ORDER BY l.date ASC, u.username ASC
        ''', (session['user_id'],))
    logs_list = [dict(row) for row in cursor.fetchall()]
    conn.close()
    
    # Generar el archivo en formato binario
    excel_data = generate_attendance_excel(staff_list, logs_list)
    
    # Determinar nombre del archivo
    if user_id and staff_list:
        username_str = staff_list[0]['username']
        filename = f'Reporte_Asistencias_{username_str}_{datetime.now().strftime("%Y-%m-%d")}.xlsx'
    else:
        filename = f'Reporte_Asistencias_{datetime.now().strftime("%Y-%m-%d")}.xlsx'
        
    # Enviar archivo excel generado
    import io
    return send_file(
        io.BytesIO(excel_data),
        mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        as_attachment=True,
        download_name=filename
    )

# -------------------------------------------------------------
# API: PERSONAL - ESTADO Y REGISTRO DE MARCACIÓN
# -------------------------------------------------------------
@app.route('/api/staff/status', methods=['GET'])
@staff_required
def get_staff_status():
    user_id = session.get('user_id')
    current_date = datetime.now().strftime('%Y-%m-%d')
    
    conn = get_db()
    cursor = conn.cursor()
    
    # Obtener el horario para saber si es discontinuo
    cursor.execute('SELECT work_start_time_2, work_end_time_2 FROM users WHERE id = ?', (user_id,))
    user_row = cursor.fetchone()
    is_discontinuous = False
    if user_row and user_row['work_start_time_2'] and user_row['work_end_time_2']:
        is_discontinuous = True
        
    cursor.execute('SELECT * FROM logs WHERE user_id = ? AND date = ?', (user_id, current_date))
    log = cursor.fetchone()
    
    # También obtenemos las marcaciones históricas de este empleado para su vista
    cursor.execute('SELECT date, check_in, check_out, check_in_2, check_out_2 FROM logs WHERE user_id = ? ORDER BY date DESC LIMIT 10', (user_id,))
    history = [dict(row) for row in cursor.fetchall()]
    conn.close()
    
    status = {
        "date": current_date,
        "is_discontinuous": is_discontinuous,
        "checked_in": False,
        "check_in_time": None,
        "checked_out": False,
        "check_out_time": None,
        "checked_in_2": False,
        "check_in_2_time": None,
        "checked_out_2": False,
        "check_out_2_time": None,
        "history": history
    }
    
    if log:
        if log['check_in']:
            status['checked_in'] = True
            status['check_in_time'] = log['check_in']
        if log['check_out']:
            status['checked_out'] = True
            status['check_out_time'] = log['check_out']
        if log['check_in_2']:
            status['checked_in_2'] = True
            status['check_in_2_time'] = log['check_in_2']
        if log['check_out_2']:
            status['checked_out_2'] = True
            status['check_out_2_time'] = log['check_out_2']
            
    return jsonify(status)

@app.route('/api/staff/check', methods=['POST'])
@staff_required
def staff_check():
    data = request.json
    check_type = data.get('type')  # 'in' o 'out'
    
    try:
        user_lat = float(data.get('latitude'))
        user_lng = float(data.get('longitude'))
    except (TypeError, ValueError):
        return jsonify({"success": False, "message": "Datos de geolocalización GPS inválidos."}), 400
        
    if check_type not in ['in', 'out']:
        return jsonify({"success": False, "message": "Tipo de marcación inválido."}), 400
        
    conn = get_db()
    cursor = conn.cursor()
    
    # Obtener el usuario para saber si es discontinuo
    user_id = session.get('user_id')
    cursor.execute('SELECT work_start_time_2, work_end_time_2 FROM users WHERE id = ?', (user_id,))
    user_row = cursor.fetchone()
    is_discontinuous = False
    if user_row and user_row['work_start_time_2'] and user_row['work_end_time_2']:
        is_discontinuous = True
        
    # Obtener el rango permitido
    cursor.execute("SELECT value FROM config WHERE key = 'max_distance'")
    max_distance = float(cursor.fetchone()['value'])
    
    # Obtener todas las ubicaciones registradas
    cursor.execute("SELECT * FROM locations")
    locations = [dict(row) for row in cursor.fetchall()]
    
    # Validar distancia contra todas las ubicaciones
    in_range = False
    closest_distance = float('inf')
    for loc in locations:
        distance = calculate_distance(user_lat, user_lng, loc['latitude'], loc['longitude'])
        if distance < closest_distance:
            closest_distance = distance
        if distance <= max_distance:
            in_range = True
            break
            
    if not in_range:
        conn.close()
        return jsonify({
            "success": False, 
            "message": f"Estás demasiado lejos de cualquier punto de asistencia registrado. Distancia al punto más cercano: {closest_distance:.2f} metros (Máximo permitido: {max_distance} metros)."
        }), 400
        
    now = datetime.now()
    current_date = now.strftime('%Y-%m-%d')
    current_time = now.strftime('%H:%M:%S')
    
    cursor.execute('SELECT * FROM logs WHERE user_id = ? AND date = ?', (user_id, current_date))
    existing_log = cursor.fetchone()
    
    if check_type == 'in':
        # Primero revisamos si ya marcó el primer ingreso
        if not existing_log or not existing_log['check_in']:
            # Registrar primer ingreso
            if existing_log:
                cursor.execute('''
                    UPDATE logs 
                    SET check_in = ?, check_in_lat = ?, check_in_lng = ?
                    WHERE id = ?
                ''', (current_time, user_lat, user_lng, existing_log['id']))
            else:
                cursor.execute('''
                    INSERT INTO logs (user_id, date, check_in, check_in_lat, check_in_lng)
                    VALUES (?, ?, ?, ?, ?)
                ''', (user_id, current_date, current_time, user_lat, user_lng))
        else:
            # Ya marcó el primer ingreso. ¿Es horario discontinuo?
            if not is_discontinuous:
                conn.close()
                return jsonify({"success": False, "message": "Ya has registrado tu ingreso para el día de hoy."}), 400
            
            # Es discontinuo. ¿Ya marcó el segundo ingreso?
            if existing_log['check_in_2']:
                conn.close()
                return jsonify({"success": False, "message": "Ya has registrado tu segundo ingreso para el día de hoy."}), 400
            
            # Registrar segundo ingreso
            cursor.execute('''
                UPDATE logs 
                SET check_in_2 = ?, check_in_lat_2 = ?, check_in_lng_2 = ?
                WHERE id = ?
            ''', (current_time, user_lat, user_lng, existing_log['id']))
            
    elif check_type == 'out':
        # Para marcar salida, debe haber al menos un ingreso registrado
        if not existing_log or not existing_log['check_in']:
            conn.close()
            return jsonify({"success": False, "message": "No puedes registrar la salida sin antes haber marcado tu ingreso."}), 400
            
        # Revisamos si el primer turno ya registró su salida
        if not existing_log['check_out']:
            # Registrar primer salida
            cursor.execute('''
                UPDATE logs 
                SET check_out = ?, check_out_lat = ?, check_out_lng = ?
                WHERE id = ?
            ''', (current_time, user_lat, user_lng, existing_log['id']))
        else:
            # Ya marcó la primera salida. ¿Es horario discontinuo?
            if not is_discontinuous:
                conn.close()
                return jsonify({"success": False, "message": "Ya has registrado tu salida para el día de hoy."}), 400
                
            # Es discontinuo. ¿Marcó el segundo ingreso antes?
            if not existing_log['check_in_2']:
                conn.close()
                return jsonify({"success": False, "message": "No puedes registrar la segunda salida sin antes haber marcado tu segundo ingreso."}), 400
                
            # ¿Ya marcó la segunda salida?
            if existing_log['check_out_2']:
                conn.close()
                return jsonify({"success": False, "message": "Ya has registrado tu segunda salida para el día de hoy."}), 400
                
            # Registrar segunda salida
            cursor.execute('''
                UPDATE logs 
                SET check_out_2 = ?, check_out_lat_2 = ?, check_out_lng_2 = ?
                WHERE id = ?
            ''', (current_time, user_lat, user_lng, existing_log['id']))
            
    conn.commit()
    conn.close()
    return jsonify({"success": True, "time": current_time})

# -------------------------------------------------------------
# INICIO DE LA APLICACIÓN
# -------------------------------------------------------------
if __name__ == '__main__':
    # Crear carpetas si no existen
    os.makedirs('views', exist_ok=True)
    os.makedirs('public', exist_ok=True)
    
    init_db()
    
    print("Servidor activo en: http://localhost:5000")
    app.run(debug=True, host='0.0.0.0', port=5000)
