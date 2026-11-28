import re
import smtplib
import sqlite3
import ssl
import time
from contextlib import closing
from email.message import EmailMessage
from hashlib import sha256
from pathlib import Path

from dotenv import dotenv_values
from flask import Flask, jsonify, request

EMAIL_PATTERN = re.compile(r"[^@\s<>(),;:\\]+@[^@\s.<>(),;:\\]+(?:\.[^@\s.<>(),;:\\]+)+")


def create_access_request_app(config_path):
    config_path = Path(config_path)
    config = dotenv_values(config_path)
    sender = config["ACCESS_REQUEST_GMAIL"]
    password = config["ACCESS_REQUEST_APP_PASSWORD"].replace(" ", "")
    origin = config["ACCESS_REQUEST_ORIGIN"]
    if not EMAIL_PATTERN.fullmatch(sender) or not password or not origin.startswith("https://"):
        raise ValueError("Configuração de pedidos de acesso inválida.")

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
        if request.headers.get("Origin") == origin:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Headers"] = "Content-Type"
            response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        return response

    @app.route("/submit", methods=["POST", "OPTIONS"])
    def submit():
        if request.headers.get("Origin") != origin:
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
            message = EmailMessage()
            message["From"] = sender
            message["To"] = sender
            message["Reply-To"] = email
            message["Subject"] = "Masonic Academy - solicitação de acesso"
            message.set_content(
                f"Nome completo: {name}\n"
                f"E-mail informado: {email}\n\n"
                "Confira o cadastro do aluno antes de liberar o acesso ou redefinir a senha.\n"
            )
            with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=15) as smtp:
                smtp.login(sender, password)
                smtp.send_message(message)
        except (OSError, smtplib.SMTPException, sqlite3.Error, ValueError) as error:
            app.logger.warning("Falha no pedido de acesso: %s", type(error).__name__)
            return jsonify(error="delivery_unavailable"), 503

        return jsonify(ok=True)

    return app
