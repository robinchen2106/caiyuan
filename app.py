from flask import Flask, abort, session, send_file, send_from_directory
import os
import logging
from logging.handlers import RotatingFileHandler
from database import (
    close_db,
    get_project,
    init_db,
    project_file_path,
)
from routes.auth import auth_bp
from routes.main import main_bp
from routes.admin import admin_bp
from routes.notes import notes_bp
from routes.upload import upload_bp
from utils import login_required


def create_app():
    app = Flask(__name__)
    app.secret_key = os.environ.get(
        "CAIYUAN_SECRET_KEY", "your-secret-key-change-in-production"
    )

    data_root = os.environ.get("CAIYUAN_DATA_DIR", os.path.join(app.root_path, "data"))
    if not os.path.isabs(data_root):
        data_root = os.path.abspath(os.path.join(app.root_path, data_root))

    app.config["DATA_ROOT"] = data_root
    app.config["SYSTEM_DB_PATH"] = os.path.join(data_root, "system.db")
    app.config["PROJECTS_ROOT"] = os.path.join(data_root, "projects")
    app.config["LEGACY_ARCHIVE_ROOT"] = os.path.join(data_root, "legacy_uploads")
    app.config["LEGACY_DB_PATH"] = os.path.join(app.root_path, "notes.db")
    app.config["LEGACY_UPLOAD_FOLDER"] = os.path.join(
        app.root_path, "static", "uploads"
    )
    # Kept for compatibility with external scripts. Route code uses the
    # project-specific paths exposed by database.py.
    app.config["UPLOAD_FOLDER"] = app.config["LEGACY_UPLOAD_FOLDER"]
    app.config["UPLOAD_TEMP_FOLDER"] = os.path.join(
        app.config["UPLOAD_FOLDER"], "temp"
    )
    app.config["MAX_CONTENT_LENGTH"] = 50 * 1024 * 1024  # 50MB max request size

    # Configure logging
    if not os.path.exists("logs"):
        os.makedirs("logs", exist_ok=True)

    file_handler = RotatingFileHandler(
        "logs/caiyuan.log", maxBytes=102400, backupCount=10
    )
    file_handler.setFormatter(
        logging.Formatter(
            "%(asctime)s %(levelname)s: %(message)s [in %(pathname)s:%(lineno)d]"
        )
    )
    file_handler.setLevel(logging.INFO)
    app.logger.addHandler(file_handler)
    app.logger.setLevel(logging.INFO)
    app.logger.info("CaiYuan startup")

    # Project data is kept outside the public static directory.
    os.makedirs(app.config["DATA_ROOT"], exist_ok=True)
    os.makedirs(app.config["PROJECTS_ROOT"], exist_ok=True)

    # Register blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(main_bp)
    app.register_blueprint(admin_bp, url_prefix="/api/admin")
    app.register_blueprint(notes_bp, url_prefix="/api")
    app.register_blueprint(upload_bp, url_prefix="/api/upload")

    # Register teardown
    app.teardown_appcontext(close_db)

    # Context processor to make session available to all templates (though it usually is)
    @app.context_processor
    def inject_user():
        return dict(session=session)

    @app.route("/media/<int:project_id>/<path:filename>")
    @login_required
    def project_media(project_id, filename):
        """Serve an image from the selected project's private storage."""
        project = get_project(project_id)
        if not project:
            abort(404)
        if (
            session.get("role") != "admin"
            and session.get("current_project_id") != project_id
        ):
            abort(403)
        try:
            filepath = project_file_path(project_id, filename)
        except (LookupError, ValueError):
            abort(404)
        if not os.path.isfile(filepath):
            abort(404)
        return send_file(filepath, conditional=True)

    init_db(app)

    @app.route("/favicon.ico")
    def favicon():
        # Serve generated favicon.ico from static if present, otherwise fall back to static JPG
        static_dir = os.path.join(app.root_path, "static")
        ico_path = os.path.join(static_dir, "favicon.ico")
        if os.path.exists(ico_path):
            return send_from_directory(static_dir, "favicon.ico")
        # fallback to static JPG
        return send_from_directory(static_dir, "caiyun_icon.jpg")

    return app


if __name__ == "__main__":
    app = create_app()
    app.run(debug=False, host="0.0.0.0", port=5000)
