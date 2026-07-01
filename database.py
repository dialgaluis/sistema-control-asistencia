import sqlite3
import os
from werkzeug.security import generate_password_hash

# Usar /tmp/attendance.db en Vercel debido a las restricciones de solo lectura del sistema de archivos
if os.environ.get('VERCEL') == '1' or os.environ.get('VERCEL_ENV') is not None:
    DATABASE_FILE = '/tmp/attendance.db'
else:
    DATABASE_FILE = 'attendance.db'

def get_db():
    db_dir = os.path.dirname(DATABASE_FILE)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    conn = sqlite3.connect(DATABASE_FILE)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    cursor = conn.cursor()
    
    # Habilitar claves foráneas
    cursor.execute('PRAGMA foreign_keys = ON;')
        # Crear tabla de usuarios (admin y personal)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT NOT NULL, -- 'superadmin', 'admin' o 'staff'
            first_name TEXT NOT NULL,
            last_name TEXT NOT NULL,
            work_start_time TEXT,   -- ej. '09:00'
            work_end_time TEXT,     -- ej. '18:00'
            work_start_time_2 TEXT, -- ej. '14:00'
            work_end_time_2 TEXT,   -- ej. '18:00'
            work_days TEXT,         -- ej. 'Lunes,Martes,Miércoles,Jueves,Viernes'
            admin_id INTEGER,
            max_workers INTEGER,
            company_name TEXT,
            company_logo TEXT,
            FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')
    
    # Crear tabla de logs (registro de asistencia)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL, -- 'YYYY-MM-DD'
            check_in TEXT,      -- 'HH:MM:SS'
            check_out TEXT,     -- 'HH:MM:SS'
            check_in_lat REAL,
            check_in_lng REAL,
            check_out_lat REAL,
            check_out_lng REAL,
            check_in_2 TEXT,      -- 'HH:MM:SS'
            check_out_2 TEXT,     -- 'HH:MM:SS'
            check_in_lat_2 REAL,
            check_in_lng_2 REAL,
            check_out_lat_2 REAL,
            check_out_lng_2 REAL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # Migraciones para agregar las nuevas columnas si la base de datos ya existía
    for col, col_type in [
        ('work_start_time_2', 'TEXT'),
        ('work_end_time_2', 'TEXT'),
        ('admin_id', 'INTEGER'),
        ('max_workers', 'INTEGER'),
        ('company_name', 'TEXT'),
        ('company_logo', 'TEXT')
    ]:
        try:
            cursor.execute(f"ALTER TABLE users ADD COLUMN {col} {col_type}")
        except sqlite3.OperationalError:
            pass # Ya existe la columna
            
    for col, col_type in [
        ('check_in_2', 'TEXT'),
        ('check_out_2', 'TEXT'),
        ('check_in_lat_2', 'REAL'),
        ('check_in_lng_2', 'REAL'),
        ('check_out_lat_2', 'REAL'),
        ('check_out_lng_2', 'REAL')
    ]:
        try:
            cursor.execute(f"ALTER TABLE logs ADD COLUMN {col} {col_type}")
        except sqlite3.OperationalError:
            pass # Ya existe la columna
    
    # Crear tabla de configuración (coordenadas del GPS y distancia máxima)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    ''')
    
    # Crear tabla de ubicaciones de trabajo múltiples (geocercas)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            admin_id INTEGER,
            FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # Migración de columna admin_id en locations
    try:
        cursor.execute("ALTER TABLE locations ADD COLUMN admin_id INTEGER")
    except sqlite3.OperationalError:
        pass
    
    # Migración de datos inicial: si la tabla de ubicaciones está vacía, migrar la ubicación única anterior
    cursor.execute('SELECT COUNT(*) as count FROM locations')
    count_row = cursor.fetchone()
    if count_row and count_row['count'] == 0:
        cursor.execute("SELECT value FROM config WHERE key = 'allowed_latitude'")
        lat_row = cursor.fetchone()
        cursor.execute("SELECT value FROM config WHERE key = 'allowed_longitude'")
        lng_row = cursor.fetchone()
        if lat_row and lng_row:
            try:
                cursor.execute('''
                    INSERT INTO locations (name, latitude, longitude)
                    VALUES (?, ?, ?)
                ''', ('Oficina Principal', float(lat_row['value']), float(lng_row['value'])))
                print("Ubicación por defecto migrada a la tabla 'locations'.")
            except (ValueError, TypeError):
                pass
    
    # Insertar administrador por defecto si no existe
    cursor.execute('SELECT * FROM users WHERE role = ?', ('admin',))
    admin_exists = cursor.fetchone()
    if not admin_exists:
        hashed_password = generate_password_hash('admin123')
        cursor.execute('''
            INSERT INTO users (username, password, role, first_name, last_name, company_name, max_workers)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', ('admin', hashed_password, 'admin', 'Admin', 'Asistencia', 'Empresa Demo', 10))
        print("Usuario administrador por defecto creado: admin / admin123")
    else:
        # Asegurar valores por defecto para el administrador existente
        cursor.execute('''
            UPDATE users 
            SET company_name = COALESCE(company_name, 'Empresa Demo'),
                max_workers = COALESCE(max_workers, 10)
            WHERE id = ?
        ''', (admin_exists['id'],))
        
    # Insertar superadministrador por defecto si no existe
    cursor.execute("SELECT * FROM users WHERE role = 'superadmin' OR username = 'administrador'")
    super_exists = cursor.fetchone()
    if not super_exists:
        hashed_super_pass = generate_password_hash('pari0711')
        cursor.execute('''
            INSERT INTO users (username, password, role, first_name, last_name)
            VALUES (?, ?, ?, ?, ?)
        ''', ('administrador', hashed_super_pass, 'superadmin', 'Administrador', 'Principal'))
        print("Usuario Super Administrador creado: administrador / pari0711")

    # Obtener el ID del administrador por defecto para vincular registros existentes sin asignar
    cursor.execute("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    first_admin = cursor.fetchone()
    if first_admin:
        admin_id_val = first_admin['id']
        cursor.execute("UPDATE users SET admin_id = ? WHERE role = 'staff' AND admin_id IS NULL", (admin_id_val,))
        cursor.execute("UPDATE locations SET admin_id = ? WHERE admin_id IS NULL", (admin_id_val,))
        
    # Insertar configuraciones geográficas por defecto (ej. Lima, Perú)
    cursor.execute("SELECT * FROM config WHERE key = 'allowed_latitude'")
    if not cursor.fetchone():
        cursor.execute("INSERT INTO config (key, value) VALUES ('allowed_latitude', '-12.046374')")
    cursor.execute("SELECT * FROM config WHERE key = 'allowed_longitude'")
    if not cursor.fetchone():
        cursor.execute("INSERT INTO config (key, value) VALUES ('allowed_longitude', '-77.042793')")
    cursor.execute("SELECT * FROM config WHERE key = 'max_distance'")
    if not cursor.fetchone():
        cursor.execute("INSERT INTO config (key, value) VALUES ('max_distance', '5')")
        
    conn.commit()
    conn.close()
 
if __name__ == '__main__':
    init_db()
    print("Base de datos inicializada correctamente.")
