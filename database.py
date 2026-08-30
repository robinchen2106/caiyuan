"""Database and per-project storage management.

The application keeps identities and project registry data in ``system.db``.
Each project owns a separate SQLite database and upload directory. The first
startup automatically migrates the legacy ``notes.db``/``static/uploads``
layout when the new system database does not exist.
"""

from flask import current_app, g
import os
import shutil
import sqlite3
import uuid

from werkzeug.security import generate_password_hash


DEFAULT_PROJECT_NAME = "\u79cd\u690d"


def _connect(path):
    """Open a configured SQLite connection."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    conn = sqlite3.connect(path, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def _columns(conn, table):
    return {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}


def _ensure_system_schema(conn):
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS user_teams (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            storage_key TEXT UNIQUE,
            status TEXT DEFAULT 'active',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT DEFAULT 'user',
            status TEXT DEFAULT 'pending',
            team_id INTEGER,
            current_project_id INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (team_id) REFERENCES user_teams (id),
            FOREIGN KEY (current_project_id) REFERENCES projects (id)
        );

        CREATE TABLE IF NOT EXISTS project_members (
            project_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            role TEXT DEFAULT 'member',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (project_id, user_id),
            FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            action TEXT NOT NULL,
            project_id INTEGER,
            details TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """
    )

    # Upgrade a system database created by an earlier development version.
    project_columns = _columns(conn, "projects")
    if "storage_key" not in project_columns:
        conn.execute("ALTER TABLE projects ADD COLUMN storage_key TEXT")
    if "status" not in project_columns:
        conn.execute("ALTER TABLE projects ADD COLUMN status TEXT DEFAULT 'active'")

    user_columns = _columns(conn, "users")
    migrations = {
        "role": "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'",
        "status": "ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'approved'",
        "team_id": "ALTER TABLE users ADD COLUMN team_id INTEGER",
        "current_project_id": "ALTER TABLE users ADD COLUMN current_project_id INTEGER",
    }
    for column, sql in migrations.items():
        if column not in user_columns:
            conn.execute(sql)

    for project in conn.execute("SELECT id, storage_key FROM projects").fetchall():
        if not project["storage_key"]:
            conn.execute(
                "UPDATE projects SET storage_key = ? WHERE id = ?",
                (uuid.uuid4().hex, project["id"]),
            )


def _ensure_project_schema(conn):
    """Create the schema owned by one project database."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            team_id INTEGER,
            project_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            content TEXT DEFAULT '',
            date TEXT NOT NULL,
            group_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            team_id INTEGER,
            project_id INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (group_id) REFERENCES groups (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS images (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            filename TEXT NOT NULL,
            original_filename TEXT NOT NULL,
            note_id INTEGER,
            date TEXT NOT NULL,
            group_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            team_id INTEGER,
            project_id INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE,
            FOREIGN KEY (group_id) REFERENCES groups (id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_groups_scope
            ON groups (project_id, team_id, user_id);
        CREATE INDEX IF NOT EXISTS idx_notes_scope
            ON notes (project_id, team_id, user_id, date);
        CREATE INDEX IF NOT EXISTS idx_images_note
            ON images (project_id, note_id, created_at);
        """
    )


def get_system_db():
    """Return the request-scoped central database connection."""
    if "system_db" not in g:
        g.system_db = _connect(current_app.config["SYSTEM_DB_PATH"])
        _ensure_system_schema(g.system_db)
        g.system_db.commit()
    return g.system_db


def _project_record(project_id):
    try:
        project_id = int(project_id)
    except (TypeError, ValueError):
        return None
    return get_system_db().execute(
        "SELECT id, name, storage_key, status, created_at FROM projects WHERE id = ?",
        (project_id,),
    ).fetchone()


def get_project(project_id):
    """Return a project registry row or ``None``."""
    return _project_record(project_id)


def get_project_paths(project_id):
    """Return safe filesystem locations for a project."""
    project = _project_record(project_id)
    if not project:
        raise LookupError(f"Project {project_id} does not exist")

    storage_key = project["storage_key"]
    if not storage_key:
        storage_key = uuid.uuid4().hex
        get_system_db().execute(
            "UPDATE projects SET storage_key = ? WHERE id = ?",
            (storage_key, project["id"]),
        )
        get_system_db().commit()

    projects_root = os.path.abspath(current_app.config["PROJECTS_ROOT"])
    root = os.path.abspath(os.path.join(projects_root, storage_key))
    if os.path.commonpath([projects_root, root]) != projects_root:
        raise ValueError("Invalid project storage key")

    return {
        "root": root,
        "db": os.path.join(root, "project.db"),
        "uploads": os.path.join(root, "uploads"),
        "temp": os.path.join(root, "uploads", "temp"),
        "storage_key": storage_key,
    }


def ensure_project_storage(project_id):
    """Create a project's directories and database if they are missing."""
    paths = get_project_paths(project_id)
    os.makedirs(paths["uploads"], exist_ok=True)
    os.makedirs(paths["temp"], exist_ok=True)
    conn = _connect(paths["db"])
    try:
        _ensure_project_schema(conn)
        conn.commit()
    finally:
        conn.close()
    return paths


def get_project_db(project_id=None):
    """Return a request-scoped connection to the selected project database."""
    if project_id is None:
        from flask import session

        project_id = session.get("current_project_id")
    if not project_id:
        raise LookupError("No current project selected")

    paths = ensure_project_storage(project_id)
    project_dbs = getattr(g, "project_dbs", None)
    if project_dbs is None:
        project_dbs = {}
        g.project_dbs = project_dbs

    project_id = int(project_id)
    if project_id not in project_dbs:
        conn = _connect(paths["db"])
        _ensure_project_schema(conn)
        # Existing note queries join users. Expose the central users table as
        # a read-only view without duplicating identity data in each project.
        conn.execute(
            "ATTACH DATABASE ? AS central",
            (os.path.abspath(current_app.config["SYSTEM_DB_PATH"]),),
        )
        conn.execute("CREATE TEMP VIEW users AS SELECT * FROM central.users")
        conn.commit()
        project_dbs[project_id] = conn
    return project_dbs[project_id]


def close_project_db(project_id):
    """Close a cached project connection before moving/removing its files."""
    project_dbs = getattr(g, "project_dbs", {})
    try:
        project_id = int(project_id)
    except (TypeError, ValueError):
        return
    conn = project_dbs.pop(project_id, None)
    if conn is not None:
        conn.close()


def get_project_upload_folder(project_id):
    return get_project_paths(project_id)["uploads"]


def get_project_temp_folder(project_id):
    return get_project_paths(project_id)["temp"]


def project_file_path(project_id, relative_filename):
    """Resolve a database-relative filename inside the project upload root."""
    if not relative_filename:
        raise ValueError("Empty project filename")
    relative = str(relative_filename).replace("\\", "/").lstrip("/")
    paths = get_project_paths(project_id)
    root = os.path.realpath(paths["uploads"])
    candidate = os.path.realpath(os.path.join(root, *relative.split("/")))
    if os.path.commonpath([root, candidate]) != root:
        raise ValueError("Invalid project filename")
    return candidate


def remove_project_file(project_id, relative_filename):
    """Remove an image and its generated thumbnail from project storage."""
    filepath = project_file_path(project_id, relative_filename)
    removed = False
    if os.path.isfile(filepath):
        os.remove(filepath)
        removed = True

    dirname, filename = os.path.split(filepath)
    thumbnail = os.path.join(dirname, f"thumb_{filename}")
    if os.path.isfile(thumbnail):
        os.remove(thumbnail)
        removed = True
    return removed


def close_db(e=None):
    """Close all request-scoped database connections."""
    project_dbs = g.pop("project_dbs", {})
    for conn in project_dbs.values():
        conn.close()
    conn = g.pop("system_db", None)
    if conn is not None:
        conn.close()


def get_db():
    """Backward-compatible alias for callers that need the system database."""
    return get_system_db()


def _legacy_file_path(upload_root, relative_filename):
    if not relative_filename:
        return None
    relative = str(relative_filename).replace("\\", "/").lstrip("/")
    root = os.path.abspath(upload_root)
    candidate = os.path.abspath(os.path.join(root, *relative.split("/")))
    if os.path.commonpath([root, candidate]) != root:
        return None
    return candidate


def _copy_legacy_image_files(legacy_uploads, project_uploads, project_conn):
    """Carry legacy files into a project without requiring duplicate space.

    Hard links are used when the old and new locations share a volume. They
    preserve the original files as a rollback copy while avoiding a second
    full-sized image set. Copying is used automatically when linking is not
    available (for example, across volumes).
    """
    copied = 0
    missing = 0
    rows = project_conn.execute("SELECT filename FROM images").fetchall()
    for row in rows:
        source = _legacy_file_path(legacy_uploads, row["filename"])
        if not source or not os.path.isfile(source):
            missing += 1
            continue
        destination = _legacy_file_path(project_uploads, row["filename"])
        if not destination:
            missing += 1
            continue
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        try:
            os.link(source, destination)
        except (FileExistsError, OSError):
            if not os.path.exists(destination):
                shutil.copy2(source, destination)
        copied += 1

        dirname, filename = os.path.split(destination)
        thumbnail = os.path.join(dirname, f"thumb_{filename}")
        source_thumbnail = os.path.join(
            os.path.dirname(source), f"thumb_{os.path.basename(source)}"
        )
        if os.path.isfile(source_thumbnail):
            try:
                os.link(source_thumbnail, thumbnail)
            except (FileExistsError, OSError):
                if not os.path.exists(thumbnail):
                    shutil.copy2(source_thumbnail, thumbnail)
    return copied, missing


def _clone_legacy_tree(source_root, destination_root):
    """Preserve legacy files not referenced by an image row."""
    if not os.path.isdir(source_root):
        return
    source_root = os.path.abspath(source_root)
    destination_root = os.path.abspath(destination_root)
    for root, dirs, files in os.walk(source_root):
        dirs[:] = [name for name in dirs if name != "temp"]
        relative_root = os.path.relpath(root, source_root)
        target_root = destination_root if relative_root == "." else os.path.join(
            destination_root, relative_root
        )
        os.makedirs(target_root, exist_ok=True)
        for filename in files:
            source = os.path.join(root, filename)
            destination = os.path.join(target_root, filename)
            try:
                os.link(source, destination)
            except (FileExistsError, OSError):
                if not os.path.exists(destination):
                    shutil.copy2(source, destination)


def _copy_legacy_data(app):
    """Migrate the old single database into the new layout."""
    legacy_db_path = app.config["LEGACY_DB_PATH"]
    legacy_uploads = app.config["LEGACY_UPLOAD_FOLDER"]
    system_path = app.config["SYSTEM_DB_PATH"]
    legacy_archive = app.config.get("LEGACY_ARCHIVE_ROOT")

    if not os.path.isfile(legacy_db_path) or os.path.exists(system_path):
        return False

    legacy = _connect(legacy_db_path)
    system = _connect(system_path)
    created_project_roots = []
    archive_created = False
    try:
        _ensure_system_schema(system)

        legacy_projects = legacy.execute(
            "SELECT id, name, created_at FROM projects ORDER BY id"
        ).fetchall()
        if not legacy_projects:
            legacy_projects = [
                {"id": 1, "name": DEFAULT_PROJECT_NAME, "created_at": None}
            ]

        for project in legacy_projects:
            storage_key = uuid.uuid4().hex
            system.execute(
                """
                INSERT INTO projects (id, name, storage_key, status, created_at)
                VALUES (?, ?, ?, 'active', COALESCE(?, CURRENT_TIMESTAMP))
                """,
                (project["id"], project["name"], storage_key, project["created_at"]),
            )

        legacy_tables = {
            row["name"]
            for row in legacy.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }
        if "user_teams" in legacy_tables:
            for team in legacy.execute(
                "SELECT id, name, created_at FROM user_teams"
            ).fetchall():
                system.execute(
                    "INSERT INTO user_teams (id, name, created_at) VALUES (?, ?, COALESCE(?, CURRENT_TIMESTAMP))",
                    (team["id"], team["name"], team["created_at"]),
                )

        for user in legacy.execute(
            """
            SELECT id, username, password_hash, role, status, team_id,
                   current_project_id, created_at
            FROM users
            """
        ).fetchall():
            system.execute(
                """
                INSERT INTO users
                    (id, username, password_hash, role, status, team_id,
                     current_project_id, created_at)
                VALUES (?, ?, ?, COALESCE(?, 'user'), COALESCE(?, 'approved'),
                        ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
                """,
                (
                    user["id"],
                    user["username"],
                    user["password_hash"],
                    user["role"],
                    user["status"],
                    user["team_id"],
                    user["current_project_id"],
                    user["created_at"],
                ),
            )
        system.commit()

        if legacy_archive and os.path.isdir(legacy_uploads):
            archive_created = True
            _clone_legacy_tree(legacy_uploads, legacy_archive)

        default_project = next(
            (project for project in legacy_projects
             if project["name"] == DEFAULT_PROJECT_NAME),
            legacy_projects[0],
        )
        default_project_id = default_project["id"]
        for project in legacy_projects:
            project_row = system.execute(
                "SELECT id, storage_key FROM projects WHERE id = ?",
                (project["id"],),
            ).fetchone()
            root = os.path.join(app.config["PROJECTS_ROOT"], project_row["storage_key"])
            uploads = os.path.join(root, "uploads")
            temp = os.path.join(uploads, "temp")
            os.makedirs(temp, exist_ok=True)
            created_project_roots.append(root)

            project_conn = _connect(os.path.join(root, "project.db"))
            try:
                _ensure_project_schema(project_conn)
                pid = project["id"]
                for row in legacy.execute(
                    """
                    SELECT id, name, team_id, user_id, created_at
                    FROM groups
                    WHERE COALESCE(project_id, ?) = ?
                    ORDER BY id
                    """,
                    (default_project_id, pid),
                ).fetchall():
                    project_conn.execute(
                        "INSERT INTO groups (id, name, team_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))",
                        (
                            row["id"], row["name"], row["team_id"], pid,
                            row["user_id"], row["created_at"],
                        ),
                    )

                for row in legacy.execute(
                    """
                    SELECT id, content, date, group_id, user_id, team_id,
                           created_at, updated_at
                    FROM notes
                    WHERE COALESCE(project_id, ?) = ?
                    ORDER BY id
                    """,
                    (default_project_id, pid),
                ).fetchall():
                    project_conn.execute(
                        """
                        INSERT INTO notes
                            (id, content, date, group_id, user_id, team_id,
                             project_id, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP),
                                COALESCE(?, CURRENT_TIMESTAMP))
                        """,
                        (
                            row["id"], row["content"], row["date"], row["group_id"],
                            row["user_id"], row["team_id"], pid,
                            row["created_at"], row["updated_at"],
                        ),
                    )

                for row in legacy.execute(
                    """
                    SELECT id, filename, original_filename, note_id, date,
                           group_id, user_id, team_id, created_at
                    FROM images
                    WHERE COALESCE(project_id, ?) = ?
                    ORDER BY id
                    """,
                    (default_project_id, pid),
                ).fetchall():
                    project_conn.execute(
                        """
                        INSERT INTO images
                            (id, filename, original_filename, note_id, date,
                             group_id, user_id, team_id, project_id, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,
                                COALESCE(?, CURRENT_TIMESTAMP))
                        """,
                        (
                            row["id"], row["filename"], row["original_filename"],
                            row["note_id"], row["date"], row["group_id"],
                            row["user_id"], row["team_id"], pid, row["created_at"],
                        ),
                    )
                project_conn.commit()
                copied, missing = _copy_legacy_image_files(
                    legacy_uploads, uploads, project_conn
                )
                if missing:
                    app.logger.warning(
                        "Project %s migration skipped %s missing or invalid image files",
                        pid,
                        missing,
                    )
                app.logger.info(
                    "Project %s migrated with %s image files",
                    pid,
                    copied,
                )
            finally:
                project_conn.close()

        _ensure_system_defaults(system)
        system.commit()
        return True
    except Exception:
        system.rollback()
        # Release the SQLite handle before removing a partial migration on
        # Windows, where open files cannot be deleted.
        system.close()
        system = None
        for root in created_project_roots:
            if os.path.isdir(root):
                shutil.rmtree(root, ignore_errors=True)
        if archive_created and legacy_archive and os.path.isdir(legacy_archive):
            shutil.rmtree(legacy_archive, ignore_errors=True)
        if os.path.exists(system_path):
            os.remove(system_path)
        raise
    finally:
        legacy.close()
        if system is not None:
            system.close()


def _ensure_system_defaults(conn):
    project = conn.execute(
        "SELECT id FROM projects WHERE name = ? ORDER BY id LIMIT 1",
        (DEFAULT_PROJECT_NAME,),
    ).fetchone()
    if project is None:
        conn.execute(
            "INSERT INTO projects (name, storage_key, status) VALUES (?, ?, 'active')",
            (DEFAULT_PROJECT_NAME, uuid.uuid4().hex),
        )
        project = conn.execute(
            "SELECT id FROM projects WHERE name = ? ORDER BY id LIMIT 1",
            (DEFAULT_PROJECT_NAME,),
        ).fetchone()

    default_project_id = project["id"]
    conn.execute(
        "UPDATE users SET current_project_id = COALESCE(current_project_id, ?)",
        (default_project_id,),
    )

    admin = conn.execute("SELECT id FROM users WHERE username = 'admin'").fetchone()
    if admin is None:
        conn.execute(
            """
            INSERT INTO users (username, password_hash, role, status, current_project_id)
            VALUES ('admin', ?, 'admin', 'approved', ?)
            """,
            (generate_password_hash("admin123"), default_project_id),
        )
    else:
        conn.execute(
            """
            UPDATE users
            SET role = 'admin', status = 'approved',
                current_project_id = COALESCE(current_project_id, ?)
            WHERE username = 'admin'
            """,
            (default_project_id,),
        )


def init_db(app):
    """Initialize the system database and all known project databases."""
    with app.app_context():
        os.makedirs(app.config["DATA_ROOT"], exist_ok=True)
        os.makedirs(app.config["PROJECTS_ROOT"], exist_ok=True)

        if not os.path.exists(app.config["SYSTEM_DB_PATH"]):
            _copy_legacy_data(app)

        conn = get_system_db()
        _ensure_system_schema(conn)
        _ensure_system_defaults(conn)
        conn.commit()

        projects = conn.execute("SELECT id FROM projects ORDER BY id").fetchall()
        for project in projects:
            ensure_project_storage(project["id"])

        app.logger.info("System and project databases initialized successfully")
