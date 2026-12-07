ROLES = ("admin", "editor", "viewer")

PERMISSIONS = {
    "overview.read": {"admin", "editor", "viewer"},
    "help.read": {"admin", "editor", "viewer"},
    "help.reply": {"admin", "editor"},
    "help.notes": {"admin", "editor"},
    "catalog.edit": {"admin", "editor"},
    "reports.review": {"admin", "editor"},
    "roles.manage": set(),
}

def bearer_token(header):
    parts = (header or "").split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]

def role_allows(role, permission):
    return role in ROLES and role in PERMISSIONS.get(permission, set())

def permissions_for(role):
    return sorted(p for p in PERMISSIONS if role_allows(role, p))

def find_admin(client, user_id):
    if not user_id:
        return None
    try:
        rows = (
            client.table("admin_users")
            .select("user_id, email, is_admin, role")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
            .data
        )
    except Exception:
        return None
    row = rows[0] if rows else None
    if not row or row.get("is_admin") is not True or row.get("role") not in ROLES:
        return None
    return row

def user_id_for_token(client, token):
    if not token:
        return None
    try:
        user = client.auth.get_user(token).user
    except Exception:
        return None
    return getattr(user, "id", None) if user else None

def authorize(client, authorization_header, permission):
    user_id = user_id_for_token(client, bearer_token(authorization_header))
    if not user_id:
        return 401, "Please log in again."
    admin = find_admin(client, user_id)
    if admin is None or not role_allows(admin["role"], permission):
        return 403, "You don't have access to this area."
    return None, admin