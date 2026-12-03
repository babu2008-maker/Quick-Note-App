import logging
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

from flask import Flask, jsonify, render_template, request, url_for
from werkzeug.exceptions import BadRequest, UnsupportedMediaType


app = Flask(__name__)
app.config["DATABASE"] = os.path.join(app.instance_path, "quick_notes.db")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
app.config["JSON_SORT_KEYS"] = False

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


@contextmanager
def get_db_connection():
    connection = sqlite3.connect(app.config["DATABASE"], timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA busy_timeout = 10000")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_db():
    os.makedirs(os.path.dirname(app.config["DATABASE"]), exist_ok=True)
    with get_db_connection() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )


def note_to_dict(note):
    return {
        "id": note["id"],
        "title": note["title"],
        "content": note["content"],
        "created_at": note["created_at"],
    }


def read_note_payload():
    payload = request.get_json()
    if not isinstance(payload, dict):
        return None, (jsonify(error="The request body must be a JSON object."), 400)

    title = payload.get("title")
    content = payload.get("content")
    if not isinstance(title, str) or not title.strip():
        return None, (jsonify(error="A non-empty title is required."), 400)
    if len(title.strip()) > 120:
        return None, (jsonify(error="The title must be 120 characters or fewer."), 400)
    if not isinstance(content, str) or not content.strip():
        return None, (jsonify(error="Non-empty note content is required."), 400)
    if len(content) > 10000:
        return None, (jsonify(error="Note content must be 10,000 characters or fewer."), 400)

    return {"title": title.strip(), "content": content}, None


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/notes")
def list_notes():
    query = request.args.get("q", "").strip()
    escaped_query = query.replace("!", "!!").replace("%", "!%").replace("_", "!_")

    try:
        with get_db_connection() as connection:
            rows = connection.execute(
                """
                SELECT id, title, content, created_at
                FROM notes
                WHERE title LIKE ? ESCAPE '!'
                   OR content LIKE ? ESCAPE '!'
                ORDER BY created_at DESC, id DESC
                """,
                (f"%{escaped_query}%", f"%{escaped_query}%"),
            ).fetchall()
        notes = [note_to_dict(row) for row in rows]
        return jsonify(notes=notes, count=len(notes))
    except sqlite3.Error:
        logger.exception("Could not retrieve notes")
        return jsonify(error="Notes could not be loaded. Please try again."), 500


@app.post("/api/notes")
def create_note():
    try:
        payload, error = read_note_payload()
    except (BadRequest, UnsupportedMediaType) as exc:
        return jsonify(error="Send a valid JSON request body with the application/json content type."), exc.code
    if error:
        return error

    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        with get_db_connection() as connection:
            cursor = connection.execute(
                "INSERT INTO notes (title, content, created_at) VALUES (?, ?, ?)",
                (payload["title"], payload["content"], created_at),
            )
            note_id = cursor.lastrowid
            row = connection.execute(
                "SELECT id, title, content, created_at FROM notes WHERE id = ?",
                (note_id,),
            ).fetchone()
        response = jsonify(note=note_to_dict(row))
        response.status_code = 201
        response.headers["Location"] = url_for("note_detail", note_id=note_id)
        return response
    except sqlite3.Error:
        logger.exception("Could not create note")
        return jsonify(error="The note could not be saved. Please try again."), 500


@app.get("/api/notes/<int:note_id>")
def note_detail(note_id):
    try:
        with get_db_connection() as connection:
            row = connection.execute(
                "SELECT id, title, content, created_at FROM notes WHERE id = ?",
                (note_id,),
            ).fetchone()
        if row is None:
            return jsonify(error="Note not found."), 404
        return jsonify(note=note_to_dict(row))
    except sqlite3.Error:
        logger.exception("Could not retrieve note %s", note_id)
        return jsonify(error="The note could not be loaded. Please try again."), 500


@app.put("/api/notes/<int:note_id>")
def update_note(note_id):
    try:
        payload, error = read_note_payload()
    except (BadRequest, UnsupportedMediaType) as exc:
        return jsonify(error="Send a valid JSON request body with the application/json content type."), exc.code
    if error:
        return error

    try:
        with get_db_connection() as connection:
            cursor = connection.execute(
                "UPDATE notes SET title = ?, content = ? WHERE id = ?",
                (payload["title"], payload["content"], note_id),
            )
            if cursor.rowcount == 0:
                return jsonify(error="Note not found."), 404
            row = connection.execute(
                "SELECT id, title, content, created_at FROM notes WHERE id = ?",
                (note_id,),
            ).fetchone()
        return jsonify(note=note_to_dict(row))
    except sqlite3.Error:
        logger.exception("Could not update note %s", note_id)
        return jsonify(error="The note could not be updated. Please try again."), 500


@app.delete("/api/notes/<int:note_id>")
def delete_note(note_id):
    try:
        with get_db_connection() as connection:
            cursor = connection.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        if cursor.rowcount == 0:
            return jsonify(error="Note not found."), 404
        return jsonify(message="Note deleted.")
    except sqlite3.Error:
        logger.exception("Could not delete note %s", note_id)
        return jsonify(error="The note could not be deleted. Please try again."), 500


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify(error="The request is too large. Notes are limited to 10,000 characters."), 413


init_db()


if __name__ == "__main__":
    app.run(debug=True)
