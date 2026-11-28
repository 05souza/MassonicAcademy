import re
import sqlite3
import time
from contextlib import closing
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlsplit

import requests

from dotenv import dotenv_values
from flask import Flask, jsonify, request

EMAIL_PATTERN = re.compile(r"[^@\s<>(),;:\\]+@[^@\s.<>(),;:\\]+(?:\.[^@\s.<>(),;:\\]+)+")


def create_access_request_app(config_path):
    config_path = Path(config_path)
    config = dotenv_values(config_path)
    relay_url = config["ACCESS_REQUEST_RELAY_URL"]
    relay_secret = config["ACCESS_REQUEST_RELAY_SECRET"]
    allowed_origins = set(config["ACCESS_REQUEST_ORIGIN"].split())
    if (
        not re.fullmatch(r"https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec", relay_url)
        or len(relay_secret) < 32
        or not allowed_origins
        or any(not origin.startswith("https://") for origin in allowed_origins)
    ):
        raise ValueError("Configura??o de pedidos de acesso inv?lida.")

    database = config_path.with_name("academy-access-rate.sqlite3")
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 4096

    def reserve_email(email):
        now = int(time.time())
        fingerprint = sha256(email.lower().encode()).hexdigest()
        with closing(sqlite3.connect(database, timeout=5)) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute("CREATE TABLE IF NOT EXISTS requests (sent_at INTEGER, fingerprint TEXT)")
            connection.execute("DELETE FROM requests WHERE sent_at < ?", (now - 3600,))
            total, per_email = connection.execute(
                "SELECT COUNT(*), COUNT(CASE WHEN fingerprint = ? THEN 1 END) FROM requests",
                (fingerprint,),
            ).fetchone()
            if total >= 30 or per_email >= 3:
                return False
            connection.execute("INSERT INTO requests VALUES (?, ?)", (now, fingerprint))
        return True

    @app.after_request
    def add_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Vary"] = "Origin"
        origin = request.headers.get("Origin")
        if origin in allowed_origins:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Headers"] = "Content-Type"
            response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        return response

    @app.route("/submit", methods=["POST", "OPTIONS"])
    def submit():
        if request.headers.get("Origin") not in allowed_origins:
            return jsonify(error="origin_not_allowed"), 403
        if request.method == "OPTIONS":
            return "", 204

        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(error="invalid_request"), 400
        if data.get("website"):
            return jsonify(ok=True)

        name, email = data.get("name"), data.get("email")
        if not isinstance(name, str) or not isinstance(email, str):
            return jsonify(error="invalid_request"), 400
        name, email = name.strip(), email.strip()
        if (
            not 2 <= len(name) <= 120
            or any(ord(char) < 32 for char in name)
            or len(email) > 254
            or not email.isascii()
            or not EMAIL_PATTERN.fullmatch(email)
        ):
            return jsonify(error="invalid_request"), 400

        try:
            if not reserve_email(email):
                return jsonify(error="too_many_requests"), 429
            result = requests.post(
                relay_url,
                json={"secret": relay_secret, "name": name, "email": email},
                timeout=15,
                allow_redirects=False,
            )
            if result.status_code in (302, 303):
                location = urlsplit(result.headers.get("Location", ""))
                if location.netloc != "script.googleusercontent.com" or location.scheme != "https":
                    raise ValueError("Redirecionamento inesperado do Apps Script.")
                result = requests.get(location.geturl(), timeout=15, allow_redirects=False)
            confirmation = result.json() if result.ok else None
            if not isinstance(confirmation, dict) or confirmation.get("ok") is not True:
                app.logger.warning("O Apps Script n?o confirmou o pedido de acesso.")
                return jsonify(error="delivery_unavailable"), 503
        except (requests.RequestException, sqlite3.Error, ValueError) as error:
            app.logger.warning("Falha no pedido de acesso: %s", type(error).__name__)
            return jsonify(error="delivery_unavailable"), 503

        return jsonify(ok=True)

    return app
