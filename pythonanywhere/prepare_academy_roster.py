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
    parser.add_argument("--exclude-row", type=int, action="append", default=[])
    args = parser.parse_args()

    workbook = load_workbook(args.workbook, read_only=True, data_only=False)
    try:
        rows = workbook.active.iter_rows(values_only=True)
        if next(rows, ()) != ("email",):
            parser.error("A planilha precisa ter somente a coluna email.")
        emails = [
            (row_number, row[0].strip().lower())
            for row_number, row in enumerate(rows, start=2)
            if isinstance(row[0], str) and row[0].strip()
        ]
    finally:
        workbook.close()
    excluded_rows = set(args.exclude_row)
    if excluded_rows - {row_number for row_number, _ in emails}:
        parser.error("As linhas excluidas precisam existir na planilha e conter um e-mail.")
    emails = [(row_number, email) for row_number, email in emails if row_number not in excluded_rows]
    if len(emails) != args.expected_count or len({email for _, email in emails}) != len(emails):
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

    registry, incomplete = [], []
    for row_number, email in emails:
        matches = profiles.get(email, [])
        if not matches:
            incomplete.append((row_number, "e-mail sem perfil correspondente no Firestore"))
            continue
        if len(matches) > 1:
            incomplete.append((row_number, "mais de um perfil usa esse e-mail"))
            continue
        if matches[0][1].get("tipoUsuario") == "admin":
            incomplete.append((row_number, "perfil reservado de administrador"))
            continue
        try:
            user = auth.get_user_by_email(email, app=app)
        except auth.UserNotFoundError:
            incomplete.append((row_number, "e-mail sem conta no Firebase Authentication"))
            continue
        if user.disabled or user.uid == args.exclude_uid:
            reason = "conta desativada" if user.disabled else "UID protegido"
            incomplete.append((row_number, reason))
            continue
        profile_id, profile = matches[0]
        registry.append({
            "email": email,
            "uid": user.uid,
            "profile_id": profile_id,
            "alias": str(profile.get("userAcesso") or "").strip().casefold(),
        })

    print("Linhas excluidas a pedido:", len(excluded_rows))
    print("Contas e perfis correspondentes:", len(registry))
    print("Contas que precisam de revisao:", len(incomplete))
    for row_number, reason in incomplete:
        print(f"Linha {row_number}: {reason}")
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
