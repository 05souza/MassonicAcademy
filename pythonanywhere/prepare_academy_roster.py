import argparse
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

import firebase_admin
from firebase_admin import auth, credentials, firestore
from openpyxl import load_workbook

PROJECT = "masonic-portal"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook", type=Path)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--expected-count", type=int, required=True)
    parser.add_argument("--exclude-uid", required=True)
    args = parser.parse_args()

    workbook = load_workbook(args.workbook, read_only=True, data_only=False)
    try:
        rows = workbook.active.iter_rows(values_only=True)
        if next(rows, ()) != ("email",):
            parser.error("A planilha precisa ter somente a coluna email.")
        emails = [
            row[0].strip().lower()
            for row in rows
            if isinstance(row[0], str) and row[0].strip()
        ]
    finally:
        workbook.close()
    if len(emails) != args.expected_count or len(set(emails)) != len(emails):
        parser.error("Quantidade divergente ou e-mails duplicados.")

    certificate = credentials.Certificate(str(args.credentials))
    if certificate.project_id != PROJECT:
        parser.error("A credencial precisa pertencer ao projeto masonic-portal.")
    app = firebase_admin.initialize_app(certificate, name="academy-roster")
    database = firestore.client(app=app)
    profiles = {}
    for snapshot in database.collection("accessUsers").select(["email", "userAcesso", "tipoUsuario"]).stream():
        profile = snapshot.to_dict()
        email = str(profile.get("email") or "").strip().lower()
        profiles.setdefault(email, []).append((snapshot.id, profile))

    registry, incomplete = [], 0
    for email in emails:
        matches = profiles.get(email, [])
        if len(matches) != 1 or matches[0][1].get("tipoUsuario") == "admin":
            incomplete += 1
            continue
        try:
            user = auth.get_user_by_email(email, app=app)
        except auth.UserNotFoundError:
            incomplete += 1
            continue
        if user.disabled or user.uid == args.exclude_uid:
            incomplete += 1
            continue
        profile_id, profile = matches[0]
        registry.append({
            "email": email,
            "uid": user.uid,
            "profile_id": profile_id,
            "alias": str(profile.get("userAcesso") or "").strip().casefold(),
        })

    print("Contas e perfis correspondentes:", len(registry))
    print("Contas que precisam de revisao:", incomplete)
    if incomplete:
        raise SystemExit("A lista nao foi gravada.")
    if len({student["uid"] for student in registry}) != len(registry):
        raise SystemExit("UID duplicado no lote.")

    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent, delete=False) as file:
        json.dump({"project": PROJECT, "students": registry}, file, ensure_ascii=False, indent=2)
        temporary = Path(file.name)
    temporary.chmod(0o600)
    os.replace(temporary, args.output)
    print("Lista autorizada salva.")


if __name__ == "__main__":
    main()
