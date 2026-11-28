import hmac
import json
import re
from pathlib import Path

import firebase_admin
from dotenv import dotenv_values
from firebase_admin import auth, credentials, firestore
from flask import Flask, jsonify, request

PROJECT = "masonic-portal"
EMAIL_PATTERN = re.compile(r"[^@\s<>(),;:\\]+@[^@\s.<>(),;:\\]+(?:\.[^@\s.<>(),;:\\]+)+")


def create_approval_app(config_path):
    config = dotenv_values(config_path)
    secret = config["ACCESS_APPROVAL_SECRET"]
    if len(secret) < 32 or not secret.isascii():
        raise ValueError("Invalid approval secret")
    certificate = credentials.Certificate(config["ACCESS_APPROVAL_CREDENTIALS"])
    if certificate.project_id != PROJECT:
        raise ValueError("Unexpected Firebase project")
    roster = json.loads(Path(config["ACCESS_APPROVAL_ROSTER"]).read_text(encoding="utf-8"))
    if roster["project"] != PROJECT:
        raise ValueError("Unexpected roster project")
    students = roster["students"]
    by_uid = {student["uid"]: student for student in students}
    protected_uids = set(config["ACCESS_APPROVAL_PROTECTED_UIDS"].split())
    if not students or len(by_uid) != len(students) or by_uid.keys() & protected_uids or not protected_uids:
        raise ValueError("Invalid approval roster")

    firebase = firebase_admin.initialize_app(certificate, name="academy-access-approval")
    firestore_db = firestore.client(app=firebase)
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 4096

    @app.after_request
    def headers(response):
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.post("/approve")
    def approve():
        provided = request.headers.get("Authorization", "")
        if not hmac.compare_digest(provided.encode(), ("Bearer " + secret).encode()):
            return jsonify(error="unauthorized"), 401
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(error="invalid_request"), 400
        email, alias = data.get("email"), data.get("alias", "")
        if not isinstance(email, str) or not isinstance(alias, str):
            return jsonify(error="invalid_request"), 400
        email, alias = email.strip().lower(), alias.strip().casefold()
        if len(email) > 254 or not email.isascii() or not EMAIL_PATTERN.fullmatch(email) or len(alias) > 120:
            return jsonify(error="invalid_request"), 400

        try:
            try:
                owner = auth.get_user_by_email(email, app=firebase)
            except auth.UserNotFoundError:
                owner = None

            if alias:
                matches = [student for student in students if student["alias"] == alias]
            elif owner:
                matches = [by_uid[owner.uid]] if owner.uid in by_uid else []
            else:
                matches = [student for student in students if student["email"] == email]
            if len(matches) != 1:
                return jsonify(error="student_not_identified"), 409

            student = matches[0]
            uid = student["uid"]
            if owner and owner.uid != uid:
                return jsonify(error="email_in_use"), 409

            account = auth.get_user(uid, app=firebase)
            if account.disabled:
                return jsonify(error="account_disabled"), 409
            profile = firestore_db.collection("accessUsers").document(student["profile_id"])
            snapshot = profile.get()
            profile_data = snapshot.to_dict() if snapshot.exists else None
            if not profile_data or profile_data.get("tipoUsuario") == "admin":
                return jsonify(error="profile_unavailable"), 409

            if account.email.lower() != email:
                auth.update_user(uid, email=email, email_verified=False, app=firebase)
            if profile_data.get("email") != email or profile_data.get("status") != "Ativo":
                profile.update({"email": email, "status": "Ativo"})
            link = auth.generate_password_reset_link(email, app=firebase)
            claims = dict(account.custom_claims or {})
            if claims.get("academy_chat") is not True:
                auth.set_custom_user_claims(uid, {**claims, "academy_chat": True}, app=firebase)
        except auth.EmailAlreadyExistsError:
            return jsonify(error="email_in_use"), 409
        except Exception as error:
            app.logger.warning("Falha na aprovacao de acesso: %s", type(error).__name__)
            return jsonify(error="approval_unavailable"), 503

        return jsonify(reset_link=link)

    return app
