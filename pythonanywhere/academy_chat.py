import importlib
import os
from threading import Lock

import firebase_admin
from dotenv import dotenv_values, load_dotenv
from firebase_admin import auth, credentials
from flask import Flask, jsonify, request


_bot_load_lock = Lock()


def load_bot(module_name):
    with _bot_load_lock:
        bot = importlib.import_module(module_name)
        if not bot.vector_store:
            loader = getattr(bot, "load_vector_store", None) or bot.load_vector_store_from_url
            loader()
        if not bot.vector_store:
            raise RuntimeError("Base de documentos indispon?vel.")
        return bot


def create_app(config_path=None, *, firebase_app_name="academy-chat"):
    if config_path is None:
        load_dotenv()
        config = os.environ
        credential = None
    else:
        config = dotenv_values(config_path)
        credential = credentials.Certificate(config["GOOGLE_APPLICATION_CREDENTIALS"])

    allowed_origins = set(config["ACADEMY_CHAT_ORIGIN"].split())
    allow_approved_accounts = config.get("ACADEMY_CHAT_ACCEPT_APPROVAL_CLAIM") == "true"
    allowed_uids = set(config["ACADEMY_CHAT_UIDS"].split())
    bot_module = config["ACADEMY_BOT_MODULE"]
    if not allowed_uids:
        raise ValueError("Configure ao menos um UID autorizado.")
    firebase = firebase_admin.initialize_app(
        credential=credential,
        options={"projectId": config["ACADEMY_FIREBASE_PROJECT_ID"]},
        name=firebase_app_name,
    )
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 8192

    @app.after_request
    def headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Vary"] = "Origin"
        origin = request.headers.get("Origin")
        if origin in allowed_origins:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
            response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        return response

    @app.route("/ask", methods=["POST", "OPTIONS"])
    def ask():
        if request.method == "OPTIONS":
            return ("", 204) if request.headers.get("Origin") in allowed_origins else ("", 403)

        scheme, _, token = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() != "bearer" or not token or len(token) > 8192:
            return jsonify(error="login_required"), 401
        try:
            identity = auth.verify_id_token(token, app=firebase, check_revoked=True)
        except (auth.InvalidIdTokenError, auth.UserDisabledError, auth.UserNotFoundError, ValueError):
            return jsonify(error="invalid_session"), 401
        except Exception as error:
            app.logger.warning("Verificação Firebase indisponível: %s", type(error).__name__)
            return jsonify(error="auth_unavailable"), 503
        approved = allow_approved_accounts and identity.get("academy_chat") is True
        if identity["uid"] not in allowed_uids and not approved:
            return jsonify(error="access_denied"), 403

        data = request.get_json(silent=True)
        question = data.get("question") if isinstance(data, dict) else None
        if not isinstance(question, str) or not 1 <= len(question.strip()) <= 500:
            return jsonify(error="invalid_question"), 400

        try:
            bot = load_bot(bot_module)
            embedding = bot.get_embedding(question.strip())
            if embedding is None:
                return jsonify(error="embedding_unavailable"), 502
            answer = bot.ask_ai_with_rag(question.strip(), bot.find_relevant_chunks(embedding))
            if not answer or answer.startswith("Desculpe, tive um problema"):
                return jsonify(error="answer_unavailable"), 502
        except Exception as error:
            app.logger.warning("Falha no chat: %s", type(error).__name__)
            return jsonify(error="chat_unavailable"), 502
        return jsonify(answer=answer)

    return app
